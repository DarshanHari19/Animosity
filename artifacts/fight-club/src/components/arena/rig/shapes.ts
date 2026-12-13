/** Compact authoring helpers for polygon art. */
import type { Color, Shape, Vec } from "./types";

export function pts(spec: string): Vec[] {
  return spec.trim().split(/\s+/).map((pair) => {
    const [x, y] = pair.split(",").map(Number);
    return [x!, y!];
  });
}

/** A silhouette polygon. */
export const poly = (fill: Color, spec: string, extra: Partial<Shape> = {}): Shape => ({ fill, pts: pts(spec), ...extra });
/** A facet or facial detail painted over the silhouette. */
export const facet = (fill: Color, spec: string, extra: Partial<Shape> = {}): Shape => poly(fill, spec, { detail: true, ...extra });
/** A detail with its own crisp edge. */
export const edged = (fill: Color, spec: string, extra: Partial<Shape> = {}): Shape => poly(fill, spec, { edge: true, ...extra });

/** A far-side copy of near-side art: shifted toward the middle and darkened. */
export function farCopy(shapes: Shape[], dx: number, dy: number): Shape[] {
  return shapes.map((s) => ({
    ...s,
    pts: s.pts.map(([x, y]) => [x + dx, y + dy] as Vec),
    fill: s.fill === "base" || s.fill === "light" ? "far" : s.fill === "cream" ? "shade" : "farShade",
  }));
}
