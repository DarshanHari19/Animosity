/** Pure pose sampling and forward kinematics. No DOM, no time source. */
import type { Clip, Ease, Foot, Joint, Key, Pose, Rig, Root, Shape, Vec } from "./types";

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

export function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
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

const ROOT_CHANNELS = Object.keys(NEUTRAL_ROOT) as (keyof Root)[];

/** The joints either of two keys turns, listed once per pair: clips are sampled thousands of times over. */
const turnedCache = new WeakMap<Key, WeakMap<Key, string[]>>();
function turned(a: Key, b: Key): string[] {
  let after = turnedCache.get(a);
  if (!after) turnedCache.set(a, (after = new WeakMap()));
  let ids = after.get(b);
  if (!ids) after.set(b, (ids = [...new Set([...Object.keys(a.j ?? {}), ...Object.keys(b.j ?? {})])]));
  return ids;
}

/** How long a declared foot takes to leave the ground, and to get back to it. */
const LIFT_RAMP = 90;

/** How far off the ground a clip lets each foot be at `time`. */
function liftedAt({ lifts, duration }: Clip, time: number): Pose["free"] {
  if (!lifts) return undefined;
  let out: Pose["free"];
  for (const { feet, from, to } of lifts) {
    const ramp = Math.min(LIFT_RAMP, ((to ?? duration) - from) / 2);
    const weight = ease(Math.min(time - from, to === undefined ? ramp : to - time) / ramp);
    if (weight > 0) for (const foot of feet) (out ??= {})[foot] = Math.max(out[foot] ?? 0, weight);
  }
  return out;
}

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
  for (const k of ROOT_CHANNELS) {
    root[k] = lerp(a.root?.[k] ?? NEUTRAL_ROOT[k], b.root?.[k] ?? NEUTRAL_ROOT[k], u);
  }
  const j: Record<string, number> = {};
  for (const id of turned(a, b)) {
    const v = lerp(a.j?.[id] ?? 0, b.j?.[id] ?? 0, u);
    if (v !== 0) j[id] = v;
  }
  return { root, j, eyes: (raw >= 1 ? b : a).eyes ?? "open", free: liftedAt(clip, time) };
}

/** World (art-space) matrix per joint, including the root lift, turn, squash and ground rest. */
export type Matrices = Record<string, Matrix>;

/**
 * The least a body is drawn of its height as it turns over. Scaled through nothing it would vanish for a frame or
 * two, so it goes over at this and shows its other side from there, as if seen edge-on.
 */
const EDGE_ON = 0.4;

function localMatrices(rig: Rig, pose: Pose): Matrices {
  const { rot, sx } = pose.root;
  const sy = Math.abs(pose.root.sy) < EDGE_ON ? (pose.root.sy < 0 ? -EDGE_ON : EDGE_ON) : pose.root.sy;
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

/** The outlines a rig paints with these eyes, each with the joint it rides: listed once. */
type Painted = { shape: Shape; joint: string };
const paintedCache = new WeakMap<Rig, Map<Pose["eyes"], Painted[]>>();
function painted(rig: Rig, eyes: Pose["eyes"]): Painted[] {
  let byEyes = paintedCache.get(rig);
  if (!byEyes) paintedCache.set(rig, (byEyes = new Map()));
  let found = byEyes.get(eyes);
  if (!found) byEyes.set(eyes, (found = rig.parts.flatMap((part) => part.shapes
    .filter((s) => !s.detail && (!s.eyes || s.eyes === eyes))
    .map((shape) => ({ shape, joint: part.joint })))));
  return found;
}

/** The limb of each outline `posedPolygons` returns, in the same order. */
export const owners = (rig: Rig, eyes: Pose["eyes"]): string[] => painted(rig, eyes).map(({ shape, joint }) => shape.limb ?? joint);

/** The painted outlines of a posed figure, with `place` applied to every point. */
export function posedPolygons(rig: Rig, pose: Pose, m: Matrices = jointMatrices(rig, pose), place?: (p: Vec) => Vec): Vec[][] {
  return painted(rig, pose.eyes).map(({ shape, joint }) => shape.pts.map((p, i) => {
    const posed = apply(m[shape.bind?.[i] ?? joint]!, p);
    return place ? place(posed) : posed;
  }));
}

const extremesCache = new WeakMap<Rig, Map<Pose["eyes"], Carried>>();
/** The painted points that can be furthest in any direction: the corners of each joint's outline. */
export function extremes(rig: Rig, eyes: Pose["eyes"]): Carried {
  let byEyes = extremesCache.get(rig);
  if (!byEyes) extremesCache.set(rig, (byEyes = new Map()));
  let found = byEyes.get(eyes);
  if (found) return found;
  const all = painted(rig, eyes).flatMap(({ shape, joint }) => shape.pts.map((pt, i): [Vec, string] => [pt, shape.bind?.[i] ?? joint]));
  found = { pts: [], joints: [] };
  for (const joint of new Set(all.map(([, j]) => j))) {
    for (const pt of hull(all.filter(([, j]) => j === joint).map(([p]) => p))) {
      found.pts.push(pt);
      found.joints.push(joint);
    }
  }
  byEyes.set(eyes, found);
  return found;
}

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
/**
 * A limp part's own joint, the joints that can turn its points, and for each point which of those do, from the
 * point's joint up: worked out once, because `needed` is the hottest thing the solver does.
 */
type Limb = { top: Joint; used: Joint[]; chains: number[][] };
/** `drawn` is the height from the hip to the sole as the art has it. */
type Leg = { foot: Foot; hip: Joint; joints: string[]; painted: Carried; drawn: number; paw: string | null };
type Weights = { all: Carried; limp: Carried[]; limbs: Limb[]; support: Carried; legs: Leg[] };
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
  const limp = rig.limp.map(({ joint, without }) => pick((j) => under(j, joint) && !(without && under(j, without))));
  const byId = new Map(rig.joints.map((j) => [j.id, j]));
  const limbs = rig.limp.map(({ joint }, i): Limb => {
    const top = byId.get(joint)!;
    const used: Joint[] = [];
    const chains = limp[i]!.joints.map((from) => {
      const chain: number[] = [];
      for (let id: string | null = from; id && id !== top.parent; ) {
        const at: Joint = byId.get(id)!;
        if (!used.includes(at)) used.push(at);
        chain.push(used.indexOf(at));
        id = at.parent;
      }
      return chain;
    });
    return { top, used, chains };
  });
  const legs = rig.joints.filter((j) => /^[nf][fh]1$/.test(j.id)).map((hip): Leg => ({
    foot: hip.id.slice(0, 2) as Foot, hip,
    joints: rig.joints.filter((j) => under(j.id, hip.id)).map((j) => j.id),
    painted: pick((j) => under(j, hip.id)),
    paw: rig.joints.find((j) => j.id === `${hip.id.slice(0, 2)}3`)?.id ?? null,
    drawn: Math.max(...all.filter(([, j]) => under(j, hip.id)).map(([[, y]]) => y)) - hip.pivot[1],
  }));
  found = {
    legs,
    all: pick(() => true),
    limp,
    limbs,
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

/** The most a limp joint gives way. */
const GIVE = 150;
const ease = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };

/**
 * How far (degrees, turning `dir`) a joint must turn for everything it carries to clear `floor`. Each point
 * rides a circle about the joint, so this is solved outright and changes smoothly as the pose does.
 *
 * A part swinging under the floor from the near side to the far one can't be both bent the declared way and
 * continuous all the way across. Its turn fades out over the far half, so it swings through instead of
 * snapping to the other side.
 */
function needed(mine: Carried, { top, used, chains }: Limb, j: Record<string, number>, m: Matrices, floor: number, dir: number): number {
  const [, b, , d, , f] = m[top.parent ?? "root"]!;
  const [px, py] = top.pivot;
  const base = b * px + d * py + f;
  const turns = used.map((at) => (j[at.id] ? about(at.pivot, j[at.id]!) : null));
  let give = 0;
  mine.pts.forEach((pt, i) => {
    // The point in the frame of the joint's parent, turned by everything between it and there.
    let q = pt;
    for (const k of chains[i]!) if (turns[k]) q = apply(turns[k]!, q);
    const rx = q[0] - px, ry = q[1] - py;
    const along = b * rx + d * ry;
    // Above the floor already, which most are: nothing more to work out.
    if (base + along <= floor) return;
    const across = d * rx - b * ry;
    const radius = Math.hypot(along, across);
    if (radius < 1e-9) return;
    const clear = Math.acos(Math.max(-1, Math.min(1, (floor - base) / radius)));
    // Where it hangs relative to straight down: positive on the side the joint bends toward.
    const side = dir * -Math.atan2(across, along);
    give = Math.max(give, (clear - side) * ease(1 + side / clear));
  });
  return Math.min(GIVE, (give * 180) / Math.PI);
}

/**
 * Tails, necks, jaws and trunks never bear the weight: one that would hang below `floor` bends back until it
 * lies along it, so a low strike or a reeling body can't hoist the whole animal off the sand.
 */
function settle(rig: Rig, pose: Pose, m: Matrices, floor: number): Matrices {
  const { limp, limbs } = carried(rig);
  const j = { ...pose.j };
  // Upside down, the turn that raises a part is the other one. It fades out as the body passes side on.
  const facing = Math.cos((pose.root.rot * Math.PI) / 180) * pose.root.sy;
  const weight = Math.min(1, Math.abs(facing) * 2);
  if (!weight) return m;
  rig.limp.forEach((part, i) => {
    if ("squash" in part) return;
    const { joint, bend } = part;
    const dir = bend * (facing < 0 ? -1 : 1);
    const give = needed(limp[i]!, limbs[i]!, j, m, floor, dir) * weight;
    if (give <= 0) return;
    j[joint] = (j[joint] ?? 0) + dir * give;
    m = localMatrices(rig, { ...pose, j });
  });
  return m;
}

/** The shortest a squashed part gets, as a share of its hanging length. */
const SQUASH = 0.2;

/**
 * Presses the squashing parts up toward their root until they clear `floor`. Unlike a turn this has no
 * direction to choose, so a part swinging from one side to the other stays put from frame to frame.
 */
function squash(rig: Rig, m: Matrices, floor: number): Matrices {
  const { limp } = carried(rig);
  let out = m;
  rig.limp.forEach((part, i) => {
    if (!("squash" in part)) return;
    const reach = lowest(limp[i]!, out);
    if (reach <= floor) return;
    const top = rig.joints.find((j) => j.id === part.joint)!;
    const py = apply(out[top.parent ?? "root"]!, top.pivot)[1];
    const k = Math.max(SQUASH, Math.min(1, (floor - py) / (reach - py)));
    const press: Matrix = [1, 0, 0, k, 0, py * (1 - k)];
    out = { ...out };
    // Joints are listed parent first.
    const under = new Set([part.joint]);
    for (const j of rig.joints) if (under.has(j.id) || (j.parent && under.has(j.parent))) {
      under.add(j.id);
      out[j.id] = multiply(press, out[j.id]!);
    }
  });
  return out;
}

/**
 * A planted paw lies level: its joint turns back whatever the leg above it and the body have turned. Without
 * this a swung leg digs one toe in and the whole animal is hoisted onto it.
 */
function level(rig: Rig, pose: Pose): Pose {
  let j: Pose["j"] | null = null;
  for (const { foot, paw } of carried(rig).legs) {
    const weight = 1 - (pose.free?.[foot] ?? 0);
    if (!paw || weight <= 0) continue;
    const own = pose.j[paw] ?? 0;
    const flat = -(pose.root.rot + (pose.j[`${foot}1`] ?? 0) + (pose.j[`${foot}2`] ?? 0));
    if (own !== flat) (j ??= { ...pose.j })[paw] = own + (flat - own) * weight;
  }
  return j ? { ...pose, j } : pose;
}

/** The longest a planted leg is drawn out, against its length in the art. */
export const LEG_STRETCH = 1.4;

/**
 * Puts every planted foot's own sole on the ground, by lengthening or shortening its leg from the hip down.
 * Each leg is done on its own, so a pitched or squatting body can't leave one foot hanging while another
 * stands. A vertical stretch keeps a level sole level and moves nothing sideways.
 */
function plant(rig: Rig, pose: Pose, m: Matrices): void {
  for (const { foot, hip, joints, painted: sole, drawn } of carried(rig).legs) {
    const weight = 1 - (pose.free?.[foot] ?? 0);
    if (weight <= 0) continue;
    const py = apply(m[hip.parent ?? "root"]!, hip.pivot)[1];
    const reach = lowest(sole, m) - py;
    // A leg lying flat or pointing up has no height to change.
    if (reach < 1) continue;
    const height = Math.max(1, Math.min(drawn * LEG_STRETCH, GROUND - py));
    const k = 1 + (height / reach - 1) * weight;
    if (k === 1) continue;
    const press: Matrix = [1, 0, 0, k, 0, py * (1 - k)];
    for (const id of joints) m[id] = multiply(press, m[id]!);
  }
}

/** Where a floating animal rides: the art y for its swim anchor, and the sand under it if any. */
export type Afloat = { y: number; floor: boolean };

export function jointMatrices(rig: Rig, posed: Pose, afloat?: Afloat): Matrices {
  // Swimmers have no footing to keep.
  const pose = afloat ? posed : level(rig, posed);
  let m = localMatrices(rig, pose);
  const ride = (from: Matrices) => {
    const { joint, at } = rig.anchors.swim!;
    return afloat!.y - apply(from[joint]!, at)[1] - pose.root.lift;
  };
  // In open water nothing is in the way. Over sand, limp parts may not reach under it or bear the weight.
  if (!afloat || afloat.floor) {
    const support = lowest(carried(rig).support, m);
    const floor = afloat ? Math.max(support, GROUND - ride(m)) : support;
    m = squash(rig, settle(rig, pose, m, floor), floor);
  }
  // Whatever the joints do, the lowest point rests on the ground line, or the swim anchor rides at its
  // line in the water (never through the sand, where there is sand); `lift` then raises it.
  let dy: number;
  if (afloat) {
    dy = ride(m);
    if (afloat.floor) dy = Math.min(dy, GROUND - lowest(carried(rig).all, m));
  // A dive needs water: on sand a negative lift does nothing.
  } else dy = GROUND - lowest(carried(rig).all, m) - Math.max(0, pose.root.lift);
  if (dy !== 0) for (const id of Object.keys(m)) m[id] = [m[id]![0], m[id]![1], m[id]![2], m[id]![3], m[id]![4], m[id]![5] + dy];
  if (!afloat) plant(rig, pose, m);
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
