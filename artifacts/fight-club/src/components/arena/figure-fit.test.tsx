import { describe, expect, it } from "vitest";
import { FIGURE_EXTENT, FIGURE_REFERENCE, figureKey, figureSize } from "./animal-figure";
import { cubeRootScale, fitFigureScales } from "@/lib/arena";
import traits from "../../../../api-server/server/traits.json";
import { loadRigs, SPECIES } from "./rig/rigs/registry";
import { rigFigureExtent } from "./rig/rig-figure";
import { columnReduction, fallbackScale, FIGURE_SPAN, standInReach, STILL_EXTENT, STILL_REFERENCE, stillSize, stillSpecies } from "./still-fit";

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

describe("the old drawing standing in for a rig, in its column", () => {
  const fits = (a: string, b: string) => fitFigureScales(cubeRootScale(MASS[a]!, MASS[b]!), [stillSize(animal(a)), stillSize(animal(b))], STILL_REFERENCE);

  it("has the span of ink of every old drawing, in step with its measured width", () => {
    for (const name of NAMES) {
      const [min, max] = FIGURE_SPAN[figureKey(animal(name))];
      expect([name, max - min]).toEqual([name, expect.closeTo(FIGURE_EXTENT[figureKey(animal(name))][0], 1)]);
      expect([name, min >= 0 && max <= 240]).toEqual([name, true]);
    }
  });

  it("knows how far each reaches from the middle of its box, as a share of half the box: the old art is not centred in its frame", () => {
    for (const name of NAMES) {
      const [min, max] = FIGURE_SPAN[figureKey(animal(name))];
      expect([name, standInReach(animal(name))]).toEqual([name, expect.closeTo((fallbackScale(animal(name)) * Math.max(max - 120, 120 - min)) / 120, 8)]);
    }
    // The Komodo dragon's old drawing is small in its frame and to one side of it, so scaled up to its rig it reaches well past the box it is in.
    expect(standInReach(animal("Komodo dragon"))).toBeGreaterThan(1.3);
    expect(standInReach(animal("Gorilla"))).toBeLessThan(1);
  });

  it("leaves a pair alone when no old drawing stands in, or none is too wide", () => {
    expect(columnReduction([{ animal: animal("Komodo dragon"), fit: 1, standIn: false }, { animal: animal("Komodo dragon"), fit: 1, standIn: false }])).toBe(1);
    expect(columnReduction([{ animal: animal("Gorilla"), fit: 1, standIn: true }, { animal: animal("Hippopotamus"), fit: 0.8, standIn: true }])).toBe(1);
  });

  it("shrinks a mirror match of the Komodo dragon's stand-ins until each is as wide as its column", () => {
    const reduction = columnReduction([{ animal: animal("Komodo dragon"), fit: 1, standIn: true }, { animal: animal("Komodo dragon"), fit: 1, standIn: true }]);
    expect(reduction).toBeLessThan(1);
    expect(reduction * standInReach(animal("Komodo dragon"))).toBeCloseTo(1, 8);
  });

  it("counts only the figures that stand in, but shrinks them all, by the one amount", () => {
    const one = columnReduction([{ animal: animal("Komodo dragon"), fit: 1, standIn: true }, { animal: animal("Komodo dragon"), fit: 1, standIn: false }]);
    expect(one).toBeCloseTo(1 / standInReach(animal("Komodo dragon")), 8);
  });

  it("keeps every pair of old drawings inside their columns, with the mass ratio unchanged, for all 144 ordered pairs", () => {
    for (const a of NAMES) {
      for (const b of NAMES) {
        const [fa, fb] = fits(a, b);
        const r = columnReduction([{ animal: animal(a), fit: fa, standIn: true }, { animal: animal(b), fit: fb, standIn: true }]);
        expect([a, b, r > 0 && r <= 1]).toEqual([a, b, true]);
        expect([a, b, fa * r * standInReach(animal(a)) <= 1 + 1e-9, fb * r * standInReach(animal(b)) <= 1 + 1e-9]).toEqual([a, b, true, true]);
        // Both are scaled by the same r, so the ratio of what is drawn is what it was.
        expect((fa * r * standInReach(animal(a)) * 1) / (fb * r * standInReach(animal(b)))).toBeCloseTo((fa * standInReach(animal(a))) / (fb * standInReach(animal(b))), 8);
      }
    }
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
