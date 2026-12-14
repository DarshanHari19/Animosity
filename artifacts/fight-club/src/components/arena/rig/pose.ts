/** Pure pose sampling and forward kinematics. No DOM, no time source. */
import type { Clip, Ease, Key, Pose, Rig, Root, Shape, Vec } from "./types";

/** The line every animal stands on, in art units (the viewBox is 240 x 140). */
export const GROUND = 136;
/** Art point the body turns and squashes about. */
export const CENTER_X = 120;

/** SVG matrix order: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function apply(m: Matrix, [x, y]: Vec): Vec {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function multiply(p: Matrix, q: Matrix): Matrix {
  return [
    p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1],
    p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
    p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
  ];
}

/** Rotate by `deg` (positive is clockwise on screen) and scale, about a fixed point. */
export function about([px, py]: Vec, deg: number, sx = 1, sy = 1): Matrix {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const a = cos * sx, b = sin * sx, c = -sin * sy, d = cos * sy;
  return [a, b, c, d, px - a * px - c * py, py - b * px - d * py];
}

export const NEUTRAL_ROOT: Root = { advance: 0, shift: 0, lift: 0, rot: 0, sx: 1, sy: 1 };

export function neutralPose(): Pose {
  return { root: { ...NEUTRAL_ROOT }, j: {}, eyes: "open" };
}

const EASES: Record<Ease, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - (1 - u) ** 3,
  inOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  // Accelerates into its key: the strike.
  snap: (u) => u ** 4,
};

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/** The pose at `t` ms. Channels a key leaves out are neutral; outside the clip the ends hold. */
export function samplePose(clip: Clip, t: number): Pose {
  const keys = clip.keys;
  const time = Math.min(Math.max(t, 0), clip.duration);
  let i = 1;
  while (i < keys.length - 1 && keys[i]!.t < time) i++;
  const a: Key = keys[i - 1]!, b: Key = keys[i] ?? a;
  const raw = b.t === a.t ? 1 : (time - a.t) / (b.t - a.t);
  const u = EASES[b.ease ?? "inOut"](Math.min(Math.max(raw, 0), 1));

  const root = { ...NEUTRAL_ROOT };
  for (const k of Object.keys(root) as (keyof Root)[]) {
    root[k] = lerp(a.root?.[k] ?? NEUTRAL_ROOT[k], b.root?.[k] ?? NEUTRAL_ROOT[k], u);
  }
  const j: Record<string, number> = {};
  for (const id of new Set([...Object.keys(a.j ?? {}), ...Object.keys(b.j ?? {})])) {
    const v = lerp(a.j?.[id] ?? 0, b.j?.[id] ?? 0, u);
    if (v !== 0) j[id] = v;
  }
  return { root, j, eyes: (raw >= 1 ? b : a).eyes ?? "open" };
}

/** World (art-space) matrix per joint, including the root lift, turn, squash and ground rest. */
export type Matrices = Record<string, Matrix>;

function localMatrices(rig: Rig, pose: Pose): Matrices {
  const { rot, sx, sy } = pose.root;
  const root = multiply(about([CENTER_X, 92], rot), about([CENTER_X, GROUND], 0, sx, sy));
  const out: Matrices = { root };
  // Joints are listed parent first.
  for (const joint of rig.joints) {
    const parent = out[joint.parent ?? "root"]!;
    const turn = pose.j[joint.id];
    // An unturned joint rides its parent exactly.
    out[joint.id] = turn ? multiply(parent, about(joint.pivot, turn)) : parent;
  }
  return out;
}

export function shapePoints(shape: Shape, joint: string, m: Matrices): Vec[] {
  return shape.pts.map((p, i) => apply(m[shape.bind?.[i] ?? joint]!, p));
}

export function posedPolygons(rig: Rig, pose: Pose, m: Matrices = jointMatrices(rig, pose)): Vec[][] {
  return rig.parts.flatMap((part) => part.shapes
    .filter((s) => !s.detail && (!s.eyes || s.eyes === pose.eyes))
    .map((s) => shapePoints(s, part.joint, m)));
}

const upright = ({ rot, sy }: Root) => (Math.cos((rot * Math.PI) / 180) * sy < 0 ? -1 : 1);

/** The only points of a joint's drawing that can ever be its lowest: the corners of its outline. */
function hull(points: Vec[]): Vec[] {
  if (points.length < 3) return points;
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Vec, a: Vec, b: Vec) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (pts: Vec[]) => {
    const out: Vec[] = [];
    for (const p of pts) {
      while (out.length > 1 && turn(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Painted points with the joint each rides. */
type Carried = { pts: Vec[]; joints: string[] };
type Weights = { all: Carried; limp: Carried[]; support: Carried };
const carriedCache = new WeakMap<Rig, Weights>();

/** What each rig rests on and what each limp joint carries, worked out once. */
function carried(rig: Rig): Weights {
  let found = carriedCache.get(rig);
  if (found) return found;
  const parent = new Map(rig.joints.map((j) => [j.id, j.parent]));
  const under = (joint: string, top: string): boolean => joint === top || (!!parent.get(joint) && under(parent.get(joint)!, top));
  const all: [Vec, string][] = rig.parts.flatMap((part) => part.shapes.filter((s) => !s.detail)
    .flatMap((s) => s.pts.map((pt, i): [Vec, string] => [pt, s.bind?.[i] ?? part.joint])));
  const pick = (keep: (joint: string) => boolean): Carried => {
    const out: Carried = { pts: [], joints: [] };
    for (const joint of new Set(all.map(([, j]) => j).filter(keep))) {
      for (const pt of hull(all.filter(([, j]) => j === joint).map(([p]) => p))) {
        out.pts.push(pt);
        out.joints.push(joint);
      }
    }
    return out;
  };
  found = {
    all: pick(() => true),
    limp: rig.limp.map(({ joint, without }) => pick((j) => under(j, joint) && !(without && under(j, without)))),
    support: pick((j) => !rig.limp.some(({ joint }) => under(j, joint))),
  };
  carriedCache.set(rig, found);
  return found;
}

function lowest({ pts, joints }: Carried, m: Matrices): number {
  let max = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const t = m[joints[i]!]!;
    const y = t[1] * pts[i]![0] + t[3] * pts[i]![1] + t[5];
    if (y > max) max = y;
  }
  return max;
}

/** The most a limp joint gives way, and the coarse step the search starts with. */
const GIVE = 150;
const GIVE_STEP = 10;

/**
 * Tails, necks, jaws and trunks never bear the weight: one that would hang below `floor` bends back until it
 * lies along it, so a low strike or a reeling body can't hoist the whole animal off the sand.
 */
function settle(rig: Rig, pose: Pose, m: Matrices, floor: number): Matrices {
  const { limp } = carried(rig);
  const j = { ...pose.j };
  rig.limp.forEach(({ joint, bend }, i) => {
    const mine = limp[i]!;
    if (lowest(mine, m) <= floor) return;
    const sign = bend * upright(pose.root);
    const from = j[joint] ?? 0;
    const at = (give: number) => localMatrices(rig, { ...pose, j: { ...j, [joint]: from + sign * give } });
    let under = 0, over = GIVE_STEP;
    while (over < GIVE && lowest(mine, at(over)) > floor) { under = over; over += GIVE_STEP; }
    // It can't be cleared by this joint alone: leave it to the next one down.
    if (lowest(mine, at(over)) > floor) return;
    for (let n = 0; n < 6; n++) {
      const mid = (under + over) / 2;
      if (lowest(mine, at(mid)) > floor) under = mid;
      else over = mid;
    }
    j[joint] = from + sign * over;
    m = at(over);
  });
  return m;
}

/** Where a floating animal rides: the art y for its swim anchor, and the sand under it if any. */
export type Afloat = { y: number; floor: boolean };

export function jointMatrices(rig: Rig, pose: Pose, afloat?: Afloat): Matrices {
  let m = localMatrices(rig, pose);
  const ride = (from: Matrices) => {
    const { joint, at } = rig.anchors.swim!;
    return afloat!.y - apply(from[joint]!, at)[1] - pose.root.lift;
  };
  // In open water nothing is in the way. Over sand, limp parts may not reach under it or bear the weight.
  if (!afloat) m = settle(rig, pose, m, lowest(carried(rig).support, m));
  else if (afloat.floor) m = settle(rig, pose, m, Math.max(lowest(carried(rig).support, m), GROUND - ride(m)));
  // Whatever the joints do, the lowest point rests on the ground line, or the swim anchor rides at its
  // line in the water (never through the sand, where there is sand); `lift` then raises it.
  let dy: number;
  if (afloat) {
    dy = ride(m);
    if (afloat.floor) dy = Math.min(dy, GROUND - lowest(carried(rig).all, m));
  // A dive needs water: on sand a negative lift does nothing.
  } else dy = GROUND - lowest(carried(rig).all, m) - Math.max(0, pose.root.lift);
  if (dy !== 0) for (const id of Object.keys(m)) m[id] = [m[id]![0], m[id]![1], m[id]![2], m[id]![3], m[id]![4], m[id]![5] + dy];
  return m;
}

export function lowestPoint(rig: Rig, pose: Pose): number {
  return lowest(carried(rig).all, jointMatrices(rig, pose));
}

export function bounds(points: Vec[]): { minX: number; maxX: number; minY: number; maxY: number } {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Painted [width, height] of the neutral drawing, used to keep the mass ratio between drawings. */
export function rigExtent(rig: Rig): [number, number] {
  const b = bounds(posedPolygons(rig, neutralPose()).flat());
  return [b.maxX - b.minX, b.maxY - b.minY];
}
