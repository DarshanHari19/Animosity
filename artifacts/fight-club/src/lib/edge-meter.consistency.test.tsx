import { describe, expect, it } from "vitest";
// The real engine and the real roster: this test only observes them, it never changes them.
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";
import { edgeAt, edgeLean } from "./edge-meter";
import { ENVIRONMENTS, MODES } from "./arena";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];

describe("the edge meter never contradicts the engine (every ordered pair, floor and mode)", () => {
  const seen = { red: 0, blue: 0, even: 0, unscored: 0 };
  let runs = 0;

  it("ends on the engine's score and on the verdict's side, for several beat counts", () => {
    for (const a of roster) for (const b of roster) for (const environment of ENVIRONMENTS) for (const mode of MODES) {
      expect.hasAssertions();
      const where = `${a.name} vs ${b.name}, ${environment}, ${mode}`;
      const result = scoreMatchup(a, b, { environment, mode, encounter: "face_off" });
      const { outcome, advantage_score: score, factors } = result;
      runs += 1;

      if (score === null) {
        // Nothing scored: the app keeps the meter centered, so there is no side to compare.
        expect(["favored", "no_contest", "no_engagement", "indeterminate"], where).toContain(outcome.kind);
        expect(factors, where).toEqual([]);
        seen.unscored += 1;
        continue;
      }

      for (const beats of [1, 2, 3, 5, 8]) {
        const last = edgeAt(factors, beats, beats - 1);
        expect(last.sum, `${where}, ${beats} beats`).toBe(score);
        expect(last.revealed, where).toBe(factors.length);
        expect(Math.abs(last.position), where).toBeLessThanOrEqual(1);
        const lean = edgeLean(last.sum);
        if (outcome.kind === "favored") expect(lean, where).toBe(outcome.animal === a.name ? "red" : "blue");
        else expect(outcome.kind, where).toBe("even");
        if (outcome.kind === "even") expect(lean, where).toBe("even");
        // With room to spare (more beats than factors) the first beat is still centered.
        if (beats > factors.length) expect(edgeAt(factors, beats, 0).sum, where).toBe(0);
      }
      seen[edgeLean(score)] += 1;
    }
  });

  it("exercised red, blue, even and unscored cases", () => {
    expect(runs).toBe(roster.length ** 2 * ENVIRONMENTS.length * MODES.length);
    expect(seen.red).toBeGreaterThan(0);
    expect(seen.blue).toBeGreaterThan(0);
    expect(seen.even).toBeGreaterThan(0);
    expect(seen.unscored).toBeGreaterThan(0);
  });
});
