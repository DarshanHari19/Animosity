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
    out[joint.id] = multiply(out[joint.parent ?? "root"]!, about(joint.pivot, pose.j[joint.id] ?? 0));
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

function maxY(rig: Rig, m: Matrices): number {
  let max = -Infinity;
  for (const part of rig.parts) for (const shape of part.shapes) {
    if (shape.detail) continue;
    for (const [, y] of shapePoints(shape, part.joint, m)) if (y > max) max = y;
  }
  return max;
}

export function jointMatrices(rig: Rig, pose: Pose): Matrices {
  const m = localMatrices(rig, pose);
  // Whatever the joints do, the lowest point rests on the ground line; `lift` then raises it.
  const dy = GROUND - maxY(rig, m) - pose.root.lift;
  if (dy !== 0) for (const id of Object.keys(m)) m[id] = [m[id]![0], m[id]![1], m[id]![2], m[id]![3], m[id]![4], m[id]![5] + dy];
  return m;
}

export function lowestPoint(rig: Rig, pose: Pose): number {
  return maxY(rig, jointMatrices(rig, pose));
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
