/** Test helpers: read fighters' positions back out of the rendered SVG, in stage pixels. */
import { apply, multiply, type Matrix } from "./pose";
import { RIGS } from "./rigs";
import type { Side, Species, Vec } from "./types";

const parse = (value: string | null): Matrix => value!.slice(7, -1).split(" ").map(Number) as Matrix;
const figure = (stage: Element, side: Side) => stage.querySelector(`[data-side="${side}"]`)!;

/** Every painted silhouette polygon of one fighter, optionally only those of one joint. */
export function renderedPolygons(stage: Element, side: Side, joint?: string): Vec[][] {
  const fig = figure(stage, side);
  const outer = parse(fig.getAttribute("transform"));
  return [...fig.querySelectorAll(`[data-pass="outline"] [data-joint${joint ? `="${joint}"` : ""}]`)].flatMap((group) => {
    const m = multiply(outer, parse(group.getAttribute("transform")));
    return [...group.querySelectorAll("polygon:not([display])")].map((polygon) =>
      polygon.getAttribute("points")!.split(" ").map((pair) => apply(m, pair.split(",").map(Number) as Vec)));
  });
}

/** Every polygon of the marks showing on one fighter (all of them, or one kind), in stage pixels: where the scratches and scuffs really are. */
export function renderedMarks(stage: Element, side: Side, kind?: string): Vec[][] {
  const fig = figure(stage, side);
  const outer = parse(fig.getAttribute("transform"));
  return [...fig.querySelectorAll(`[data-mark${kind ? `="${kind}"` : ""}]:not([display])`)].flatMap((group) => {
    const m = multiply(outer, parse(group.getAttribute("transform")));
    return [...group.querySelectorAll("polygon")].map((polygon) =>
      polygon.getAttribute("points")!.split(" ").map((pair) => apply(m, pair.split(",").map(Number) as Vec)));
  });
}

/** Where a named anchor of the drawn animal is now. */
export function renderedAnchor(stage: Element, side: Side, species: Species, name: string): Vec {
  const fig = figure(stage, side);
  const { joint, at } = RIGS[species].anchors[name]!;
  const group = fig.querySelector(`[data-joint="${joint}"]`)!;
  return apply(multiply(parse(fig.getAttribute("transform")), parse(group.getAttribute("transform"))), at);
}

function inside([x, y]: Vec, poly: Vec[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]!, [bx, by] = poly[j]!;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

function toEdge([px, py]: Vec, poly: Vec[]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]!, [bx, by] = poly[i]!;
    const len = (bx - ax) ** 2 + (by - ay) ** 2;
    const u = len ? Math.min(1, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len)) : 0;
    best = Math.min(best, Math.hypot(px - ax - u * (bx - ax), py - ay - u * (by - ay)));
  }
  return best;
}

/** Positive outside every polygon (the gap), negative inside (how deep). */
export function signedSeparation(point: Vec, polys: Vec[][]): number {
  let gap = Infinity, depth = 0;
  for (const poly of polys) {
    const d = toEdge(point, poly);
    const within = inside(point, poly);
    if (within) depth = Math.max(depth, d);
    if (!within || d === 0) gap = Math.min(gap, d);
  }
  return depth > 0 ? -depth : gap;
}

/** The deepest any corner of one shape set sits inside the other. */
export function overlapDepth(a: Vec[][], b: Vec[][]): number {
  const into = (from: Vec[][], to: Vec[][]) => Math.max(0, ...from.flat().map((p) => -signedSeparation(p, to)));
  return Math.max(into(a, b), into(b, a));
}

export function heightOf(polys: Vec[][]): number {
  const ys = polys.flat().map((p) => p[1]);
  return Math.max(...ys) - Math.min(...ys);
}
