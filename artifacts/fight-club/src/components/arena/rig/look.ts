/**
 * What the eye sees of a clinch, rather than where outlines lie. Bodies may overlap in a hold; what must stay
 * readable is each face, who grips whom, and that both animals are on the stage and clear of the caption.
 * Every measure takes draw order into account: only the animal painted in front can cover the one behind.
 */
import { apply, owners } from "./pose";
import { RIGS } from "./rigs/registry";
import { anchorPoint, fighterMatrices, fighterPolygons, signedDistance, toStage, type Fighter, type Scene } from "./scene";
import type { Side, Vec } from "./types";

const other = (s: Side): Side => (s === "red" ? "blue" : "red");

/** How much of the face (eye, muzzle, jaw) may be covered, and how far a grip may be from what it holds, in px. */
export const FACE_VISIBLE = 0.8;
export const GRIP_VISIBLE = 0.6;
export const GRIP_REACH = 6;

/** The caption's height across the middle of the stage, in px: 10 px off the top and a line of 12 or 16 px type. */
export const captionBottom = (width: number) => (width < 500 ? 38 : 50);
/** The caption is at most this share of the stage wide, centred. */
const CAPTION_SHARE = 0.68;

function inside([x, y]: Vec, poly: Vec[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** A regular grid of points, `step` px apart, that lie inside any of the polygons. */
export function sampled(polys: readonly Vec[][], step = 2): Vec[] {
  const out: Vec[] = [];
  for (const poly of polys) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    for (let x = minX + step / 2; x < maxX; x += step) for (let y = minY + step / 2; y < maxY; y += step) {
      if (inside([x, y], poly)) out.push([x, y]);
    }
  }
  return out;
}

/** The share of the points that lie inside any of the polygons: 0 for none. */
export function coveredBy(points: readonly Vec[], polys: readonly Vec[][]): number {
  if (!points.length) return 0;
  let n = 0;
  for (const p of points) if (polys.some((poly) => inside(p, poly))) n++;
  return n / points.length;
}

/** The outlines of a figure's eyes as it is posed now, in stage pixels: the lit part, or the whole mark if it is all ink. */
export function eyePolygons(scene: Scene, side: Side, f: Fighter): Vec[][] {
  const p = scene[side];
  const m = fighterMatrices(scene, side, f);
  const all: { fill: string; poly: Vec[] }[] = [];
  for (const part of RIGS[p.species].parts) for (const s of part.shapes) {
    if (!s.eyes || s.eyes !== f.pose.eyes) continue;
    all.push({ fill: s.fill, poly: s.pts.map((pt) => toStage(p, apply(m[part.joint]!, pt), f.dx, f.dy)) });
  }
  const lit = all.filter((e) => e.fill !== "ink");
  return (lit.length ? lit : all).map((e) => e.poly);
}

/** The outlines of the limbs of `side` named in `limbs`, in stage pixels. */
export function limbPolygons(scene: Scene, side: Side, f: Fighter, limbs: readonly string[]): Vec[][] {
  const names = owners(RIGS[scene[side].species], f.pose.eyes);
  return fighterPolygons(scene, side, f).filter((_, i) => limbs.includes(names[i]!));
}

export type Looked = { face: number; eye: number };

/** How much of `side`'s face and eye is painted over by `by`, 0 to 1 each. */
export function facesCovered(scene: Scene, side: Side, f: Fighter, by: Fighter): Looked {
  const them = fighterPolygons(scene, other(side), by);
  const face = limbPolygons(scene, side, f, RIGS[scene[side].species].regions.face!);
  const eyes = eyePolygons(scene, side, f);
  // The eye is judged on its lit part: the white and the pupil, not the dark lid round it.
  return { face: coveredBy(sampled(face, 3), them), eye: coveredBy(sampled(eyes, 1), them) };
}

/** How much of the gripping limbs of `side` is painted over by the other, 0 to 1. */
export function gripCovered(scene: Scene, side: Side, f: Fighter, by: Fighter): number {
  const limbs = RIGS[scene[side].species].contacts.grapple.limb;
  return coveredBy(sampled(limbPolygons(scene, side, f, limbs), 2), fighterPolygons(scene, other(side), by));
}

/** How far each gripping anchor of `side` is from the surface of the other, in px (negative inside). */
export function gripGaps(scene: Scene, side: Side, f: Fighter, held: Fighter): number[] {
  const them = fighterPolygons(scene, other(side), held);
  return RIGS[scene[side].species].contacts.grapple.strike.map((name) => signedDistance(anchorPoint(scene, side, f, name), them));
}

/** How far the figure is outside the stage, or inside the caption's strip, in px; 0 if it is clear. */
export function outOfFrame(scene: Scene, polys: readonly Vec[][]): number {
  let worst = 0;
  const left = scene.width * ((1 - CAPTION_SHARE) / 2), right = scene.width - left, bottom = captionBottom(scene.width);
  for (const poly of polys) for (const [x, y] of poly) {
    worst = Math.max(worst, -x, x - scene.width, -y, y - scene.height);
    if (x > left && x < right && y < bottom) worst = Math.max(worst, bottom - y);
  }
  return worst;
}

const heightOf = (polys: readonly Vec[][]) => Math.max(...polys.flat().map((p) => p[1])) - Math.min(...polys.flat().map((p) => p[1]));

/** The mean of every corner of the polygons: a centre good enough to say which side of something a part is on. */
function centreOf(polys: readonly Vec[][]): Vec {
  const all = polys.flat();
  return [all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length];
}

/** How far a hold is from the rules of where the two stand, in px (positive is a fault); degrees for the tilt. */
export type Placed = { past: number; away: number; tilt: number; floor: number; stacked: number };

/** Degrees off level of the line from anchor `a` to anchor `b`. */
function offLevel(scene: Scene, side: Side, f: Fighter, a: string, b: string): number {
  const [ax, ay] = anchorPoint(scene, side, f, a), [bx, by] = anchorPoint(scene, side, f, b);
  return Math.abs((Math.atan2(by - ay, Math.abs(bx - ax)) * 180) / Math.PI);
}

/**
 * Where the holder is against what it holds: its eye stays on its own side of the held's shoulder (`past`), and it
 * faces the held's body (`away`). A held swimmer is kept within `LEVEL` degrees of level (`tilt`), and a held
 * animal that stands keeps its muzzle `MUZZLE_CLEAR` px off the floor (`floor`). Two heavy ones meet head-on, their faces
 * level to within `HEADS_LEVEL` of the height of one (`stacked`), not with one head over the other.
 */
export const LEVEL = 35, MUZZLE_CLEAR = 6, HEADS_LEVEL = 0.12;
export function placed(scene: Scene, holder: Side, f: Fighter, fh: Fighter): Placed {
  const them = other(holder), dir = scene[holder].dir;
  const eye = centreOf(eyePolygons(scene, holder, f));
  const shoulder = anchorPoint(scene, them, fh, "shoulder");
  const face = anchorPoint(scene, holder, f, "face"), neck = anchorPoint(scene, holder, f, "neck");
  const result: Placed = { past: 0, away: 0, tilt: 0, floor: 0, stacked: 0 };
  result.past = (eye[0] - shoulder[0]) * dir;
  result.away = (face[0] - neck[0]) * dir <= 0 ? 50 : (eye[0] - centreOf(fighterPolygons(scene, them, fh))[0]) * dir;
  // A long one lies on the floor, and a swimmer has none.
  const heldBody = RIGS[scene[them].species].body;
  if (heldBody !== "long" && heldBody !== "swimmer") result.floor = anchorPoint(scene, them, fh, "face")[1] - (scene.groundY - MUZZLE_CLEAR);
  if (heldBody === "heavy" && RIGS[scene[holder].species].body === "heavy") {
    const tall = heightOf(fighterPolygons(scene, holder, f));
    result.stacked = Math.abs(face[1] - anchorPoint(scene, them, fh, "face")[1]) - tall * HEADS_LEVEL;
  }
  if (heldBody === "swimmer") result.tilt = Math.max(offLevel(scene, them, fh, "neck", "face"), offLevel(scene, them, fh, "flank", "shoulder")) - LEVEL;
  return result;
}
