import type { Animal } from "@workspace/api-client-react";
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

/** The rig that draws an animal, by name, or null for an animal that has none yet (it gets the placeholder). */
export function stillSpecies(animal: Pick<Animal, "name">): Species | null {
  return Object.hasOwn(STILL_EXTENT, animal.name) ? (animal.name as Species) : null;
}

/**
 * The size a placeholder is laid out at: what an animal that has no rig yet is given, a typical rig's (the geometric mean of 220 x 110 is
 * 156, between the crocodile's 121 and the lion's 173), so that its place is neither lost beside the other fighter nor outgrows it, and the
 * cube-root mass ratio between the two still holds. The placeholder itself draws a shadow, whatever the box.
 */
export const PLACEHOLDER_EXTENT: readonly [number, number] = [220, 110];

/**
 * One linear size for the drawing the animal gets: the geometric mean of its painted width and height. The VS screen divides its
 * cube-root mass scale by it, so the visible figures, not their boxes, keep the mass ratio. An animal with no rig yet gets `PLACEHOLDER_EXTENT`.
 */
export function stillSize(animal: Pick<Animal, "name">): number {
  const species = stillSpecies(animal);
  const [w, h] = species ? STILL_EXTENT[species] : PLACEHOLDER_EXTENT;
  return Math.sqrt(w * h);
}

/** At least every drawing's size, so every figure's correction (reference / size) is at least 1. */
export const STILL_REFERENCE = Math.max(...Object.values(STILL_EXTENT).map(([w, h]) => Math.sqrt(w * h)), Math.sqrt(PLACEHOLDER_EXTENT[0] * PLACEHOLDER_EXTENT[1]));
