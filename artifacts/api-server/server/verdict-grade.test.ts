import assert from "node:assert/strict";
import { test } from "node:test";
import { animals } from "./animals";
import { scoreMatchup } from "./engine";
import { favoredPhrase, verdictGrade, FAVORED_PHRASES, type GradedResult } from "./verdict-grade";

const favored = (advantage_score: number | null, deciding_factor: string | null = "fighting_ability"): GradedResult =>
  ({ outcome: { kind: "favored", animal: "Orca" }, advantage_score, deciding_factor });

test("grades sit at 0.50, 1.20 and 2.40 of the absolute unrounded score, just below, at and just above", () => {
  const cases: [number, "narrow" | "standard" | "clear" | null][] = [
    // Below the engine's own cutoff a favored result is inconsistent data: no margin is invented.
    [0.4999999, null], [0.5, "narrow"], [0.5000001, "narrow"],
    [1.1999999, "narrow"], [1.2, "standard"], [1.2000001, "standard"],
    [2.3999999, "standard"], [2.4, "clear"], [2.4000001, "clear"], [6.0051, "clear"],
  ];
  for (const [score, grade] of cases) {
    assert.equal(verdictGrade(favored(score)), grade, `+${score}`);
    assert.equal(verdictGrade(favored(-score)), grade, `-${score}`);
  }
});

test("the phrase is narrowly favored, favored or clearly favored; ungraded favored reads as plain favored", () => {
  assert.equal(favoredPhrase(favored(0.557)), "narrowly favored");
  assert.equal(favoredPhrase(favored(-1.2082)), "favored");
  assert.equal(favoredPhrase(favored(2.4086)), "clearly favored");
  assert.equal(favoredPhrase(favored(null, "environmental_advantage")), "favored");
  assert.equal(favoredPhrase(favored(3, "environmental_advantage")), "favored");
  assert.deepEqual([...FAVORED_PHRASES], ["narrowly favored", "favored", "clearly favored"]);
});

test("only a scored favored result is graded: even, terrain-gated and every other outcome stay ungraded", () => {
  assert.equal(verdictGrade(favored(null)), null);
  assert.equal(verdictGrade(favored(Number.NaN)), null);
  assert.equal(verdictGrade(favored(Number.POSITIVE_INFINITY)), null);
  assert.equal(verdictGrade(favored(5, "environmental_advantage")), null);
  const other = (outcome: GradedResult["outcome"], advantage_score: number | null = 3): GradedResult =>
    ({ outcome, advantage_score, deciding_factor: "fighting_ability" });
  for (const outcome of [{ kind: "even" }, { kind: "indeterminate" }, { kind: "no_contest" },
    { kind: "no_engagement", animals: ["Orca"] }]) {
    assert.equal(verdictGrade(other(outcome)), null, outcome.kind);
  }
});

test("the real engine is graded the same in both corner orders, at the boundaries the proposal measured", () => {
  const find = (name: string) => animals.find(a => a.name === name)!;
  const expected: [string, string, "land" | "shallow_water" | "deep_water", "narrow" | "standard" | "clear"][] = [
    ["Orca", "African bush elephant", "deep_water", "narrow"],
    ["Hippopotamus", "Saltwater crocodile", "deep_water", "narrow"],
    ["Lion", "Komodo dragon", "land", "standard"],
    ["Hippopotamus", "Gorilla", "land", "clear"],
  ];
  for (const [a, b, environment, grade] of expected) {
    for (const [first, second] of [[find(a), find(b)], [find(b), find(a)]] as const) {
      const result = scoreMatchup(first, second, { environment, mode: "forced_fight", encounter: "face_off" });
      assert.equal(result.outcome.kind, "favored", `${first.name} vs ${second.name}`);
      assert.equal(verdictGrade(result), grade, `${first.name} vs ${second.name} ${environment}: ${result.advantage_score}`);
    }
  }
});

test("every pair, floor and mode: scored favorites follow the thresholds and nothing else is graded", () => {
  const counts = { narrow: 0, standard: 0, clear: 0, ungradedFavored: 0, other: 0 };
  const original = { narrow: 0, standard: 0, clear: 0 }; // pairs of the original twelve animals only
  const originals = new Set(animals.slice(0, 12));
  for (const a of animals) for (const b of animals) {
    for (const environment of ["land", "shallow_water", "deep_water"] as const) {
      for (const mode of ["forced_fight", "realistic"] as const) {
        const result = scoreMatchup(a, b, { environment, mode, encounter: "face_off" });
        const grade = verdictGrade(result);
        const where = `${a.name} vs ${b.name} ${environment} ${mode}`;
        if (result.outcome.kind !== "favored" || result.deciding_factor === "environmental_advantage") {
          assert.equal(grade, null, where);
          if (result.outcome.kind === "favored") counts.ungradedFavored++; else counts.other++;
          continue;
        }
        const size = Math.abs(result.advantage_score!);
        assert.ok(size >= 0.5, where);
        assert.equal(grade, size >= 2.4 ? "clear" : size >= 1.2 ? "standard" : "narrow", `${where}: ${size}`);
        counts[grade!]++;
        if (originals.has(a) && originals.has(b)) original[grade!]++;
      }
    }
  }
  // The owner-approved proposal measured the roster (both corner orders, three floors, both modes):
  // 88 narrow, 166 favored, 164 clear scored favorites out of 418. A roster change must revisit this on purpose.
  // The original twelve animals still give exactly those numbers, so the approved measurement is unchanged.
  assert.deepEqual([original.narrow, original.standard, original.clear], [88, 166, 164]);
  // Roster batch 1 (hyena, jaguar, wolf, bison; 16 animals): 168 narrow, 310 favored, 404 clear out of 882.
  assert.deepEqual([counts.narrow, counts.standard, counts.clear], [168, 310, 404]);
});
