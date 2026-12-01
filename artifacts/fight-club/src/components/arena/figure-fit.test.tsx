import { describe, expect, it } from "vitest";
import { FIGURE_EXTENT, FIGURE_REFERENCE, figureKey, figureSize } from "./animal-figure";
import { cubeRootScale, fitFigureScales } from "@/lib/arena";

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
