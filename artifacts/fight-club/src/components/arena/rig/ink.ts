/**
 * Whether two painted figures touch. Every figure is drawn over a 4.5 px outline, so what the eye sees
 * reaches 2.25 px past its geometry, and edges can cross where no corner of either is inside the other.
 */
import { OUTLINE } from "./rig-art";
import type { Side, Vec } from "./types";

/** Overlap of the two outlines that can't be seen. */
const FORGIVEN = 2;
/** The least daylight between two geometries for their ink to overlap no more than that. */
export const CLEARANCE = OUTLINE - FORGIVEN;

/** A place the two are meant to touch: meetings within `r` of it are not faults. */
export type Zone = {
  at: Vec; r: number;
  /** For `headway`: this contact point is the other figure's, so it stays put while `mine` slides. */
  still?: boolean;
  /**
   * Whose strike this is. Only its `limb` against the other figure's `onto` is excused; anything else meeting
   * here is a fault like any other. A zone with no `by` excuses whatever lies in it.
   */
  by?: Side;
  limb?: ReadonlySet<string>;
  onto?: ReadonlySet<string>;
};
export type Box = { minX: number; maxX: number; minY: number; maxY: number };

export function boxOf(points: readonly Vec[]): Box {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY };
}

export const apart = (a: Box, b: Box, by: number) =>
  a.minX - b.maxX >= by || b.minX - a.maxX >= by || a.minY - b.maxY >= by || b.minY - a.maxY >= by;

/** Which figure some outlines are, and the limb each belongs to. */
export type Owned = { side: Side; owners: readonly string[] };

/** A figure's polygons with their boxes, worked out once for any number of comparisons. */
export type Shapes = { polys: Vec[][]; boxes: Box[]; box: Box; of?: Owned };
export function shapes(polys: Vec[][], of?: Owned): Shapes {
  const boxes = polys.map(boxOf);
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const b of boxes) {
    if (b.minX < box.minX) box.minX = b.minX;
    if (b.maxX > box.maxX) box.maxX = b.maxX;
    if (b.minY < box.minY) box.minY = b.minY;
    if (b.maxY > box.maxY) box.maxY = b.maxY;
  }
  return { polys, boxes, box, of };
}

function inside(x: number, y: number, poly: Vec[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Half way from p to the nearest point of segment ab, if that is nearer than `gap`. */
function beside(p: Vec, a: Vec, b: Vec, gap: number): Vec | null {
  const sx = b[0] - a[0], sy = b[1] - a[1];
  const len = sx * sx + sy * sy;
  const u = len ? Math.min(1, Math.max(0, ((p[0] - a[0]) * sx + (p[1] - a[1]) * sy) / len)) : 0;
  const x = a[0] + u * sx, y = a[1] + u * sy;
  const dx = p[0] - x, dy = p[1] - y;
  return dx * dx + dy * dy < gap * gap ? [(p[0] + x) / 2, (p[1] + y) / 2] : null;
}

/** Where two segments cross, or come nearer than `gap`; null if they don't. */
function near(a: Vec, b: Vec, c: Vec, d: Vec, gap: number): Vec | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const det = rx * sy - ry * sx;
  if (det) {
    const u = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / det, v = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / det;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return [a[0] + u * rx, a[1] + u * ry];
  }
  return beside(a, c, d, gap) ?? beside(b, c, d, gap) ?? beside(c, a, b, gap) ?? beside(d, a, b, gap);
}

/** Whether this zone lets polygon `i` of `a` and polygon `j` of `b` meet at all. */
function allows(z: Zone, a: Shapes, i: number, b: Shapes, j: number): boolean {
  if (!z.by) return true;
  const mine = a.of?.side === z.by;
  const striker = mine ? a.of?.owners[i] : b.of?.owners[j], receiver = mine ? b.of?.owners[j] : a.of?.owners[i];
  return !!striker && !!receiver && !!z.limb?.has(striker) && !!z.onto?.has(receiver);
}

const excused = ([x, y]: Vec, zones: readonly Zone[], a: Shapes, i: number, b: Shapes, j: number) =>
  zones.some((z) => (x - z.at[0]) ** 2 + (y - z.at[1]) ** 2 <= z.r * z.r && allows(z, a, i, b, j));

/**
 * The first place outside every zone where the outlines of `a` and `b` are nearer than CLEARANCE, or one is
 * inside the other; null if there is none.
 */
export function meetingOf(a: Shapes, b: Shapes, zones: readonly Zone[] = [], gap = CLEARANCE): Vec | null {
  if (apart(a.box, b.box, gap)) return null;
  for (let i = 0; i < a.polys.length; i++) {
    if (apart(a.boxes[i]!, b.box, gap)) continue;
    const p = a.polys[i]!;
    for (let j = 0; j < b.polys.length; j++) {
      if (apart(a.boxes[i]!, b.boxes[j]!, gap)) continue;
      const q = b.polys[j]!;
      for (let k = 0, l = p.length - 1; k < p.length; l = k++) {
        const from = p[l]!, to = p[k]!;
        const bj = b.boxes[j]!;
        if (Math.min(from[0], to[0]) - bj.maxX >= gap || bj.minX - Math.max(from[0], to[0]) >= gap
          || Math.min(from[1], to[1]) - bj.maxY >= gap || bj.minY - Math.max(from[1], to[1]) >= gap) continue;
        for (let m = 0, n = q.length - 1; m < q.length; n = m++) {
          const found = near(from, to, q[n]!, q[m]!, gap);
          if (found && !excused(found, zones, a, i, b, j)) return found;
        }
      }
      for (const [x, y] of p) if (inside(x, y, q) && !excused([x, y], zones, a, i, b, j)) return [x, y];
      for (const [x, y] of q) if (inside(x, y, p) && !excused([x, y], zones, a, i, b, j)) return [x, y];
    }
  }
  return null;
}

export const meeting = (a: Vec[][], b: Vec[][], zones: readonly Zone[] = [], gap = CLEARANCE) =>
  meetingOf(shapes(a), shapes(b), zones, gap);

/** How finely an edge running through a contact point is looked at, in pixels. */
const SPACING = 4;

/** The radius, in pixels, of an intended contact point: a mouthful or a paw's width at the striker's scale. */
export const contactRadius = (scale: number) => Math.min(40, Math.max(10, 20 * scale));
/** How far from its anchor a striking limb may lie on the other: a jaw reaches back along its head. */
export const REACH = 2.2;

/**
 * How far `mine` can slide toward `dir` (+1 is right) before its ink meets `theirs`; negative is how far it
 * must back off, Infinity that they never meet. `zones` are contact points carried along with `mine`: what
 * meets inside one doesn't stop the slide. A slide of `enough` or more is reported as `enough`, which saves
 * looking at what is too far off to matter.
 */
export function headway(mine: Shapes, theirs: Shapes, dir: 1 | -1, zones: readonly Zone[] = [], gap = CLEARANCE,
  enough = Infinity): number {
  let best = enough;
  /**
   * The points of `poly` to try: its corners, and near a contact point enough of each edge between them that
   * an excused corner can't speak for the whole edge. `ride` is how far the zones are from this figure's.
   */
  const spots = (poly: Vec[], box: Box, still: boolean): Vec[] => {
    if (!zones.some((z) => !!z.still === still
      && box.minX - z.r <= z.at[0] && z.at[0] <= box.maxX + z.r && box.minY - z.r <= z.at[1] && z.at[1] <= box.maxY + z.r)) return poly;
    const out: Vec[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const cuts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SPACING));
      for (let k = 0; k < cuts; k++) out.push([a[0] + ((b[0] - a[0]) * k) / cuts, a[1] + ((b[1] - a[1]) * k) / cuts]);
    }
    return out;
  };
  // Cut up only the polygons that are ever compared.
  const movers: (Vec[] | undefined)[] = [], others: (Vec[] | undefined)[] = [];
  /** Every corner of `corners` against every edge of `edges`; `corners` move when `moving` is true. */
  const sweep = (corners: Vec[], edges: Vec[], moving: boolean, mineAt: number, theirsAt: number) => {
    for (let i = 0, j = edges.length - 1; i < edges.length; j = i++) {
      const [ax, ay] = edges[j]!, [bx, by] = edges[i]!;
      const low = Math.min(ay, by), high = Math.max(ay, by), rise = by - ay;
      // Daylight measured along the floor, for `gap` of daylight square to a sloped edge.
      const slack = gap * (Math.abs(rise) < 1e-6 ? 1 : Math.min(3, Math.hypot(bx - ax, rise) / Math.abs(rise)));
      for (const [cx, cy] of corners) {
        if (cy < low - gap || cy > high + gap) continue;
        const y = Math.min(high, Math.max(low, cy));
        const x = Math.abs(rise) < 1e-6
          // A level edge meets the corner with whichever end comes first.
          ? ((moving ? -dir : dir) === 1 ? Math.min(ax, bx) : Math.max(ax, bx))
          : ax + ((bx - ax) * (y - ay)) / rise;
        const slide = (moving ? (x - cx) * dir : (cx - x) * dir) - slack;
        if (slide >= best) continue;
        // The same meeting is one point on each figure: each zone is tested against the one it rides with.
        let spared = false;
        for (const z of zones) {
          const onCorner = moving !== !!z.still;
          const dx = (onCorner ? cx : x) - z.at[0], dy = (onCorner ? cy : y) - z.at[1];
          if (dx * dx + dy * dy <= z.r * z.r && allows(z, mine, mineAt, theirs, theirsAt)) { spared = true; break; }
        }
        if (!spared) best = slide;
      }
    }
  };
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < mine.polys.length; i++) {
    const a = mine.boxes[i]!;
    for (let j = 0; j < theirs.polys.length; j++) {
      const b = theirs.boxes[j]!;
      if (a.minY - b.maxY >= gap || b.minY - a.maxY >= gap) continue;
      // No corner of this pair can meet sooner than their boxes would.
      const soonest = (dir === 1 ? b.minX - a.maxX : a.minX - b.maxX) - 3 * gap;
      if (soonest < best) pairs.push([soonest, i, j]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [soonest, i, j] of pairs) {
    if (soonest >= best) break;
    sweep(movers[i] ??= spots(mine.polys[i]!, mine.boxes[i]!, false), theirs.polys[j]!, true, i, j);
    sweep(others[j] ??= spots(theirs.polys[j]!, theirs.boxes[j]!, true), mine.polys[i]!, false, i, j);
  }
  return best;
}
