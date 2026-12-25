import { describe, expect, it } from "vitest";
import { burstPoints, dashLines, dustPuffs, rng, shakeAt } from "./effects";

describe("seeded randomness", () => {
  it("repeats for a seed and differs between seeds", () => {
    const run = (seed: number) => Array.from({ length: 5 }, rng(seed));
    expect(run(5)).toEqual(run(5));
    expect(run(5)).not.toEqual(run(6));
    for (const v of run(5)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

describe("shake", () => {
  it("stays within 4 px, decays and stops by 140 ms", () => {
    for (let seed = 1; seed < 80; seed++) {
      let peak = 0;
      for (let age = 0; age < 90; age += 4) {
        const s = shakeAt(seed, age, 1);
        peak = Math.max(peak, Math.hypot(s.x, s.y));
        expect(Math.hypot(s.x, s.y)).toBeLessThanOrEqual(4);
      }
      expect(peak).toBeGreaterThanOrEqual(1.5);
      expect(shakeAt(seed, 140, 1)).toEqual({ x: 0, y: 0 });
      expect(shakeAt(seed, -1, 1)).toEqual({ x: 0, y: 0 });
    }
  });

  it("points along the blow", () => {
    expect(Math.sign(shakeAt(3, 0, 1).x)).toBe(1);
    expect(Math.sign(shakeAt(3, 0, -1).x)).toBe(-1);
  });

  it("with nobody to blame (0) never jolts sideways, and still jolts up and down", () => {
    let up = 0;
    for (let seed = 1; seed < 40; seed++) {
      for (let age = 0; age < 140; age += 4) {
        const s = shakeAt(seed, age, 0);
        expect(Object.is(s.x, 0)).toBe(true);
        up = Math.max(up, Math.abs(s.y));
      }
    }
    expect(up).toBeGreaterThan(0.3);
  });
});

describe("speed dashes", () => {
  it("draws 4 to 8 trailing lines, the same every time", () => {
    for (let seed = 1; seed < 80; seed++) {
      const d = dashLines(seed, { x: 100, top: 40, bottom: 90, dir: 1 }, 0.5);
      expect(d.length).toBeGreaterThanOrEqual(4);
      expect(d.length).toBeLessThanOrEqual(8);
      expect(d).toEqual(dashLines(seed, { x: 100, top: 40, bottom: 90, dir: 1 }, 0.5));
      for (const l of d) expect(l.x1).toBeLessThanOrEqual(100);
    }
  });

  it("trails on the other side for a fighter moving left", () => {
    for (const l of dashLines(2, { x: 100, top: 40, bottom: 90, dir: -1 }, 0.5)) expect(l.x1).toBeGreaterThanOrEqual(100);
  });
});

describe("burst", () => {
  it("is a chunky angular star centred on the contact anchor", () => {
    const pts = burstPoints(4, 50, 60, 20);
    expect(pts.length).toBeGreaterThanOrEqual(14);
    expect(pts.length).toBeLessThanOrEqual(24);
    for (const [x, y] of pts) expect(Math.hypot(x - 50, y - 60)).toBeLessThanOrEqual(20 * 1.35);
    expect(pts).toEqual(burstPoints(4, 50, 60, 20));
  });
});

describe("dust", () => {
  it("rises from the planted feet, fades out and is deterministic", () => {
    const feet: [number, number][] = [[40, 200], [90, 200]];
    const early = dustPuffs(8, feet, 40, 1);
    expect(early.length).toBeGreaterThan(0);
    expect(early).toEqual(dustPuffs(8, feet, 40, 1));
    for (const p of early) expect(p.y).toBeLessThanOrEqual(204);
    const late = dustPuffs(8, feet, 380, 1);
    expect(Math.max(...late.map((p) => p.opacity))).toBeLessThan(Math.max(...early.map((p) => p.opacity)));
    expect(dustPuffs(8, feet, 600, 1)).toEqual([]);
    expect(dustPuffs(8, feet, -1, 1)).toEqual([]);
  });
});
