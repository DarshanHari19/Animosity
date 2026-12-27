import { describe, expect, it } from "vitest";
import { FIGURE_EXTENT, FIGURE_REFERENCE, figureKey, figureSize } from "./animal-figure";
import { cubeRootScale, fitFigureScales } from "@/lib/arena";
import traits from "../../../../api-server/server/traits.json";
import { loadRigs, SPECIES } from "./rig/rigs/registry";
import { rigFigureExtent } from "./rig/rig-figure";
import { fallbackScale, STILL_EXTENT, STILL_REFERENCE, stillSize, stillSpecies } from "./still-fit";

const NAMES = [
  "Lion", "Grizzly bear", "Saltwater crocodile", "Gorilla", "Hippopotamus", "Great white shark",
  "Rhinoceros", "Tiger", "Polar bear", "African bush elephant", "Orca", "Komodo dragon",
];
const animal = (name: string) => ({ name, primary_weapon: "bite" as const });

describe("figure fit", () => {
  it("has a measured extent for every drawing", () => {
    for (const name of NAMES) {
      const [w, h] = FIGURE_EXTENT[figureKey(animal(name))];
      expect([name, w > 0 && w <= 240, h > 0 && h <= 140]).toEqual([name, true, true]);
      expect(figureSize(animal(name))).toBeLessThanOrEqual(FIGURE_REFERENCE);
    }
    expect(figureKey({ name: "Rhinoceros", primary_weapon: "horns" as const })).toBe("rhino");
  });

  it("keeps the visible size ratio at the cube-root mass ratio", () => {
    const pairs: [string, number, string, number][] = [
      ["Polar bear", 398, "African bush elephant", 6000], ["Hippopotamus", 1354, "Lion", 188],
      ["Orca", 4860, "Great white shark", 1000], ["Komodo dragon", 66, "African bush elephant", 6000],
      ["Gorilla", 168, "Saltwater crocodile", 408],
    ];
    for (const [a, ma, b, mb] of pairs) {
      const scales = cubeRootScale(ma, mb);
      const fit = fitFigureScales(scales, [figureSize(animal(a)), figureSize(animal(b))], FIGURE_REFERENCE);
      expect(Math.max(...fit)).toBeCloseTo(1, 10);
      expect(Math.min(...fit)).toBeGreaterThan(0);
      const visible = [fit[0] * figureSize(animal(a)), fit[1] * figureSize(animal(b))];
      expect(visible[0]! / visible[1]!).toBeCloseTo(scales[0] / scales[1], 8);
    }
  });
});

const MASS = Object.fromEntries((traits as { name: string; mass_kg: number }[]).map((a) => [a.name, a.mass_kg]));

describe("the old drawing standing in for a rig", () => {
  it("is painted as large as the rig it stands in for, so the box the page reserved for the rig is the right one", () => {
    for (const name of NAMES) {
      expect([name, figureSize(animal(name)) * fallbackScale(animal(name))]).toEqual([name, expect.closeTo(stillSize(animal(name)), 8)]);
    }
  });

  it("keeps the cube-root mass ratio between any two animals when both are drawn the old way", () => {
    for (let i = 0; i < NAMES.length; i++) {
      for (let j = i + 1; j < NAMES.length; j++) {
        const [a, b] = [NAMES[i]!, NAMES[j]!];
        const scales = cubeRootScale(MASS[a]!, MASS[b]!);
        const [fa, fb] = fitFigureScales(scales, [stillSize(animal(a)), stillSize(animal(b))], STILL_REFERENCE);
        const painted = (name: string, fit: number) => fit * figureSize(animal(name)) * fallbackScale(animal(name));
        expect([a, b, painted(a, fa) / painted(b, fb)]).toEqual([a, b, expect.closeTo(scales[0] / scales[1], 8)]);
      }
    }
  });

  it("is left alone for an animal that has no rig, which is not resized at all", () => {
    expect(fallbackScale(animal("Spotted hyena"))).toBe(1);
  });
});

describe("rig still fit", () => {
  it("has the painted size of every rig, as the rig itself measures it", async () => {
    await loadRigs(SPECIES);
    expect(Object.keys(STILL_EXTENT).sort()).toEqual([...SPECIES].sort());
    for (const species of SPECIES) {
      const [w, h] = rigFigureExtent(species);
      const [tw, th] = STILL_EXTENT[species];
      // To a tenth of a unit; if a rig is redrawn, copy its new `rigFigureExtent` into STILL_EXTENT.
      expect([species, tw, th]).toEqual([species, expect.closeTo(w, 1), expect.closeTo(h, 1)]);
    }
  });

  it("knows which animals have a rig, by name", () => {
    expect(stillSpecies({ name: "Lion" })).toBe("Lion");
    expect(stillSpecies({ name: "Komodo dragon" })).toBe("Komodo dragon");
    expect(stillSpecies({ name: "Spotted hyena" })).toBeNull();
    expect(stillSpecies({ name: "constructor" })).toBeNull();
    expect(stillSpecies({ name: "toString" })).toBeNull();
  });

  it("keeps the visible size ratio at the cube-root mass ratio for every pair, without outgrowing a surface's cap", () => {
    for (const [i, a] of SPECIES.entries()) for (const b of SPECIES.slice(i + 1)) {
      const scales = cubeRootScale(MASS[a]!, MASS[b]!);
      const sizes: [number, number] = [stillSize({ name: a, primary_weapon: "bite" }), stillSize({ name: b, primary_weapon: "bite" })];
      const fit = fitFigureScales(scales, sizes, STILL_REFERENCE);
      expect([a, b, Math.max(...fit)]).toEqual([a, b, expect.closeTo(1, 10)]);
      expect(Math.min(...fit)).toBeGreaterThan(0);
      expect([a, b, (fit[0] * sizes[0]) / (fit[1] * sizes[1])]).toEqual([a, b, expect.closeTo(scales[0] / scales[1], 8)]);
      // The larger painted figure is the larger animal: bigger animals look bigger.
      expect(Math.sign(fit[0] * sizes[0] - fit[1] * sizes[1])).toBe(Math.sign(MASS[a]! - MASS[b]!));
    }
  });

  it("never needs a reference below any drawing", () => {
    for (const species of SPECIES) expect(stillSize({ name: species, primary_weapon: "bite" })).toBeLessThanOrEqual(STILL_REFERENCE);
  });

  it("sizes an animal without a rig by its old drawing, so a new one is never left out of the fit", () => {
    const old = figureSize({ name: "Spotted hyena", primary_weapon: "bite" });
    expect(stillSize({ name: "Spotted hyena", primary_weapon: "bite" })).toBe(old);
    expect(STILL_REFERENCE).toBeGreaterThanOrEqual(FIGURE_REFERENCE);
  });
});
