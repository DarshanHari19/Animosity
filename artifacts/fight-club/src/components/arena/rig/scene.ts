/** Placing two rigs on a stage and finding where a strike lands. Pure geometry, in stage pixels. */
import { cubeRootScale } from "@/lib/arena";
import { REACH, shapes, type Shapes, type Zone } from "./ink";
import { ACTIONS, getClip } from "./clips";
import { apply, bounds, extremes, GROUND, jointMatrices, neutralPose, owners, posedPolygons, rigExtent, samplePose, type Afloat, type Matrices } from "./pose";
import { SHAKE_MAX } from "./effects";
import { OUTLINE } from "./rig-art";
import { RIGS } from "./rigs/registry";
import type { AimWeights, Attack, Contact, Pose, Rig, Side, Species, Terrain, Vec } from "./types";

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
/**
 * The outline reaches half its width past the geometry, so a sole stands this far above the floor line for its
 * ink to rest on it: planting is judged on what is painted, not on the polygon.
 */
export const SOLE_INK = OUTLINE / 2;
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
/** The least share of the stage an approach leaves between the two. */
export const KEEP_GAP = 0.14;
/**
 * Room, in pixels, an approach leaves for a mirrored attack that follows it, on top of the least gap. Both
 * attack, so each covers half of what is left; with the share of the open space an approach itself spends, this
 * keeps the 24 px a charge may not fall under, through one approach or two.
 */
export const LUNGE_ROOM = 24;
/**
 * The share of the open space each of a mirrored pair is seen to cross in one approach: half of it is theirs
 * to cover, and the walk is 0.45 of the way by the end of the beat (its clip's advance).
 */
const APPROACH_NET = 0.5 * 0.45;
const MIRROR_CLOSE = 14;
/** Clear air kept above the tallest pose. */
/**
 * How far down the caption reaches from the top of the stage, in px: no ink goes above it where the caption is. The
 * caption itself is about 47 px tall on the desktop (checked in verify.mjs), and 38 px on the phone.
 */
export const captionBottom = (width: number) => (width < 500 ? 38 : 50);
/** The caption is at most this share of the stage wide, centred. */
export const CAPTION_SHARE = 0.68;
/** How far down from the top the ink may reach at stage x, with `pad` px of outline and shake: under the caption, or the top edge. */
export const ceilingAt = (width: number, x: number, pad: number): number => {
  const left = width * ((1 - CAPTION_SHARE) / 2), right = width - left;
  return x + pad > left && x - pad < right ? captionBottom(width) + pad : pad;
};
/** Headroom over the tallest pose of every animal: the caption, and the half of the outline that is drawn over the edge. */
/** The most an animal may be drawn smaller than it was before the caption was kept clear, as a share of its old size. */
const SHRINK_MIN = 0.9;
/** What the headroom was before: the top edge and a little. */
const HEADROOM = 6;
const headroom = (width: number) => captionBottom(width) + OUTLINE / 2 + SHAKE_UP + AIM_SLACK;
/** What an aimed limb or a held pose can lift past the tallest pose a clip is sampled at, in px. */
const AIM_SLACK = 1;
const SHAKE_UP = SHAKE_MAX.y;

const reaches = new Map<Species, number>();

/** How high above the floor an animal gets in the tallest pose any of its clips strikes, in art units. */
function reach(species: Species): number {
  let found = reaches.get(species);
  if (found === undefined) {
    const rig = RIGS[species];
    found = 0;
    for (const action of ACTIONS) {
      const clip = getClip(species, action);
      for (let t = 0; t <= clip.duration; t += 20) {
        const pose = samplePose(clip, t);
        found = Math.max(found, GROUND - bounds(posedPolygons(rig, pose).flat()).minY);
      }
    }
    reaches.set(species, found);
  }
  return found;
}

const floatReaches = new Map<string, number>();

/** How high above the surface it floats an animal gets in the tallest pose any of its clips strikes, in art units. */
function floatReach(species: Species, floor: boolean): number {
  const key = `${species}/${floor}`;
  let found = floatReaches.get(key);
  if (found === undefined) {
    const rig = RIGS[species];
    const afloat = { y: rig.float.draft, floor };
    found = 0;
    for (const action of ACTIONS) {
      const clip = getClip(species, action, "actor", true);
      for (let t = 0; t <= clip.duration; t += 20) {
        const pose = samplePose(clip, t);
        found = Math.max(found, -bounds(posedPolygons(rig, pose, jointMatrices(rig, pose, afloat)).flat()).minY);
      }
    }
    floatReaches.set(key, found);
  }
  return found;
}

export function layoutScene(
  size: Size, red: { species: Species; mass: number }, blue: { species: Species; mass: number }, terrain: Terrain = "sand",
): Scene {
  // A floating animal rises from the surface, not from the floor: if its tallest pose would go over the caption, both are drawn
  // smaller, in the one ratio, by what it takes.
  let shrink = 1;
  for (let pass = 0; pass < 3; pass++) {
    const scene = layoutOnce(size, red, blue, terrain, shrink);
    let need = 1;
    for (const side of ["red", "blue"] as const) {
      const p = scene[side];
      if (!p.afloat || scene.waterY === null) continue;
      const tall = p.scale * floatReach(p.species, p.afloat.floor);
      need = Math.min(need, (scene.waterY - headroom(size.width)) / tall);
    }
    if (need >= 1) return scene;
    shrink *= need * 0.999;
  }
  return layoutOnce(size, red, blue, terrain, shrink);
}

function layoutOnce(
  size: Size, red: { species: Species; mass: number }, blue: { species: Species; mass: number }, terrain: Terrain, shrink: number,
): Scene {
  const masses = cubeRootScale(red.mass, blue.mass);
  const extents = [rigExtent(RIGS[red.species]), rigExtent(RIGS[blue.species])] as const;
  const geo = extents.map(([w, h]) => Math.sqrt(w * h));
  // One shared reference size, so the painted silhouettes keep the cube-root mass ratio.
  const perUnit = extents.map(([w], i) => (w * masses[i]!) / geo[i]!);
  const groundY = size.height * GROUND_LINE;
  const reference = shrink * Math.min(
    (MAX_PAIR_WIDTH * size.width) / (perUnit[0]! + perUnit[1]!),
    ...extents.map(([w, h], i) => Math.min(
      (MAX_WIDTH * size.width) / w, (MAX_HEIGHT * size.height) / h, Math.max((groundY - headroom(size.width)) / reach([red, blue][i]!.species), SHRINK_MIN * (groundY - HEADROOM) / reach([red, blue][i]!.species)),
    ) * geo[i]! / masses[i]!),
  );

  // Two of a kind stand as large as the others do, unless that leaves no room to see them close in and still charge:
  // then both are drawn smaller, enough that the gap they start with holds what the approach and the attack ask.
  const pair = reference * (perUnit[0]! + perUnit[1]!);
  const shown = red.species === blue.species
    ? reference * Math.min(1, (size.width * (1 - 2 * MARGIN - KEEP_GAP) - LUNGE_ROOM - MIRROR_CLOSE / APPROACH_NET) / pair)
    : reference;

  const place = (species: Species, i: number, dir: 1 | -1): Placement => {
    const scale = (shown * masses[i]!) / geo[i]!;
    const minX = bounds(posedPolygons(RIGS[species], neutralPose()).flat()).minX;
    return {
      species, scale, dir, extent: extents[i]!,
      ox: size.width * MARGIN + OUTLINE / 2 - scale * minX, oy: groundY - SOLE_INK - scale * GROUND, stageWidth: size.width,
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
  // One look at a fighter asks for these several times over: to keep it off its wall, to outline it, and to
  // find its anchors. Poses are never altered once made, so the pose itself says whether they still hold.
  const last = lastPosed.get(f.pose);
  if (last && last.rig === rig && last.afloat === afloat && last.aim === f.aim && last.aimWith === f.aimWith && last.bend === f.bend)
    return last.m;
  let pose = f.pose;
  if (f.aim) {
    const j = { ...pose.j };
    for (const [joint, weight] of Object.entries(f.aimWith ?? { neck: 1 })) j[joint] = (j[joint] ?? 0) + f.aim * weight;
    pose = { ...pose, j };
  }
  // Holding limbs are part of the pose, so the figure is stood on the floor with them where they really are.
  if (f.bend) pose = { ...pose, j: { ...pose.j, ...f.bend } };
  const m = jointMatrices(rig, pose, afloat);
  lastPosed.set(f.pose, { rig, afloat, aim: f.aim, aimWith: f.aimWith, bend: f.bend, m });
  return m;
}

type Posed = { rig: Rig; afloat: Placement["afloat"]; aim: number; aimWith: Fighter["aimWith"]; bend: Fighter["bend"]; m: Matrices };
const lastPosed = new WeakMap<Pose, Posed>();

/** How far the drawing reaches back toward its own wall (stage px past it is positive), without building it. */
export function behindWall(scene: Scene, side: Side, f: Fighter): number {
  return -wallEdges(scene, side, f)[0];
}

/** How far the furthest forward painted point of `side` is past the stage's far edge, in px (negative inside). */
export function beyondFront(scene: Scene, side: Side, f: Fighter): number {
  return wallEdges(scene, side, f)[1] - scene.width;
}

/** Where the rearmost and the foremost painted points of a figure are along its own travel, in px from its own back wall. */
function wallEdges(scene: Scene, side: Side, f: Fighter): [number, number] {
  const p = scene[side];
  const m = fighterMatrices(scene, side, f);
  const { pts, joints } = extremes(RIGS[p.species], f.pose.eyes);
  let back = Infinity, front = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const t = m[joints[i]!]!, [x, y] = pts[i]!;
    const along = t[0] * x + t[2] * y + t[4];
    if (along < back) back = along;
    if (along > front) front = along;
  }
  // In its own frame both sides face the same way, so the back wall is at travel zero for either.
  return [p.ox + p.scale * back + f.dx, p.ox + p.scale * front + f.dx];
}

export function fighterPolygons(scene: Scene, side: Side, f: Fighter): Vec[][] {
  const p = scene[side];
  const m = fighterMatrices(scene, side, f);
  return posedPolygons(RIGS[p.species], f.pose, m, (pt) => toStage(p, pt, f.dx, f.dy));
}

/** A fighter's outlines, each still known by its limb. */
export function fighterShapes(scene: Scene, side: Side, f: Fighter): Shapes {
  return shapes(fighterPolygons(scene, side, f), { side, owners: owners(RIGS[scene[side].species], f.pose.eyes) });
}

/** The limbs of `side` that a strike on any of `onto` may land on. */
export const receiving = (scene: Scene, side: Side, onto: readonly string[], spare: readonly string[] = []): Set<string> => {
  const regions = RIGS[scene[side].species].regions;
  const out = new Set(onto.flatMap((region) => regions[region] ?? []));
  for (const limb of spare.flatMap((region) => regions[region] ?? [])) out.delete(limb);
  return out;
};

/**
 * Where `by`'s strike may meet the other: about each striking anchor, its striking limb against the receiving
 * regions. Where both strike at once (`clash`), the two striking limbs may also meet each other.
 */
export function strikeZones(
  scene: Scene, by: Side, f: Fighter, move: Attack, r: number, { clash = false, still = false } = {},
): Zone[] {
  const other: Side = by === "red" ? "blue" : "red";
  const contact = RIGS[scene[by].species].contacts[move];
  const limb = new Set(contact.limb);
  const onto = receiving(scene, other, contact.onto, contact.spare);
  const weapons = new Set<string>();
  if (clash) {
    const theirs = RIGS[scene[other].species].contacts[move];
    for (const part of [...theirs.limb, ...(theirs.clash ?? [])]) weapons.add(part);
    for (const part of weapons) onto.add(part);
  }
  const zones: Zone[] = contact.strike.map((name) => ({ at: anchorPoint(scene, by, f, name), r: r * REACH, still, by, limb, onto }));
  // What only comes into play in a clash meets the other's weapons and nothing else.
  if (clash && contact.clash?.length) {
    const extra = new Set(contact.clash);
    for (const zone of [...zones]) zones.push({ ...zone, limb: extra, onto: weapons });
  }
  zones.push(...alsoZones(scene, by, f, contact, still));
  return zones;
}

/** The zones of a contact's secondary limbs, each about its own anchor. */
export function alsoZones(scene: Scene, by: Side, f: Fighter, contact: Contact, still = false): Zone[] {
  const other: Side = by === "red" ? "blue" : "red";
  return (contact.also ?? []).map((extra) => ({
    at: anchorPoint(scene, by, f, extra.at), r: extra.reach * scene[by].scale, still, by, limb: new Set(extra.limb), onto: receiving(scene, other, extra.onto),
  }));
}

/** A named anchor of one fighter, in stage pixels. */
export function anchorPoint(scene: Scene, side: Side, f: Fighter, name: string, m: Matrices = fighterMatrices(scene, side, f)): Vec {
  const p = scene[side];
  const { joint, at } = RIGS[p.species].anchors[name]!;
  return toStage(p, apply(m[joint]!, at), f.dx, f.dy);
}

/** The strike anchor with the aim joint pitched: what a contact pair moves. */
export function strikePoint(scene: Scene, side: Side, f: Fighter, pair: Contact, aim: number): Vec {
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

/** How far a point is from a polygon's outline, or any figure no more than `enough` once it is that near. */
function toOutline(point: Vec, poly: Vec[], enough: number): number {
  let near = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
    // An edge whose box is no nearer than the best so far can't better it.
    if (Math.max(Math.min(ax, bx) - point[0], point[0] - Math.max(ax, bx),
      Math.min(ay, by) - point[1], point[1] - Math.max(ay, by)) >= near) continue;
    const len = (bx - ax) ** 2 + (by - ay) ** 2;
    const u = len ? Math.min(1, Math.max(0, ((point[0] - ax) * (bx - ax) + (point[1] - ay) * (by - ay)) / len)) : 0;
    near = Math.min(near, Math.hypot(point[0] - ax - u * (bx - ax), point[1] - ay - u * (by - ay)));
    if (near <= enough) break;
  }
  return near;
}

/** Positive: the gap to the nearest polygon. Negative: how deep inside one the point is. */
export function signedDistance(point: Vec, polys: Vec[][]): number {
  let gap = Infinity, depth = 0;
  for (const poly of polys) {
    const within = inside(point, poly);
    // Inside, nearer than the depth already found changes nothing.
    const near = toOutline(point, poly, within ? depth : 0);
    if (within) depth = Math.max(depth, near);
    // Inside at no depth is on the outline.
    if (!within || near === 0) gap = Math.min(gap, near);
  }
  return depth > 0 ? -depth : gap;
}

/** Whether a point lies deeper than `by` inside any of the polygons: `signedDistance` < -by, sooner. */
export function buried(point: Vec, polys: Vec[][], by: number): boolean {
  return polys.some((poly) => inside(point, poly) && toOutline(point, poly, by) > by);
}

/** The x where a horizontal line at `y` first meets the polygons, coming from the `dir` = +1 (left) side. */
export function frontEdge(polys: Vec[][], y: number, dir: 1 | -1): number | null {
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

export type Seat = {
  /** Extra forward travel that puts the strike anchor on the target. */
  dx: number;
  /** Extra pitch of the aim joint. */
  aim: number;
};
