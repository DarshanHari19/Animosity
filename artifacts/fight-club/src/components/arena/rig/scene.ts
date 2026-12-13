/** Placing two rigs on a stage and finding where a strike lands. Pure geometry, in stage pixels. */
import { cubeRootScale } from "@/lib/arena";
import { apply, bounds, GROUND, jointMatrices, neutralPose, posedPolygons, rigExtent, type Matrices } from "./pose";
import { RIGS } from "./rigs";
import type { Pose, Side, Species, Vec } from "./types";

export type Size = { width: number; height: number };
export type Placement = {
  species: Species;
  /** Stage pixels per art unit. */
  scale: number;
  /** +1 faces right (red corner), -1 is mirrored (blue corner). */
  dir: 1 | -1;
  ox: number;
  oy: number;
  stageWidth: number;
  extent: [number, number];
};
export type Scene = Size & { groundY: number; red: Placement; blue: Placement };

/** One fighter at one instant: its pose, forward travel in pixels and any extra neck pitch to reach. */
export type Fighter = { pose: Pose; dx: number; aim: number };

/** Largest share of the stage one figure may cover, what the two may cover together, and where the feet go. */
const MAX_WIDTH = 0.58;
const MAX_PAIR_WIDTH = 0.82;
const MAX_HEIGHT = 0.6;
export const GROUND_LINE = 0.83;
const MARGIN = 0.03;

export function layoutScene(size: Size, red: { species: Species; mass: number }, blue: { species: Species; mass: number }): Scene {
  const masses = cubeRootScale(red.mass, blue.mass);
  const extents = [rigExtent(RIGS[red.species]), rigExtent(RIGS[blue.species])] as const;
  const geo = extents.map(([w, h]) => Math.sqrt(w * h));
  // One shared reference size, so the painted silhouettes keep the cube-root mass ratio.
  const perUnit = extents.map(([w], i) => (w * masses[i]!) / geo[i]!);
  const reference = Math.min(
    (MAX_PAIR_WIDTH * size.width) / (perUnit[0]! + perUnit[1]!),
    ...extents.map(([w, h], i) => Math.min((MAX_WIDTH * size.width) / w, (MAX_HEIGHT * size.height) / h) * geo[i]! / masses[i]!),
  );
  const groundY = size.height * GROUND_LINE;

  const place = (species: Species, i: number, dir: 1 | -1): Placement => {
    const scale = (reference * masses[i]!) / geo[i]!;
    const minX = bounds(posedPolygons(RIGS[species], neutralPose()).flat()).minX;
    return {
      species, scale, dir, extent: extents[i]!,
      ox: size.width * MARGIN - scale * minX, oy: groundY - scale * GROUND, stageWidth: size.width,
    };
  };
  return { ...size, groundY, red: place(red.species, 0, 1), blue: place(blue.species, 1, -1) };
}

/** Art point to stage point, for a figure that has travelled `dx` toward its opponent. */
export function toStage(p: Placement, [x, y]: Vec, dx = 0): Vec {
  const along = p.ox + p.scale * x + dx;
  return [p.dir === 1 ? along : p.stageWidth - along, p.oy + p.scale * y];
}

export function fighterMatrices(scene: Scene, side: Side, f: Fighter): Matrices {
  const rig = RIGS[scene[side].species];
  const pose = f.aim ? { ...f.pose, j: { ...f.pose.j, [rig.aim]: (f.pose.j[rig.aim] ?? 0) + f.aim } } : f.pose;
  return jointMatrices(rig, pose);
}

export function fighterPolygons(scene: Scene, side: Side, f: Fighter): Vec[][] {
  const p = scene[side];
  const m = fighterMatrices(scene, side, f);
  return posedPolygons(RIGS[p.species], f.pose, m).map((poly) => poly.map((pt) => toStage(p, pt, f.dx)));
}

export function weaponPoint(scene: Scene, side: Side, f: Fighter): Vec {
  const p = scene[side];
  const { joint, at } = RIGS[p.species].weapon;
  return toStage(p, apply(fighterMatrices(scene, side, f)[joint]!, at), f.dx);
}

function inside([x, y]: Vec, poly: Vec[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]!, [bx, by] = poly[j]!;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** 0 inside any polygon, else the distance to the nearest edge. */
export function segmentDistance(point: Vec, polys: Vec[][]): number {
  let best = Infinity;
  for (const poly of polys) {
    if (inside(point, poly)) return 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
      const len = (bx - ax) ** 2 + (by - ay) ** 2;
      const u = len ? Math.min(1, Math.max(0, ((point[0] - ax) * (bx - ax) + (point[1] - ay) * (by - ay)) / len)) : 0;
      best = Math.min(best, Math.hypot(point[0] - ax - u * (bx - ax), point[1] - ay - u * (by - ay)));
    }
  }
  return best;
}

/** The x where a horizontal line at `y` first meets the polygons, coming from the `dir` = +1 (left) side. */
function frontEdge(polys: Vec[][], y: number, dir: 1 | -1): number | null {
  let best: number | null = null;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
      if ((ay > y) === (by > y)) continue;
      const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
      if (best === null || (dir === 1 ? x < best : x > best)) best = x;
    }
  }
  return best;
}

export type Contact = {
  /** Forward travel that brings the striking point onto the target. */
  dx: number;
  /** Extra neck pitch needed to reach a shorter target. */
  aim: number;
};

/** How far the actor must travel, and how far to dip its head, for its weapon to meet the target. */
export function solveContact(scene: Scene, actor: Side, actorPose: Pose, target: Fighter): Contact {
  const other: Side = actor === "red" ? "blue" : "red";
  const { dir } = scene[actor];
  const polys = fighterPolygons(scene, other, target);
  const b = bounds(polys.flat());
  const height = b.maxY - b.minY;
  const low = b.maxY - Math.min(3, height * 0.1), high = b.minY + height * 0.18;
  const tipAt = (aim: number) => weaponPoint(scene, actor, { pose: actorPose, dx: 0, aim });

  let aim = 0, miss = Infinity;
  for (let step = 0; step <= 30; step++) {
    // Smallest pitch first: 0, +2, -2, +4, ... downward pitch may go further than upward.
    for (const angle of step ? [step * 2, -step * 2] : [0]) {
      if (angle < -24) continue;
      const y = tipAt(angle)[1];
      const off = Math.max(0, high - y, y - low);
      if (off < miss - 0.01) { miss = off; aim = angle; }
    }
    if (miss === 0) break;
  }

  const tip = tipAt(aim);
  const want = Math.min(Math.max(tip[1], b.minY + 1), low);
  // A gap between legs or under a chin has no edge at this exact height, so look just around it.
  let edge: number | null = null;
  for (let off = 0; edge === null && off <= height; off += 1) {
    edge = frontEdge(polys, want - off, dir) ?? frontEdge(polys, want + off, dir);
  }
  const x = edge ?? (dir === 1 ? b.minX : b.maxX);
  return { dx: (x - tip[0]) * dir + 1.5, aim };
}
