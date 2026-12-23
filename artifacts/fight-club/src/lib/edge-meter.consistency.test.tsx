import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EdgeMeter } from "@/components/arena/edge-meter";
// The real engine and the real roster: this test only observes them, it never changes them.
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";
import { edgeAt, edgeLean } from "./edge-meter";
import type { MatchupResult } from "@workspace/api-client-react";
import { ENVIRONMENTS, MODES, outcomeTitle } from "./arena";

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

  it("the final meter and the graded verdict name the same animal, and the grade never moves the meter's own lean", () => {
    expect.hasAssertions();
    let graded = 0;
    for (const a of roster) for (const b of roster) for (const environment of ENVIRONMENTS) for (const mode of MODES) {
      const result = scoreMatchup(a, b, { environment, mode, encounter: "face_off" }) as unknown as MatchupResult;
      if (result.outcome.kind !== "favored" || result.advantage_score === null) continue;
      const where = `${a.name} vs ${b.name}, ${environment}, ${mode}`;
      const final = edgeAt(result.factors, 5, 4);
      // The meter ends on the engine's score; its lean (still +-0.5, no tier markers) is the verdict's animal.
      expect(final.sum, where).toBe(result.advantage_score);
      expect(edgeLean(final.sum), where).toBe(result.outcome.animal === a.name ? "red" : "blue");
      // The grade is a function of that same final score's size: it can neither flip the animal nor disagree with the meter.
      const title = outcomeTitle(result);
      expect(title.startsWith(`${result.outcome.animal} `), where).toBe(true);
      const size = Math.abs(final.sum);
      expect(title.endsWith(size >= 2.4 ? "clearly favored" : size >= 1.2 ? "favored" : "narrowly favored"), where).toBe(true);
      graded += 1;
    }
    expect(graded).toBeGreaterThan(0);
  });

  it("shows no tier marker on the meter: only the engine's own +-0.5 lean is drawn", () => {
    const result = scoreMatchup(roster.find((x) => x.name === "Hippopotamus")!, roster.find((x) => x.name === "Gorilla")!,
      { environment: "land", mode: "forced_fight", encounter: "face_off" });
    const { container } = render(<EdgeMeter result={result as never} red="Hippopotamus" blue="Gorilla" env="land" beatCount={3} beatIndex={2} reducedMotion={false} />);
    expect(container.textContent ?? "").not.toMatch(/narrowly|clearly|1\.2|2\.4/i);
  });

  it("renders the fill toward the verdict's animal for real pairs (red label is on the left)", () => {
    const byName = (n: string) => roster.find((a) => a.name === n)!;
    const cases: [string, string, "left" | "right" | "center"][] = [
      ["Hippopotamus", "Lion", "left"], ["Lion", "Hippopotamus", "right"], ["Lion", "Grizzly bear", "center"],
    ];
    for (const [an, bn, side] of cases) {
      const result = scoreMatchup(byName(an), byName(bn), { environment: "land", mode: "forced_fight", encounter: "face_off" });
      const { unmount } = render(<EdgeMeter result={result as never} red={an} blue={bn} env="land" beatCount={3} beatIndex={2} reducedMotion={false} />);
      const left = parseFloat(screen.getByTestId("edge-marker").style.left);
      if (side === "left") expect(left, `${an} vs ${bn}`).toBeLessThan(50);
      else if (side === "right") expect(left, `${an} vs ${bn}`).toBeGreaterThan(50);
      else expect(Math.abs(left - 50), `${an} vs ${bn}`).toBeLessThan(5);
      unmount();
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
