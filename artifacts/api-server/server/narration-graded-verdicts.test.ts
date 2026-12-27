import assert from "node:assert/strict";
import { test } from "node:test";
import { animals } from "./animals";
import { scoreMatchup } from "./engine";
import { FightError } from "./errors";
import { narrateMatchup } from "./narrator";
import { narrationEvidence } from "./narration-evidence";
import { deterministicFinish } from "./narration-finish";
import { narrationGroundingChecks } from "./narration-grounding";
import { narrationTextChecks } from "./narration-text-checks";
import { reservedVerdictChecks } from "./narration-reserved-vocabulary";
import { fightResponseSchemaFor, type Animal, type Beat, type Environment } from "./schemas";
import { fixtureClimax, startFightServer } from "./test-helpers";

// Graded verdicts (Phase 8 of docs/ARENA_SHOW_PLAN.md): the finish template gains "narrowly" and "clearly".
// These tests pin that the narration checks still hold with the new wording, without loosening any of them.
const find = (name: string) => animals.find(a => a.name === name)!;
const hippo = find("Hippopotamus"), lion = find("Lion"), gorilla = find("Gorilla"), shark = find("Great white shark");
const orca = find("Orca"), elephant = find("African bush elephant"), komodo = find("Komodo dragon");
const arena = { mode: "forced_fight", encounter: "face_off" } as const;

function beat(text: string, animal: string | null, facts_used: string[] = []): Beat {
  return { text, action: animal === null ? "finish" : "approach", animal, facts_used };
}

test("a favored beat cannot name the other animal as winning (the check that existed before graded verdicts, unchanged), and the graded wording is reserved", () => {
  const result = scoreMatchup(hippo, lion, { ...arena, environment: "land" });
  assert.deepEqual(result.outcome, { kind: "favored", animal: "Hippopotamus" });
  const flagged = (text: string) => narrationTextChecks([beat(text, "Lion")], result, hippo, lion)
    .some(({ issues }) => issues?.some(({ message }) => message === "A beat names the other animal as winning."));
  for (const text of ["The Lion wins.", "The Lion is favored.", "The Lion is the winner.", "The Lion clearly wins."]) assert.ok(flagged(text), text);
  for (const text of ["The Lion is narrowly outweighed.", "The Lion approaches clearly."]) assert.ok(!flagged(text), text);
  // "narrowly" and "clearly" favored and winner wording is not parsed for who it favors any more: model text may not
  // state a verdict at all (reserved vocabulary), whichever animal it names and however it is negated.
  const reserved = (text: string) => reservedVerdictChecks([beat(text, "Lion")], "The Hippopotamus drives the Lion off.", "favored", ["Hippopotamus", "Lion"]).length > 0;
  for (const text of [
    "The Lion is narrowly favored.", "The Lion is clearly favored.", "The Lion is clearly the winner.", "The Lion is narrowly the victor.",
    "The Hippopotamus is narrowly favored.", "The Hippopotamus is clearly favored.", "The Lion is not clearly favored.",
  ]) assert.ok(reserved(text), text);
  for (const text of ["The Lion is narrowly outweighed.", "The Lion approaches clearly."]) assert.ok(!reserved(text), text);
});

test("an even beat cannot claim a winner or a grade", () => {
  const result = scoreMatchup(lion, lion, { ...arena, environment: "land" });
  assert.equal(result.outcome.kind, "even");
  for (const text of [
    "The Lion is narrowly favored.", "The Lion is clearly favored.", "The Lion is favored.", "The Lion narrowly wins.",
    "The Lion is clearly the winner.",
  ]) {
    const failures = narrationTextChecks([beat(text, "Lion")], result, lion, lion);
    assert.ok(failures.some(({ issues }) => issues?.some(({ message }) => message === "An even matchup may not name a winner.")), text);
  }
});

test("a scored finish must cite a scored factor; a graded word never replaces the citation", () => {
  const pairs: [Animal, Animal, Environment][] = [[orca, elephant, "deep_water"], [lion, komodo, "land"], [hippo, gorilla, "land"]];
  for (const [first, second, place] of pairs) for (const [a, b] of [[first, second], [second, first]] as const) {
    const result = scoreMatchup(a, b, { ...arena, environment: place });
    const evidence = narrationEvidence(result, a, b, place);
    const finish = deterministicFinish(result, a, b, evidence, place);
    assert.deepEqual(narrationGroundingChecks([finish], result, evidence, a, b, place), [], finish.text);
    // The same graded sentence with only description cited is still rejected.
    const context = evidence.find(item => item.kind === "context");
    const uncited = { ...finish, facts_used: context ? [context.text] : [] };
    const failures = narrationGroundingChecks([uncited], result, evidence, a, b, place);
    assert.ok(failures.some(({ issues }) => issues?.some(({ message }) => /cite a scored engine factor/.test(message))), finish.text);
  }
});

test("a terrain-only finish stays plain and cannot be graded; an even finish cannot credit an advantage", () => {
  const gated = scoreMatchup(shark, lion, { ...arena, environment: "land" });
  assert.equal(gated.deciding_factor, "environmental_advantage");
  const evidence = narrationEvidence(gated, shark, lion, "land");
  const finish = deterministicFinish(gated, shark, lion, evidence, "land");
  assert.equal(finish.text, "The Lion is favored: the Great white shark can't function on land.");
  assert.deepEqual(narrationGroundingChecks([finish], gated, evidence, shark, lion, "land"), []);
  for (const grade of ["narrowly", "clearly"]) {
    const forged: Beat = { ...finish, text: finish.text.replace("is favored", `is ${grade} favored`) };
    const failures = narrationGroundingChecks([forged], gated, evidence, shark, lion, "land");
    assert.ok(failures.some(({ issues }) => issues?.some(({ message }) => /environment decided the fight/.test(message))), forged.text);
  }
  const even = scoreMatchup(lion, lion, { ...arena, environment: "land" });
  const evenEvidence = narrationEvidence(even, lion, lion, "land");
  const evenFinish = deterministicFinish(even, lion, lion, evenEvidence, "land");
  assert.deepEqual(narrationGroundingChecks([evenFinish], even, evenEvidence, lion, lion, "land"), []);
  for (const grade of ["narrowly favored", "clearly favored"]) {
    const failures = narrationGroundingChecks([{ ...evenFinish, text: `The Lion is ${grade}.` }], even, evenEvidence, lion, lion, "land");
    assert.ok(failures.some(({ issues }) => issues?.some(({ message }) => message === "An even finish may not credit any advantage.")), grade);
  }
});

test("the narrator appends the graded verdict to the model's climax and rejects a wrong-animal grade in a beat", async () => {
  const a = hippo, b = lion;
  // Shallow water adds the Lion's handicap: about +3.08, past 2.40.
  const result = scoreMatchup(a, b, { ...arena, environment: "shallow_water" });
  const evidence = narrationEvidence(result, a, b, "shallow_water");
  const verdict = deterministicFinish(result, a, b, evidence, "shallow_water");
  assert.match(verdict.text, /^The Hippopotamus is clearly favored: /);
  const run = async (text: string) => {
    let calls = 0;
    const beats = await narrateMatchup(result, a, b, {
      apiKey: "test-only", reserveProviderCall: () => {}, environment: "shallow_water", mode: "forced_fight",
      fetch: async () => {
        calls++;
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          climax: fixtureClimax(a.name),
          beats: Array.from({ length: 4 }, () => ({ text, action: "approach", animal: a.name, fact_ids: ["E1"] })),
        }) } }] });
      },
    }).catch((error: unknown) => error);
    return { beats, calls };
  };
  const good = await run("The Hippopotamus approaches.");
  assert.ok(Array.isArray(good.beats));
  assert.equal(good.calls, 1);
  assert.deepEqual((good.beats as Beat[]).at(-1), { ...verdict, text: `${fixtureClimax(a.name)} ${verdict.text}` });
  for (const bad of ["The Lion is narrowly favored.", "The Lion is clearly favored."]) {
    const rejected = await run(bad);
    assert.ok(rejected.beats instanceof FightError && rejected.beats.code === "INVALID_NARRATION", bad);
    assert.equal(rejected.calls, 2, "one corrective retry, then no partial fallback");
  }
});

test("the route returns the unrounded score and no beats when narration fails, so the page can grade the verdict itself", async t => {
  const server = await startFightServer(t, undefined, async () => { throw new FightError("INVALID_NARRATION", "Test-only rejection", 502); });
  const cases: [Animal, Animal, Environment][] = [[orca, elephant, "deep_water"], [lion, komodo, "land"], [hippo, gorilla, "land"]];
  for (const [first, second, place] of cases) for (const [a, b] of [[first, second], [second, first]] as const) {
    const expected = scoreMatchup(a, b, { ...arena, environment: place });
    const response = await server.post({ animalA: a.name, animalB: b.name, environment: place, mode: "forced_fight" });
    assert.equal(response.status, 200);
    const body = fightResponseSchemaFor(a, b).parse(await response.json());
    assert.equal(body.narration_status, "unavailable");
    assert.deepEqual(body.beats, []);
    assert.equal(body.explanation, null);
    assert.equal(body.result.advantage_score, expected.advantage_score, "no rounding on the wire");
    assert.deepEqual(body.result.outcome, expected.outcome);
  }
  const gated = await server.post({ animalA: "Great white shark", animalB: "Lion", environment: "land", mode: "forced_fight" });
  const body = fightResponseSchemaFor(shark, lion).parse(await gated.json());
  assert.equal(body.explanation, "Lion is favored because the other animal can't function on land; Arena counts this environmental disadvantage.");
  assert.equal(body.result.advantage_score, null);
});
