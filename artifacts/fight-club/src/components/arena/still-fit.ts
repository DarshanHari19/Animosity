import type { Animal } from "@workspace/api-client-react";
import { FIGURE_REFERENCE, figureKey, figureSize, type FigureKey } from "./animal-figure";
import type { Species } from "./rig/types";

/**
 * Painted [width, height] of each rig's still, in viewBox units (0 0 240 140), outline included: what `rigFigureExtent` measures.
 * It is written out here so that a page can size a figure before the rig is loaded, which keeps the layout still while it arrives.
 * `figure-fit.test.tsx` checks every row against the rig itself; if a rig is redrawn, copy its new `rigFigureExtent` in.
 */
export const STILL_EXTENT: Record<Species, readonly [number, number]> = {
  Lion: [235.5, 127.5], "Saltwater crocodile": [239.5, 61.5], "African bush elephant": [240, 119.3], Orca: [228.5, 116.5],
  Gorilla: [172.5, 118.5], "Great white shark": [234.5, 120.5], Tiger: [240, 116.3], "Grizzly bear": [204, 112.5],
  "Polar bear": [198, 98.5], Rhinoceros: [240, 110], Hippopotamus: [240, 94], "Komodo dragon": [240, 86.9],
};

/** The rig that draws an animal, by name, or null for an animal that has none yet (it keeps its old drawing). */
export function stillSpecies(animal: Pick<Animal, "name">): Species | null {
  return Object.hasOwn(STILL_EXTENT, animal.name) ? (animal.name as Species) : null;
}

/**
 * One linear size for the drawing the animal gets: the geometric mean of its painted width and height, as for the old drawings
 * (see `figureSize`). The VS screen divides its cube-root mass scale by it, so the visible figures, not their boxes, keep the mass ratio.
 */
export function stillSize(animal: Pick<Animal, "name" | "primary_weapon">): number {
  const species = stillSpecies(animal);
  if (!species) return figureSize(animal);
  const [w, h] = STILL_EXTENT[species];
  return Math.sqrt(w * h);
}

/** At least every drawing's size, so every figure's correction (reference / size) is at least 1. */
export const STILL_REFERENCE = Math.max(FIGURE_REFERENCE, ...Object.values(STILL_EXTENT).map(([w, h]) => Math.sqrt(w * h)));

/**
 * How much the old drawing is scaled when it stands in for a rig that could not be had. A page reserves each figure's box from the
 * painted size of its rig (see `stillSize`); the old drawings are painted at their own sizes, a Komodo dragon far smaller in its frame
 * than its rig is, so without this a fallback would be the wrong size for its box and the mass ratio between two fighters would go.
 * Scaled by this, the old drawing is painted exactly as large as the rig would have been. 1 for an animal that has no rig.
 */
export const fallbackScale = (animal: Pick<Animal, "name" | "primary_weapon">): number => stillSize(animal) / figureSize(animal);

/**
 * Where the ink of each old drawing runs, left to right, in its 240-wide frame (facing right; measured in Chrome by drawing each one
 * and finding its painted pixels, as `FIGURE_EXTENT` was: `figure-fit.test.tsx` checks the two agree). They are not centred, and the Komodo
 * dragon's is small and to one side.
 */
export const FIGURE_SPAN: Record<FigureKey, readonly [number, number]> = {
  cat: [10, 225], tiger: [10, 225], bear: [23, 236.5], polar_bear: [23, 236.5], ape: [60.75, 212], rhino: [3.25, 236], hippo: [1.25, 234],
  reptile: [6, 236], shark: [4, 238], elephant: [11.5, 238.5], orca: [4, 238], komodo: [34.75, 223.5],
};

/**
 * How far the old drawing reaches from the middle of its box when it stands in for a rig, as a share of half the box (1 is the box's own edge;
 * a rig stays inside it): the far end of its ink from the middle, scaled by `fallbackScale` about the middle. Either way round, so it does
 * not matter which way the figure faces. The Komodo dragon's, scaled up to its rig's size, is 1.36.
 */
export const standInReach = (animal: Pick<Animal, "name" | "primary_weapon">): number => {
  const [min, max] = FIGURE_SPAN[figureKey(animal)];
  return (fallbackScale(animal) * Math.max(max - 120, 120 - min)) / 120;
};

/**
 * The one reduction to give every figure of a pair, so that none of the old drawings standing in for a rig is wider than its column (a box
 * at `fit` is `fit` of the column, centred in it): at most 1, and the same for both so the mass ratio between them holds. Figures that are drawn from their
 * rigs are not counted, only reduced with the rest.
 */
export function columnReduction(fighters: readonly { animal: Pick<Animal, "name" | "primary_weapon">; fit: number; standIn: boolean }[]): number {
  let r = 1;
  for (const { animal, fit, standIn } of fighters) if (standIn) r = Math.min(r, 1 / (fit * standInReach(animal)));
  return r;
}
