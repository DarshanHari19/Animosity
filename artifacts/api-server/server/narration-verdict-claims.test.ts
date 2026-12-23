import assert from "node:assert/strict";
import { test } from "node:test";
import { animals } from "./animals";
import { scoreMatchup } from "./engine";
import { FightError } from "./errors";
import { climaxChecks } from "./narration-climax";
import { narrationEvidence } from "./narration-evidence";
import { deterministicFinish } from "./narration-finish";
import { narrationTextChecks } from "./narration-text-checks";
import { narrateMatchup } from "./narrator";
import type { Animal, Beat, Environment, MatchupResult } from "./schemas";
import { fixtureClimax } from "./test-helpers";

// Review fixes for graded verdicts (Phase 8 of docs/ARENA_SHOW_PLAN.md). Everything here uses a mocked provider
// transport: no paid call, no network. The server owns the verdict and its grade; model-authored text (every
// non-finish beat and the climax, checked apart from the server's own suffix) may not contradict either.
const find = (name: string) => animals.find(a => a.name === name)!;
const hippo = find("Hippopotamus"), lion = find("Lion"), shark = find("Great white shark");
const arena = { mode: "forced_fight", encounter: "face_off" } as const;

type Attempt = { climax: string; beat?: string };
const goodBeat = (a: Animal) => `${a.name} approaches.`;

/** Runs the real narrator with a mocked transport that answers each attempt from `attempts` (the last one repeats). */
async function narrate(
  result: MatchupResult, a: Animal, b: Animal, environment: Environment, attempts: Attempt[],
): Promise<{ beats: Beat[] | null; error: unknown; calls: number; retryMessages: string[] }> {
  let calls = 0;
  const retryMessages: string[] = [];
  try {
    const beats = await narrateMatchup(result, a, b, {
      apiKey: "test-only", reserveProviderCall: () => {}, environment, mode: "forced_fight",
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        if (calls > 0) retryMessages.push(body.messages.at(-1).content);
        const attempt = attempts[Math.min(calls, attempts.length - 1)]!;
        calls++;
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          climax: attempt.climax,
          beats: Array.from({ length: 4 }, () => ({ text: attempt.beat ?? goodBeat(a), action: "approach", animal: a.name, fact_ids: ["E1"] })),
        }) } }] });
      },
    });
    return { beats, error: null, calls, retryMessages };
  } catch (error) {
    return { beats: null, error, calls, retryMessages };
  }
}
const rejected = (r: { error: unknown }) => r.error instanceof FightError && r.error.code === "INVALID_NARRATION";

const clearHippo = () => scoreMatchup(hippo, lion, { ...arena, environment: "shallow_water" }); // about +3.08: clearly favored
const standardHippo = () => scoreMatchup(hippo, lion, { ...arena, environment: "land" }); // about +2.28: plain favored
const terrain = () => scoreMatchup(shark, lion, { ...arena, environment: "land" }); // Lion favored, no score
const even = () => scoreMatchup(lion, lion, { ...arena, environment: "land" });

// ---- 1. The climax is held to the same qualifier-aware winner check as a beat ----

test("a climax that names the other animal as the winner is rejected, qualifiers included, after one corrective retry", async () => {
  const result = clearHippo();
  assert.deepEqual(result.outcome, { kind: "favored", animal: "Hippopotamus" });
  for (const climax of [
    "The Lion is narrowly favored.", "The Lion is clearly favored.", "The Lion is clearly the winner.",
    "The Lion is narrowly the victor.", "The Lion narrowly wins.", "The Lion clearly wins.", "The Lion wins.",
    "The Lion narrowly defeats the Hippopotamus.", "The Lion narrowly beats the other animal.",
  ]) {
    const r = await narrate(result, hippo, lion, "shallow_water", [{ climax }]);
    assert.ok(rejected(r), `${climax}: ${String(r.error)}`);
    assert.equal(r.calls, 2, climax);
    assert.match(r.retryMessages[0]!, /other animal winning/, climax);
  }
});

test("a rejected climax gets one corrective retry, and a valid second climax is then accepted and appended to the server verdict", async () => {
  const result = clearHippo();
  const evidence = narrationEvidence(result, hippo, lion, "shallow_water");
  const verdict = deterministicFinish(result, hippo, lion, evidence, "shallow_water");
  const r = await narrate(result, hippo, lion, "shallow_water", [{ climax: "The Lion is clearly favored." }, { climax: fixtureClimax(hippo.name) }]);
  assert.equal(r.calls, 2);
  assert.equal(r.error, null);
  assert.equal(r.beats!.at(-1)!.text, `${fixtureClimax(hippo.name)} ${verdict.text}`);
});

test("an even climax cannot name a winner or a grade; neutral climaxes still pass", async () => {
  const result = even();
  assert.equal(result.outcome.kind, "even");
  for (const climax of [
    "The Lion is narrowly favored.", "The Lion is clearly favored.", "The Lion narrowly wins.", "The Lion is clearly the winner.",
  ]) {
    const r = await narrate(result, lion, lion, "land", [{ climax }]);
    assert.ok(rejected(r), climax);
    assert.equal(r.calls, 2, climax);
  }
  const ok = await narrate(result, lion, lion, "land", [{ climax: "Both animals break off, with neither giving ground." }]);
  assert.equal(ok.error, null);
  assert.equal(ok.calls, 1);
});

test("negated and correct-winner climaxes are not newly rejected", async () => {
  const result = clearHippo();
  for (const climax of [
    fixtureClimax(hippo.name),
    "The Hippopotamus drives the Lion off, and the Lion is not clearly the winner.",
    "The Hippopotamus wins as the Lion retreats hurt.",
    "The Hippopotamus is clearly favored as it drives the Lion off.", // the server's own grade
  ]) {
    const r = await narrate(result, hippo, lion, "shallow_water", [{ climax }]);
    assert.equal(r.error, null, `${climax}: ${String(r.error)}`);
    assert.equal(r.calls, 1, climax);
  }
});

test("climax and beat checks share one winner detector: the same clause gets the same verdict in both", () => {
  const result = clearHippo();
  const beatFlags = (text: string) => narrationTextChecks([{ text, action: "approach", animal: "Hippopotamus", facts_used: [] }], result, hippo, lion)
    .some(f => f.issues?.some(i => i.message === "A beat names the other animal as winning."));
  const climaxFlags = (text: string) => climaxChecks(text, result, hippo, lion, "forced_fight", "shallow_water")
    .some(f => f.issues?.some(i => i.message === "A favored climax must not show the other animal winning."));
  for (const text of [
    "The Lion is narrowly favored", "The Lion is clearly favored", "The Lion is clearly the winner", "The Lion is narrowly the victor",
    "The Lion narrowly wins", "The Lion clearly wins", "The Lion wins", "The Lion prevailed",
    "The Lion narrowly defeats the Hippopotamus", "The Lion narrowly beats the other animal",
    "The Lion is narrowly defeated", "The Lion was narrowly beaten", "The Lion narrowly beats the snapping jaws",
    "The Lion is not clearly favored", "The Hippopotamus is clearly favored", "The Lion approaches",
  ]) assert.equal(beatFlags(text), climaxFlags(text), text);
});

// ---- 2. The model may not contradict the server's grade, or grade a terrain-gated or even result ----

test("model text may state only the server's own grade: a different grade is rejected in the climax and in a beat", async () => {
  const result = clearHippo();
  for (const text of [
    "The Hippopotamus is narrowly favored as it pins the Lion.",
    "The Hippopotamus narrowly wins as it pins the Lion.", // a grade by another route
    "The Hippopotamus is favored narrowly as it pins the Lion.",
  ]) {
    const inClimax = await narrate(result, hippo, lion, "shallow_water", [{ climax: text }]);
    assert.ok(rejected(inClimax), `climax: ${text}`);
    assert.equal(inClimax.calls, 2, text);
    const inBeat = await narrate(result, hippo, lion, "shallow_water", [{ climax: fixtureClimax(hippo.name), beat: text }]);
    assert.ok(rejected(inBeat), `beat: ${text}`);
  }
  // The same grade the server will print is accepted, in both places.
  const same = "The Hippopotamus is clearly favored as it pins the Lion.";
  assert.equal((await narrate(result, hippo, lion, "shallow_water", [{ climax: same }])).error, null);
  const wrongForNarrow = await narrate(scoreMatchup(find("Orca"), find("African bush elephant"), { ...arena, environment: "deep_water" }),
    find("Orca"), find("African bush elephant"), "deep_water", [{ climax: "The Orca is clearly favored as it drives the African bush elephant off." }]);
  assert.ok(rejected(wrongForNarrow), "a clear claim on a narrow result");
});

test("the middle grade is exact too: a graded claim on a plain 'favored' result is rejected, a plain 'favored' is not", async () => {
  const result = standardHippo();
  const claim = (word: string) => `The Hippopotamus is ${word} as it drives the Lion off.`;
  assert.ok(rejected(await narrate(result, hippo, lion, "land", [{ climax: claim("clearly favored") }])));
  assert.ok(rejected(await narrate(result, hippo, lion, "land", [{ climax: claim("narrowly favored") }])));
  assert.equal((await narrate(result, hippo, lion, "land", [{ climax: claim("favored") }])).error, null);
});

test("a terrain-gated favorite is never graded by the model, in the climax or in a beat", async () => {
  const result = terrain();
  assert.equal(result.deciding_factor, "environmental_advantage");
  const climax = "The Lion drives the Great white shark off as it lies stranded.";
  for (const text of [
    "The Lion is clearly favored as the Great white shark lies stranded.",
    "The Lion is narrowly favored as the Great white shark lies stranded.",
  ]) {
    const inClimax = await narrate(result, shark, lion, "land", [{ climax: text }]);
    assert.ok(rejected(inClimax), `climax: ${text}`);
    assert.equal(inClimax.calls, 2, text);
    const inBeat = await narrate(result, shark, lion, "land", [{ climax, beat: text }]);
    assert.ok(rejected(inBeat), `beat: ${text}`);
  }
  // The plain climax is still fine: only the grade is reserved for the server (and there is none here).
  const plain = await narrate(result, shark, lion, "land", [{ climax }]);
  assert.equal(plain.error, null, String(plain.error));
});

test("unit: grade mismatches are reported by the text checks, not only by the full narrator", () => {
  const beat = (text: string): Beat => ({ text, action: "approach", animal: "Hippopotamus", facts_used: [] });
  const gradeMessage = /verdict grade/i;
  const flagged = (result: MatchupResult, text: string) => narrationTextChecks([beat(text)], result, hippo, lion)
    .some(f => f.issues?.some(i => gradeMessage.test(i.message)));
  assert.equal(flagged(clearHippo(), "The Hippopotamus is narrowly favored as it pins the Lion."), true);
  assert.equal(flagged(clearHippo(), "The Hippopotamus is clearly favored as it pins the Lion."), false);
  assert.equal(flagged(standardHippo(), "The Hippopotamus is clearly favored as it pins the Lion."), true);
  assert.equal(flagged(standardHippo(), "The Hippopotamus is favored as it pins the Lion."), false);
  assert.equal(flagged(clearHippo(), "The Lion is not narrowly favored."), false, "negated clauses state nothing");
  const climaxFlag = (result: MatchupResult, text: string) => climaxChecks(text, result, hippo, lion, "forced_fight", "land")
    .some(f => f.issues?.some(i => gradeMessage.test(i.message)));
  assert.equal(climaxFlag(clearHippo(), "The Hippopotamus is narrowly favored as it pins the Lion."), true);
  assert.equal(climaxFlag(clearHippo(), "The Hippopotamus is clearly favored as it pins the Lion."), false);
  assert.equal(climaxFlag(terrain(), "The Lion is clearly favored as the Great white shark lies stranded."), true);
});

// ---- 3. Ambiguous verbs and passive wording are not newly rejected ----

test("evasive movement and passive defeat wording pass; explicit opponent victories still fail", async () => {
  const result = clearHippo(); // the Hippopotamus is favored, so the Lion may not be shown winning
  const beatFlags = (text: string) => narrationTextChecks([{ text, action: "approach", animal: "Lion", facts_used: [] }], result, hippo, lion)
    .some(f => f.issues?.some(i => i.message === "A beat names the other animal as winning."));
  const climaxFlags = (text: string) => climaxChecks(text, result, hippo, lion, "forced_fight", "shallow_water")
    .some(f => f.issues?.some(i => i.message === "A favored climax must not show the other animal winning."));
  for (const text of [
    "The Lion narrowly beats the snapping jaws, twisting aside.",
    "The Lion narrowly beats the charge aside.",
    "The Lion narrowly defeats the lunge by sidestepping.",
    "The Lion is narrowly defeated by the rising water.",
    "The Lion was narrowly beaten to the bank.",
    "The Lion is clearly defeated by the current.",
  ]) {
    assert.equal(beatFlags(text), false, `beat: ${text}`);
    assert.equal(climaxFlags(text), false, `climax: ${text}`);
  }
  for (const text of [
    "The Lion narrowly beats the Hippopotamus.", "The Lion clearly defeats the other animal.",
    "The Lion narrowly defeated its opponent.", "The Lion narrowly wins.", "The Lion is narrowly the winner.",
  ]) {
    assert.equal(beatFlags(text), true, `beat: ${text}`);
    assert.equal(climaxFlags(text), true, `climax: ${text}`);
  }
  // End to end, the evasive sentence in a non-finish beat is not a rejection on its own.
  const ok = await narrate(result, hippo, lion, "shallow_water", [{ climax: fixtureClimax(hippo.name), beat: "The Hippopotamus narrowly beats the snapping jaws, twisting aside." }]);
  assert.equal(ok.error, null, String(ok.error));
});

// ---- 4. Winning odds, probabilities and grade-to-mass equivalences ----

test("winning odds, probabilities and grade-to-mass equivalence claims are rejected; engine-cited mass comparisons pass", async () => {
  const result = clearHippo();
  const sizeFact = "Size: Hippopotamus 1354 kg vs Lion 188 kg, about 7.2 to 1";
  const beatFlags = (text: string) => narrationTextChecks([{ text, action: "approach", animal: "Hippopotamus", facts_used: [sizeFact] }], result, hippo, lion)
    .some(f => f.issues?.some(i => /odds|probabilit|equivalent to a mass/i.test(i.message)));
  const climaxFlags = (text: string) => climaxChecks(text, result, hippo, lion, "forced_fight", "shallow_water")
    .some(f => f.issues?.some(i => /odds|probabilit|equivalent to a mass/i.test(i.message)));
  const bad = [
    "The Hippopotamus has 7.2 to 1 odds of winning as the Lion dodges.",
    "The Hippopotamus has long odds of winning as the Lion dodges.",
    "The odds favor the Hippopotamus as the Lion dodges.",
    "The Hippopotamus is the probable winner as the Lion dodges.",
    "The Lion dodges with little chance of beating the Hippopotamus.",
    "The Hippopotamus is clearly favored, equivalent to triple the mass.",
    "The Hippopotamus is clearly favored, which means it is double the weight.",
    "The Hippopotamus is narrowly favored, the same as a slight mass edge.",
    "The Hippopotamus is clearly favored, tantamount to three doublings of mass.",
  ];
  for (const text of bad) {
    assert.equal(beatFlags(text), true, `beat: ${text}`);
    assert.equal(climaxFlags(text.replace("7.2 to 1 ", "")), true, `climax: ${text}`);
  }
  const good = [
    "The Hippopotamus outweighs the Lion about 7.2 to 1.",
    "The Hippopotamus is clearly favored as it drives the Lion off.",
    "The Lion dodges against the odds, then slips on the mud.",
    "The Hippopotamus holds a mass of 1354 kg against the Lion at 188 kg.",
    "The two animals are equal in stance as they circle.",
  ];
  for (const text of good) {
    assert.equal(beatFlags(text), false, `beat: ${text}`);
    assert.equal(climaxFlags(text), false, `climax: ${text}`);
  }
  for (const climax of ["The Hippopotamus has long odds of winning as the Lion retreats.", "The Hippopotamus is clearly favored, equivalent to triple the mass, as the Lion retreats."]) {
    const r = await narrate(result, hippo, lion, "shallow_water", [{ climax }]);
    assert.ok(rejected(r), climax);
    assert.equal(r.calls, 2, climax);
  }
  const inBeat = await narrate(result, hippo, lion, "shallow_water", [{ climax: fixtureClimax(hippo.name), beat: "The Hippopotamus has long odds of winning as the Lion dodges." }]);
  assert.ok(rejected(inBeat));
});

// ---- 5. The new claim checks never reject the server's own finish ----

test("every server-written finish passes the text checks, so the new grade, odds and equivalence rules cannot reject it", () => {
  let checked = 0;
  for (const environment of ["land", "shallow_water", "deep_water"] as const) {
    for (const a of animals) for (const b of animals) {
      if (a === b) continue;
      const result = scoreMatchup(a, b, { ...arena, environment });
      if (result.outcome.kind !== "favored" && result.outcome.kind !== "even") continue;
      const evidence = narrationEvidence(result, a, b, environment);
      const finish = deterministicFinish(result, a, b, evidence, environment);
      assert.deepEqual(narrationTextChecks([finish], result, a, b), [], `${a.name} v ${b.name} ${environment}: ${finish.text}`);
      checked++;
    }
  }
  assert.ok(checked > 300, `only ${checked} finishes checked`);
});
