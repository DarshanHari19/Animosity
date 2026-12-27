import type { Animal } from "@workspace/api-client-react";
import { FIGURE_EXTENT, FIGURE_REFERENCE, figureKey, figureSize } from "./animal-figure";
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
 * How wide the old drawing stands in for a rig, as a fraction of the box it is drawn in (1 is as wide as the box): the painted width of the old
 * art, scaled by `fallbackScale`. A rig is never wider than its box; the Komodo dragon's old drawing, scaled up to its rig's size, is 1.24 times.
 */
export const standInWidth = (animal: Pick<Animal, "name" | "primary_weapon">): number => (FIGURE_EXTENT[figureKey(animal)][0] * fallbackScale(animal)) / 240;

/**
 * The one reduction to give every figure of a pair, so that none of the old drawings standing in for a rig is wider than its column (a box
 * at `fit` is `fit` of the column): at most 1, and the same for both so the mass ratio between them holds. Figures that are drawn from their
 * rigs are not counted, only reduced with the rest.
 */
export function columnReduction(fighters: readonly { animal: Pick<Animal, "name" | "primary_weapon">; fit: number; standIn: boolean }[]): number {
  let r = 1;
  for (const { animal, fit, standIn } of fighters) if (standIn) r = Math.min(r, 1 / (fit * standInWidth(animal)));
  return r;
}
