import { describe, expect, it } from "vitest";
import { cubeRootScale, fitFigureScales } from "@/lib/arena";
import traits from "../../../../api-server/server/traits.json";
import { loadRigs, SPECIES } from "./rig/rigs/registry";
import { rigFigureExtent } from "./rig/rig-figure";
import { PLACEHOLDER_EXTENT, STILL_EXTENT, STILL_REFERENCE, stillSize, stillSpecies } from "./still-fit";

const MASS = Object.fromEntries((traits as { name: string; mass_kg: number }[]).map((a) => [a.name, a.mass_kg]));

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
    expect(stillSpecies({ name: "Fictional okapi" })).toBeNull();
    expect(stillSpecies({ name: "constructor" })).toBeNull();
    expect(stillSpecies({ name: "toString" })).toBeNull();
  });

  it("keeps the visible size ratio at the cube-root mass ratio for every pair, without outgrowing a surface's cap", () => {
    for (const [i, a] of SPECIES.entries()) for (const b of SPECIES.slice(i + 1)) {
      const scales = cubeRootScale(MASS[a]!, MASS[b]!);
      const sizes: [number, number] = [stillSize({ name: a }), stillSize({ name: b })];
      const fit = fitFigureScales(scales, sizes, STILL_REFERENCE);
      expect([a, b, Math.max(...fit)]).toEqual([a, b, expect.closeTo(1, 10)]);
      expect(Math.min(...fit)).toBeGreaterThan(0);
      expect([a, b, (fit[0] * sizes[0]) / (fit[1] * sizes[1])]).toEqual([a, b, expect.closeTo(scales[0] / scales[1], 8)]);
      // The larger painted figure is the larger animal: bigger animals look bigger.
      expect(Math.sign(fit[0] * sizes[0] - fit[1] * sizes[1])).toBe(Math.sign(MASS[a]! - MASS[b]!));
    }
  });

  it("never needs a reference below any drawing, the placeholder's included", () => {
    for (const species of SPECIES) expect(stillSize({ name: species })).toBeLessThanOrEqual(STILL_REFERENCE);
    expect(stillSize({ name: "Fictional okapi" })).toBeLessThanOrEqual(STILL_REFERENCE);
  });
});

describe("an animal that has no rig yet", () => {
  const rigless = (name: string) => ({ name, primary_weapon: "bite" as const });
  const sizes = SPECIES.map((name) => stillSize({ name }));

  it("is sized as a typical rig is, so its placeholder is neither lost beside the others nor outgrows them", () => {
    const size = stillSize(rigless("Fictional okapi"));
    expect(size).toBeCloseTo(Math.sqrt(PLACEHOLDER_EXTENT[0] * PLACEHOLDER_EXTENT[1]), 8);
    expect(size).toBeGreaterThan(Math.min(...sizes));
    expect(size).toBeLessThan(Math.max(...sizes));
    expect(stillSize(rigless("Fictional okapi"))).toBe(stillSize(rigless("Fictional lemur")));
  });

  it("keeps the cube-root mass ratio against every rig, whichever side it is on, and against another", () => {
    const batch: [string, number][] = [["Fictional okapi", 60], ["Fictional quokka", 100], ["Fictional tapir", 40], ["Fictional lemur", 900]];
    for (const [name, mass] of batch) for (const other of [...SPECIES, ...batch.map(([n]) => n)]) {
      const otherMass = MASS[other] ?? batch.find(([n]) => n === other)![1];
      const scales = cubeRootScale(mass, otherMass);
      const s: [number, number] = [stillSize(rigless(name)), stillSize(rigless(other))];
      const fit = fitFigureScales(scales, s, STILL_REFERENCE);
      expect([name, other, Math.max(...fit)]).toEqual([name, other, expect.closeTo(1, 10)]);
      expect([name, other, (fit[0] * s[0]) / (fit[1] * s[1])]).toEqual([name, other, expect.closeTo(scales[0] / scales[1], 8)]);
    }
  });

  it("is not a rig, and is told apart from one by the registry's own list", () => {
    expect(Object.keys(STILL_EXTENT).sort()).toEqual([...SPECIES].sort());
    for (const name of ["Fictional okapi", "Fictional quokka", "Fictional tapir", "Fictional lemur"]) expect(stillSpecies({ name })).toBeNull();
  });
});
