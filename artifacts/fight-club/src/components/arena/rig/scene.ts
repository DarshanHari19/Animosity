/** Placing two rigs on a stage and finding where a strike lands. Pure geometry, in stage pixels. */
import { cubeRootScale } from "@/lib/arena";
import { contactRadius, headway, shapes } from "./ink";
import { ACTIONS, getClip } from "./clips";
import { apply, bounds, GROUND, jointMatrices, neutralPose, posedPolygons, rigExtent, samplePose, type Afloat, type Matrices } from "./pose";
import { RIGS } from "./rigs/registry";
import type { AimWeights, Contact, Pose, Side, Species, Terrain, Vec } from "./types";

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
  /** Set when this animal swims here instead of standing. */
  afloat?: Afloat;
};
export type Scene = Size & { groundY: number; terrain: Terrain; waterY: number | null; red: Placement; blue: Placement };

/**
 * One fighter at one instant: its pose, forward travel and hoist in pixels, any extra pitch to reach, and
 * the angles of any limbs that are holding on.
 */
export type Fighter = { pose: Pose; dx: number; dy?: number; aim: number; aimWith?: AimWeights; bend?: Record<string, number> };

/** Largest share of the stage one figure may cover, what the two may cover together, and where the feet go. */
const MAX_WIDTH = 0.58;
const MAX_PAIR_WIDTH = 0.72;
const MAX_HEIGHT = 0.6;
export const GROUND_LINE = 0.83;
/** The surface of the open ocean, and the most the shallows may cover, as shares of the stage height. */
const OCEAN_LINE = 0.56;
const SHALLOW_MAX = 0.2;

export const floats = (species: Species, terrain: Terrain): boolean =>
  terrain === "ocean" || (terrain === "shallows" && RIGS[species].float.swimmer);

/** The art y the surface has on a swimmer's own drawing. */
function waterline(species: Species): number {
  const rig = RIGS[species];
  return rig.anchors.swim!.at[1] - rig.float.draft;
}
const MARGIN = 0.03;
/** Clear air kept above the tallest pose. */
const HEADROOM = 6;

const reaches = new Map<Species, number>();

/** How high above the floor an animal gets in the tallest pose any of its clips strikes, in art units. */
function reach(species: Species): number {
  let found = reaches.get(species);
  if (found === undefined) {
    const rig = RIGS[species];
    found = 0;
    for (const action of ACTIONS) {
      const clip = getClip(species, action);
      for (let t = 0; t <= clip.duration; t += 80) {
        const pose = samplePose(clip, t);
        found = Math.max(found, GROUND - bounds(posedPolygons(rig, pose).flat()).minY);
      }
    }
    reaches.set(species, found);
  }
  return found;
}

export function layoutScene(
  size: Size, red: { species: Species; mass: number }, blue: { species: Species; mass: number }, terrain: Terrain = "sand",
): Scene {
  const masses = cubeRootScale(red.mass, blue.mass);
  const extents = [rigExtent(RIGS[red.species]), rigExtent(RIGS[blue.species])] as const;
  const geo = extents.map(([w, h]) => Math.sqrt(w * h));
  // One shared reference size, so the painted silhouettes keep the cube-root mass ratio.
  const perUnit = extents.map(([w], i) => (w * masses[i]!) / geo[i]!);
  const groundY = size.height * GROUND_LINE;
  const reference = Math.min(
    (MAX_PAIR_WIDTH * size.width) / (perUnit[0]! + perUnit[1]!),
    ...extents.map(([w, h], i) => Math.min(
      (MAX_WIDTH * size.width) / w, (MAX_HEIGHT * size.height) / h, (groundY - HEADROOM) / reach([red, blue][i]!.species),
    ) * geo[i]! / masses[i]!),
  );

  const place = (species: Species, i: number, dir: 1 | -1): Placement => {
    const scale = (reference * masses[i]!) / geo[i]!;
    const minX = bounds(posedPolygons(RIGS[species], neutralPose()).flat()).minX;
    return {
      species, scale, dir, extent: extents[i]!,
      ox: size.width * MARGIN - scale * minX, oy: groundY - scale * GROUND, stageWidth: size.width,
    };
  };
  const placed = { red: place(red.species, 0, 1), blue: place(blue.species, 1, -1) };
  const both = [placed.red, placed.blue];

  let waterY: number | null = null;
  if (terrain === "ocean") waterY = size.height * OCEAN_LINE;
  else if (terrain === "shallows") {
    // Deep enough to submerge a swimmer to its eyes, shallow enough that a wader keeps its head well out.
    // With two swimmers, the one that needs more water gets it, whichever corner it stands in.
    const swimmers = both.filter((p) => RIGS[p.species].float.swimmer);
    const wanted = swimmers.length
      ? Math.max(...swimmers.map((p) => (GROUND - waterline(p.species)) * p.scale))
      : Math.min(...both.map((p) => p.extent[1] * p.scale)) * 0.3;
    const waders = both.filter((p) => !RIGS[p.species].float.swimmer).map((p) => p.extent[1] * p.scale * 0.45);
    waterY = groundY - Math.max(8, Math.min(wanted, ...waders, size.height * SHALLOW_MAX));
  }
  if (waterY !== null) {
    for (const p of both) {
      if (!floats(p.species, terrain)) continue;
      p.afloat = { y: (waterY - p.oy) / p.scale + RIGS[p.species].float.draft, floor: terrain === "shallows" };
    }
  }
  return { ...size, groundY, terrain, waterY, ...placed };
}

/** Art point to stage point, for a figure that has travelled `dx` toward its opponent. */
export function toStage(p: Placement, [x, y]: Vec, dx = 0, dy = 0): Vec {
  const along = p.ox + p.scale * x + dx;
  return [p.dir === 1 ? along : p.stageWidth - along, p.oy + p.scale * y + dy];
}

export function fighterMatrices(scene: Scene, side: Side, f: Fighter): Matrices {
  const rig = RIGS[scene[side].species];
  const { afloat } = scene[side];
  let pose = f.pose;
  if (f.aim) {
    const j = { ...pose.j };
    for (const [joint, weight] of Object.entries(f.aimWith ?? { neck: 1 })) j[joint] = (j[joint] ?? 0) + f.aim * weight;
    pose = { ...pose, j };
  }
  // Holding limbs are part of the pose, so the figure is stood on the floor with them where they really are.
  if (f.bend) pose = { ...pose, j: { ...pose.j, ...f.bend } };
  return jointMatrices(rig, pose, afloat);
}

/** How far the drawing reaches back toward its own wall (stage px past it is positive), without building it. */
export function behindWall(scene: Scene, side: Side, f: Fighter): number {
  const p = scene[side];
  const m = fighterMatrices(scene, side, f);
  let edge = Infinity;
  for (const part of RIGS[p.species].parts) for (const shape of part.shapes) {
    if (shape.detail || (shape.eyes && shape.eyes !== f.pose.eyes)) continue;
    for (let i = 0; i < shape.pts.length; i++) {
      const t = m[shape.bind?.[i] ?? part.joint]!, [x, y] = shape.pts[i]!;
      const along = t[0] * x + t[2] * y + t[4];
      if (along < edge) edge = along;
    }
  }
  // In its own frame both sides face the same way, so the back wall is at travel zero for either.
  return -(p.ox + p.scale * edge + f.dx);
}

export function fighterPolygons(scene: Scene, side: Side, f: Fighter): Vec[][] {
  const p = scene[side];
  const m = fighterMatrices(scene, side, f);
  return posedPolygons(RIGS[p.species], f.pose, m).map((poly) => poly.map((pt) => toStage(p, pt, f.dx, f.dy)));
}

/** A named anchor of one fighter, in stage pixels. */
export function anchorPoint(scene: Scene, side: Side, f: Fighter, name: string, m: Matrices = fighterMatrices(scene, side, f)): Vec {
  const p = scene[side];
  const { joint, at } = RIGS[p.species].anchors[name]!;
  return toStage(p, apply(m[joint]!, at), f.dx, f.dy);
}

/** The strike anchor with the aim joint pitched: what a contact pair moves. */
function strikePoint(scene: Scene, side: Side, f: Fighter, pair: Contact, aim: number): Vec {
  return anchorPoint(scene, side, { ...f, aim, aimWith: pair.aim }, pair.strike[0]!);
}

function inside([x, y]: Vec, poly: Vec[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]!, [bx, by] = poly[j]!;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

/** Positive: the gap to the nearest polygon. Negative: how deep inside one the point is. */
export function signedDistance(point: Vec, polys: Vec[][]): number {
  let gap = Infinity, depth = 0;
  for (const poly of polys) {
    let near = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
      const len = (bx - ax) ** 2 + (by - ay) ** 2;
      const u = len ? Math.min(1, Math.max(0, ((point[0] - ax) * (bx - ax) + (point[1] - ay) * (by - ay)) / len)) : 0;
      near = Math.min(near, Math.hypot(point[0] - ax - u * (bx - ax), point[1] - ay - u * (by - ay)));
    }
    const within = inside(point, poly);
    if (within) depth = Math.max(depth, near);
    // Inside at no depth is on the outline.
    if (!within || near === 0) gap = Math.min(gap, near);
  }
  return depth > 0 ? -depth : gap;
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

/** How far a strike sinks into the surface it meets, in pixels. */
const BITE_IN = 2;

export type Seat = {
  /** Extra forward travel that puts the strike anchor on the target. */
  dx: number;
  /** Extra pitch of the aim joint. */
  aim: number;
};

/**
 * Seats the leading strike anchor on the target's surface, as close to one of the intended regions as the
 * pitch of the aim joint allows. `from` is the pitch in use a moment ago, to keep a held grip steady, and
 * `within` limits the search to pitches near it.
 */
export function seat(scene: Scene, actor: Side, fighter: Fighter, target: Fighter, pair: Contact, from = 0, within = Infinity): Seat {
  const other: Side = actor === "red" ? "blue" : "red";
  const { dir } = scene[actor];
  const matrices = fighterMatrices(scene, other, target);
  const polys = fighterPolygons(scene, other, target);
  const b = bounds(polys.flat());
  const zones = pair.onto.map((name) => anchorPoint(scene, other, target, name, matrices));
  const body = shapes(polys);
  const radius = contactRadius(scene[actor].scale) * 0.8;

  let best: (Seat & { score: number }) | null = null;
  // Downward pitch may go further than upward.
  for (let aim = Math.max(-30, from - within); aim <= Math.min(90, from + within); aim += 6) {
    const tip = strikePoint(scene, actor, fighter, pair, aim);
    // Above or below the whole target, only the nearest height that reaches it can be hit.
    const y = Math.min(Math.max(tip[1], b.minY + 1), b.maxY - 2);
    let edge: number | null = null;
    for (let off = 0; edge === null && off <= b.maxY - b.minY; off += 1) {
      edge = frontEdge(polys, y - off, dir) ?? frontEdge(polys, y + off, dir);
    }
    if (edge === null) continue;
    const near = Math.min(...zones.map(([zx, zy]) => Math.hypot(edge - zx, y - zy)));
    // Something else may get there before the strike does, and then that is as far as the lunge goes.
    const posed = { ...fighter, aim, aimWith: pair.aim };
    const points = pair.strike.map((name) => ({ at: anchorPoint(scene, actor, posed, name), r: radius }));
    const room = headway(shapes(fighterPolygons(scene, actor, posed)), body, dir, points);
    const wanted = (edge - tip[0]) * dir + BITE_IN;
    const short = Math.max(0, wanted - room - BITE_IN);
    const score = near + Math.abs(tip[1] - y) * 4 + Math.abs(aim) * 0.2 + Math.abs(aim - from) * 0.5 + short * 6;
    if (!best || score < best.score) best = { dx: Math.min(wanted, room), aim, score };
  }
  return best ? { dx: best.dx, aim: best.aim } : { dx: 0, aim: 0 };
}
