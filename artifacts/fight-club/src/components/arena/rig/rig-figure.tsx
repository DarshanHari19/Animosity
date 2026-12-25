/** @jsxRuntime automatic */
/** @jsxImportSource react */
// The pragma lets the share-poster build (which loads files outside the app bundler) compile the JSX.
import { bounds, GROUND, neutralPose, posedPolygons } from "./pose";
import { OUTLINE, RigArt } from "./rig-art";
import { RIGS } from "./rigs/registry";
import type { Pose, Rig, Species } from "./types";

const WIDTH = 240, HEIGHT = 140;

const fits = new WeakMap<Rig, ReturnType<typeof measure>>();

/**
 * How the standing drawing sits in the frame with its outline on: shrunk about its feet and slid in only as
 * far as it has to be. The stage places rigs itself and doesn't use this.
 */
function measure(rig: Rig) {
  const b = bounds(posedPolygons(rig, neutralPose()).flat());
  const w = b.maxX - b.minX, h = b.maxY - b.minY;
  const s = Math.min(1, (WIDTH - OUTLINE) / w, (HEIGHT - OUTLINE) / h);
  const slide = (from: number, lo: number, hi: number, size: number) =>
    Math.min(size - OUTLINE / 2 - s * hi, Math.max(OUTLINE / 2 - s * lo, from));
  const y = slide((1 - s) * GROUND, b.minY, b.maxY, HEIGHT);
  return {
    s, size: [s * w + OUTLINE, s * h + OUTLINE] as const,
    x: slide((1 - s) * (WIDTH / 2), b.minX, b.maxX, WIDTH), y,
    /** Where the lowest point of the drawing is in the frame, outline not counted. */
    bottom: y + s * b.maxY,
  };
}

/** Measured once for each rig: a page redraws its figures whenever anything on it changes. */
function fit(species: Species) {
  const rig = RIGS[species];
  let found = fits.get(rig);
  if (!found) fits.set(rig, (found = measure(rig)));
  return found;
}

/** Painted [width, height] of the figure in viewBox units, outline included. */
export function rigFigureExtent(species: Species): readonly [number, number] {
  return fit(species).size;
}

/**
 * Where the feet stand in the frame, in viewBox units, outline not counted: the lowest point of the drawing. A shrunk drawing stands on the ground
 * line, one that isn't on a little below it, so a page that wants every animal's feet on one edge has to ask.
 */
export function rigFigureBottom(species: Species): number {
  return fit(species).bottom;
}

/** A still rig in the same 240 x 140, right-facing frame as AnimalFigure, so it can replace one later. */
export function RigFigure({ species, pose, facing = "right", viewBox = `0 0 ${WIDTH} ${HEIGHT}` }: {
  species: Species; pose?: Pose; facing?: "left" | "right"; viewBox?: string;
}) {
  const { s, x, y } = fit(species);
  return (
    <svg role="img" aria-label={species} viewBox={viewBox} style={{ display: "block", width: "100%", height: "auto", overflow: "visible" }}>
      <g transform={facing === "left" ? `translate(${WIDTH} 0) scale(-1 1)` : undefined}>
        <g transform={`translate(${x} ${y}) scale(${s})`}>
          <RigArt rig={RIGS[species]} pose={pose} />
        </g>
      </g>
    </svg>
  );
}
