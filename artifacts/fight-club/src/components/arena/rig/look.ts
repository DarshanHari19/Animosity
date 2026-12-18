/**
 * What the eye sees of a clinch, rather than where outlines lie. Bodies may overlap in a hold; what must stay
 * readable is each face, who grips whom, and that both animals are on the stage and clear of the caption.
 * Every measure takes draw order into account: only the animal painted in front can cover the one behind.
 */
import { hanging } from "./grip";
import { apply, owners } from "./pose";
import { OUTLINE } from "./rig-art";
import { RIGS } from "./rigs/registry";
import { anchorPoint, captionBottom, CAPTION_SHARE, fighterMatrices, fighterPolygons, signedDistance, toStage, type Fighter, type Scene } from "./scene";
export { captionBottom };
import type { Body, Side, Vec } from "./types";

const other = (s: Side): Side => (s === "red" ? "blue" : "red");

/** How much of the face (eye, muzzle, jaw) may be covered, and how far a grip may be from what it holds, in px. */
export const FACE_VISIBLE = 0.8;
export const GRIP_VISIBLE = 0.6;
export const GRIP_REACH = 6;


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

/** Half the width of the ink line round every painted shape: it is drawn this far out from the polygon. */
export const HALF_INK = OUTLINE / 2;

type Box = readonly [number, number, number, number];
const boxOf = (poly: readonly Vec[], pad: number): Box => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of poly) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a - pad, b - pad, c + pad, d + pad];
};
const within = ([x, y]: Vec, [a, b, c, d]: Box) => x >= a && x <= c && y >= b && y <= d;

/** Is the point on the polygon or no further than `r` from its edge? */
function reached(p: Vec, poly: Vec[], r: number): boolean {
  if (inside(p, poly)) return true;
  if (r <= 0) return false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const u = len ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len)) : 0;
    if (Math.hypot(p[0] - (ax + u * dx), p[1] - (ay + u * dy)) <= r) return true;
  }
  return false;
}

/**
 * How much of what `mine` paints, as one area, is painted over by `cover`: 0 to 1. Both are drawn with their ink
 * line, `pad` px out from each polygon; a point that lies in two of `mine` counts once.
 */
export function paintedShare(mine: readonly Vec[][], cover: readonly Vec[][], step: number, pad: number): number {
  if (!mine.length || !cover.length) return 0;
  const mineBoxes = mine.map((p) => boxOf(p, pad));
  const [x0, y0, x1, y1] = mineBoxes.reduce((s, b) => [Math.min(s[0], b[0]), Math.min(s[1], b[1]), Math.max(s[2], b[2]), Math.max(s[3], b[3])] as const);
  // Only the part of the cover that can touch it matters.
  const near = cover.filter((poly) => {
    const [a, b, c, d] = boxOf(poly, HALF_INK);
    return c >= x0 && a <= x1 && d >= y0 && b <= y1;
  });
  const nearBoxes = near.map((p) => boxOf(p, HALF_INK));
  let total = 0, hidden = 0;
  for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) {
    const p: Vec = [x, y];
    if (!mine.some((poly, i) => within(p, mineBoxes[i]!) && reached(p, poly, pad))) continue;
    total++;
    if (near.some((poly, i) => within(p, nearBoxes[i]!) && reached(p, poly, HALF_INK))) hidden++;
  }
  return total ? hidden / total : 0;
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

/**
 * How much of `side`'s face and eye is painted over by `by`, 0 to 1 each: the face (eye, muzzle, jaw) as one painted area, covered by the other with its ink line:
 * painted area with its ink line, the eye on its lit part: the white and the pupil, not the dark lid round it.
 */
export function facesCovered(scene: Scene, side: Side, f: Fighter, by: Fighter): Looked {
  const them = fighterPolygons(scene, other(side), by);
  const face = limbPolygons(scene, side, f, RIGS[scene[side].species].regions.face!);
  return { face: paintedShare(face, them, 2, 0), eye: paintedShare(eyePolygons(scene, side, f), them, 1, 0) };
}

/** The gripping limbs of `side`, one list of limb names for each gripping anchor: the limbs that anchor's joint hangs from. */
export function gripLimbs(scene: Scene, side: Side): string[][] {
  const rig = RIGS[scene[side].species], grip = rig.contacts.grapple;
  return grip.strike.map((name) => grip.limb.filter((limb) => hanging(rig, limb).includes(rig.anchors[name]!.joint)));
}

/** How much of the most hidden gripping limb of `side` is painted over by the other, 0 to 1; each limb is judged by itself. */
export function gripCovered(scene: Scene, side: Side, f: Fighter, by: Fighter): number {
  const them = fighterPolygons(scene, other(side), by);
  return Math.max(0, ...gripLimbs(scene, side).map((limbs) => paintedShare(limbPolygons(scene, side, f, limbs), them, 2, 0)));
}

/** How far each gripping anchor of `side` is from the surface of the other, in px (negative inside). */
export function gripGaps(scene: Scene, side: Side, f: Fighter, held: Fighter): number[] {
  const them = fighterPolygons(scene, other(side), held);
  return RIGS[scene[side].species].contacts.grapple.strike.map((name) => signedDistance(anchorPoint(scene, side, f, name), them));
}

/**
 * How far the figure's ink, outline included, is outside the stage on any of its four edges, or inside the caption's
 * strip, in px; 0 if it is clear. `shake` is how far the stage is shaken just now: it moves the ink and not the caption.
 */
export function outOfFrame(scene: Scene, polys: readonly Vec[][], shake: { x: number; y: number } = { x: 0, y: 0 }): number {
  let worst = 0;
  const left = scene.width * ((1 - CAPTION_SHARE) / 2), right = scene.width - left, bottom = captionBottom(scene.width);
  for (const poly of polys) for (const [px, py] of poly) {
    const x = px + shake.x, y = py + shake.y;
    worst = Math.max(worst, HALF_INK - x, x + HALF_INK - scene.width, HALF_INK - y, y + HALF_INK - scene.height);
    if (x + HALF_INK > left && x - HALF_INK < right && y - HALF_INK < bottom) worst = Math.max(worst, bottom - (y - HALF_INK));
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
/** The body types of the big, heavy animals: the elephant's, and the rhinoceros' and hippopotamus' (low-headed). */
const massive = (body: Body) => body === "heavy" || body === "lowhead";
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
  if (massive(heldBody) && massive(RIGS[scene[holder].species].body)) {
    const tall = heightOf(fighterPolygons(scene, holder, f));
    result.stacked = Math.abs(face[1] - anchorPoint(scene, them, fh, "face")[1]) - tall * HEADS_LEVEL;
  }
  if (heldBody === "swimmer") result.tilt = Math.max(offLevel(scene, them, fh, "neck", "face"), offLevel(scene, them, fh, "flank", "shoulder")) - LEVEL;
  return result;
}
