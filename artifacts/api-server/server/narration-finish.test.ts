import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { animals } from "./animals";
import { scoreMatchup } from "./engine";
import { narrateMatchup } from "./narrator";
import { narrationEvidence } from "./narration-evidence";
import { deterministicFinish } from "./narration-finish";
import { nonFinishChecks } from "./narration-non-finish";
import { beatsSchemaFor, fightResponseSchemaFor, narrationMatchesOutcome, type Beat, type Environment } from "./schemas";
import { narrationGroundingChecks } from "./narration-grounding";
import { FightError } from "./errors";
import { fixtureBeats, fixtureResult, fixtureClimax, startFightServer } from "./test-helpers";

const lion = animals.find(a => a.name === "Lion")!;
const hippo = animals.find(a => a.name === "Hippopotamus")!;
const shark = animals.find(a => a.name === "Great white shark")!;
const croc = animals.find(a => a.name === "Saltwater crocodile")!;
const context = { environment: "land", mode: "realistic", encounter: "face_off" } as const;

test("favored fighting finish uses exact size text and only compared bite text, in either order", () => {
  for (const [a, b] of [[hippo, lion], [lion, hippo]] as const) {
    const result = scoreMatchup(a, b, context);
    const before = JSON.stringify(result);
    const evidence = narrationEvidence(result, a, b);
    const size = evidence.find(e => e.factor_name === "Size")!;
    const finish = deterministicFinish(result, a, b, evidence);
    // About +2.28 on land: between 1.20 and 2.40, so plain "favored" (the shallow-water case below is +3.08).
    assert.equal(finish.text, "The Hippopotamus is favored: it outweighs the Lion about 7.2 to 1 (1354 kg vs 188 kg).");
    assert.ok(size.text.includes("7.2 to 1"));
    assert.deepEqual(finish.facts_used, [size.text]);
    assert.equal(finish.animal, hippo.name);
    assert.equal(finish.action, "finish");
    assert.equal(JSON.stringify(result), before);
    assert.deepEqual(narrationGroundingChecks([finish], result, evidence, a, b), []);
  }
  // Test-only verdict override exercises the compared-bite presentation branch;
  // it is never a production score or an engine expectation.
  const compared = scoreMatchup(lion, lion, context);
  const result = { ...compared, outcome: { kind: "favored" as const, animal: lion.name } };
  const evidence = narrationEvidence(result, lion, lion);
  const scored = evidence.filter(e => e.kind === "scored");
  assert.equal(scored.length, 2);
  const finish = deterministicFinish(result, lion, lion, evidence);
  assert.equal(finish.text, `The Lion is favored: body masses are ${lion.mass_kg} kg vs ${lion.mass_kg} kg. Comparable bite force: the Lion ${lion.bite_force_n} N vs the Lion ${lion.bite_force_n} N.`);
  assert.deepEqual(finish.facts_used, scored.map(e => e.text));
});

test("environmental template names the actual winner, other animal and selected environment", () => {
  for (const environment of ["land", "deep_water"] as const) {
    for (const [a, b] of [[shark, lion], [lion, shark]] as const) {
      const result = scoreMatchup(a, b, { ...context, environment, mode: "forced_fight" });
      assert.equal(result.outcome.kind, "favored");
      const winner = environment === "land" ? lion.name : shark.name;
      const other = environment === "land" ? shark.name : lion.name;
      const evidence = narrationEvidence(result, a, b, environment);
      const finish = deterministicFinish(result, a, b, evidence, environment);
      assert.equal(finish.text, `The ${winner} is favored: the ${other} can't function ${environment === "land" ? "on land" : "in deep water"}.`);
      assert.equal(evidence.find(e => e.kind === "gate")!.text,
        `Environment: ${other} can't function ${environment === "land" ? "on land" : "in deep water"}.`);
      assert.equal(finish.animal, winner);
      assert.deepEqual(finish.facts_used, evidence.filter(e => e.kind === "gate").map(e => e.text));
      assert.deepEqual(narrationGroundingChecks([finish], result, evidence, a, b, environment), []);
    }
  }
});

test("scored finishes say narrowly favored, favored or clearly favored, in both corner orders, with the same evidence", () => {
  const find = (name: string) => animals.find(x => x.name === name)!;
  const cases: [string, string, Environment, string][] = [
    ["Orca", "African bush elephant", "deep_water",
      "The Orca is narrowly favored: the African bush elephant outweighs it about 1.2 to 1 (6000 kg vs 4860 kg), and the African bush elephant is hampered in deep water."],
    ["Lion", "Komodo dragon", "land", "The Lion is favored: it outweighs the Komodo dragon about 2.8 to 1 (188 kg vs 66 kg)."],
    ["Hippopotamus", "Gorilla", "land", "The Hippopotamus is clearly favored: it outweighs the Gorilla about 8.1 to 1 (1354 kg vs 168 kg)."],
  ];
  for (const [x, y, place, text] of cases) {
    for (const [a, b] of [[find(x), find(y)], [find(y), find(x)]] as const) {
      const result = scoreMatchup(a, b, { ...context, environment: place, mode: "forced_fight" });
      const before = JSON.stringify(result);
      const evidence = narrationEvidence(result, a, b, place);
      const finish = deterministicFinish(result, a, b, evidence, place);
      assert.equal(finish.text, text, `${a.name} vs ${b.name}`);
      assert.equal(finish.animal, x);
      assert.equal(JSON.stringify(result), before);
      // The wording changes; the cited facts and the checks do not.
      assert.ok(finish.facts_used.includes(evidence.find(e => e.factor_name === "Size")!.text));
      assert.deepEqual(narrationGroundingChecks([finish], result, evidence, a, b, place), []);
    }
  }
});

test("a terrain-gated favorite keeps the plain wording, with no grade", () => {
  const gated = scoreMatchup(shark, lion, { ...context, environment: "land", mode: "forced_fight" });
  assert.equal(gated.deciding_factor, "environmental_advantage");
  const gate = deterministicFinish(gated, shark, lion, narrationEvidence(gated, shark, lion, "land"), "land");
  assert.equal(gate.text, "The Lion is favored: the Great white shark can't function on land.");
});

test("even template is exact, null-actor and still independently checked against engine outcome", () => {
  const result = scoreMatchup(lion, lion, context);
  const finish = deterministicFinish(result, lion, lion, narrationEvidence(result, lion, lion));
  assert.equal(finish.text, "Too close to call. Scored factors (body mass, comparable bite force, environment) don't separate these two.");
  assert.equal(finish.animal, null);
  const beats = beatsSchemaFor(lion, lion).parse([...fixtureBeats(lion, null).slice(0, -1), finish]);
  assert.equal(narrationMatchesOutcome(result, beats), true);
  assert.equal(narrationMatchesOutcome(result, [...beats.slice(0, -1), { ...finish, animal: lion.name }]), false);
  const favored = fixtureResult({ kind: "favored", animal: lion.name });
  assert.equal(narrationMatchesOutcome(favored, beats), false);
  assert.equal(narrationMatchesOutcome(favored, [...beats.slice(0, -1), { ...finish, animal: hippo.name }]), false);
});

const implied = JSON.parse(readFileSync(new URL("./__fixtures__/implied-advantage.json", import.meta.url), "utf8")) as { beat: Beat };
test("implied incapacity of the favored animal fails regardless of citations", () => {
  const result = fixtureResult({ kind: "favored", animal: lion.name });
  for (const facts_used of [implied.beat.facts_used, ["Test-only scored evidence"]]) {
    assert.equal(nonFinishChecks([{ ...implied.beat, facts_used }], result, lion, hippo)[0]?.check, "non_finish_verdict");
  }
  for (const text of [
    "Hippopotamus wins.", "Hippopotamus is winning.", "Hippopotamus holds the advantage.",
    "Hippopotamus controls the exchange.", "Hippopotamus forces the other animal back.",
    "Lion cannot free itself.", "Lion struggles to escape.",
  ]) assert.equal(nonFinishChecks([{ ...implied.beat, text }], result, lion, hippo).length, 1, text);
  for (const text of [
    "Lion attempts to bite, then steps sideways.", "Lion holds the advantage.",
    "Lion drives Hippopotamus back.", "Hippopotamus cannot free itself.",
  ]) assert.deepEqual(nonFinishChecks([{ ...implied.beat, text }], result, lion, hippo), [], text);
});

test("hypothetical is rejected case-insensitively only as a whole word in non-finish beats", () => {
  const beat = fixtureBeats(lion, lion.name)[0]!;
  const result = fixtureResult({ kind: "favored", animal: lion.name });
  for (const text of ["A hypothetical approach.", "HYPOTHETICAL movement.", "A hypothetical-looking charge."]) {
    const checks = nonFinishChecks([{ ...beat, text }], result, lion, hippo);
    assert.equal(checks.length, 1);
    assert.equal(checks[0]!.check, "text_consistency");
    assert.match(checks[0]!.issues![0]!.message, /hypothetical/);
  }
  assert.deepEqual(nonFinishChecks([{ ...beat, text: "Lion approaches." }], result, lion, hippo), []);
  assert.deepEqual(nonFinishChecks([{ ...beat, text: "Hypothetically, Lion approaches." }], result, lion, hippo), []);
  assert.deepEqual(nonFinishChecks([{ ...beat, action: "finish", text: "A hypothetical finish." }], result, lion, hippo), []);
});

test("scored-environment verdict cites the factor and names the hampered animal, in both orders", () => {
  for (const [first, second, environment, winner, suffix] of [
    [hippo, lion, "shallow_water", hippo.name, "and the Lion is hampered in shallow water"],
    [hippo, croc, "deep_water", hippo.name, "despite being hampered in deep water"],
  ] as const) {
    for (const [a, b] of [[first, second], [second, first]]) {
      const result = scoreMatchup(a!, b!, { ...context, environment, mode: "forced_fight" });
      assert.deepEqual(result.outcome, { kind: "favored", animal: winner });
      const evidence = narrationEvidence(result, a!, b!);
      const finish = deterministicFinish(result, a!, b!, evidence, environment);
      assert.ok(finish.text.endsWith(`, ${suffix}.`), finish.text);
      assert.ok(finish.facts_used.includes(evidence.find(e => e.factor_name === "Environment")!.text));
      assert.deepEqual(narrationGroundingChecks([finish], result, evidence, a!, b!, environment), []);
      if (second === lion) assert.equal(finish.text,
        "The Hippopotamus is clearly favored: it outweighs the Lion about 7.2 to 1 (1354 kg vs 188 kg), and the Lion is hampered in shallow water.");
    }
  }
});

test("even verdict includes environment wording and cites the compared environment", () => {
  const result = scoreMatchup(croc, lion, { ...context, mode: "forced_fight" });
  assert.equal(result.outcome.kind, "even");
  const evidence = narrationEvidence(result, croc, lion);
  const finish = deterministicFinish(result, croc, lion, evidence);
  assert.equal(finish.text, "Too close to call. Scored factors (body mass, comparable bite force, environment) don't separate these two.");
  assert.ok(finish.facts_used.includes(evidence.find(e => e.factor_name === "Environment")!.text));
});

test("neutral movements get exactly one server finish; implied wins retry once with no partial fallback", async () => {
  const result = fixtureResult({ kind: "favored", animal: animals[0]!.name });
  const a = animals[0]!, b = animals[1]!;
  for (const failures of [0, 1, 2]) {
    let calls = 0;
    const request = narrateMatchup(result, a, b, {
      apiKey: "test-only", reserveProviderCall: () => {},
      fetch: async (_url, init) => {
        calls++;
        const body = JSON.parse(String(init?.body));
        const prompt = body.messages[0].content;
        assert.match(prompt, /NEVER use the word 'hypothetical'/);
        assert.match(prompt, /named animal physically performing its action/);
        assert.match(prompt, /grapple grabs or wrestles/);
        assert.match(prompt, /charge charges/);
        assert.match(prompt, /nature-documentary play-by-play, present tense, vivid verbs, fewer than 20 words/);
        assert.match(prompt, /No repeated phrases/);
        assert.match(prompt, /Never use 'listed', 'on record', or 'supplied'/);
        assert.match(prompt, /measurements in at most ONE non-finish beat/);
        assert.equal(body.tools[0].input_schema.properties.finish, undefined);
        if (calls === 2) assert.match(body.messages.at(-1).content, /non_finish_verdict/);
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          climax: fixtureClimax(a.name),
          beats: Array.from({ length: 4 }, () => ({
            text: calls <= failures ? implied.beat.text : "The animal attempts to approach.",
            action: "approach", animal: a.name, fact_ids: ["E1"],
          })),
        }) } }] });
      },
    });
    if (failures === 2) {
      await assert.rejects(request, (e: unknown) => e instanceof FightError && e.code === "INVALID_NARRATION");
      assert.equal(calls, 2);
    } else {
      const beats = await request;
      assert.equal(calls, failures + 1);
      assert.equal(beats.length, 5);
      assert.equal(beats.filter(b => b.action === "finish").length, 1);
      const verdict = deterministicFinish(result, a, b, narrationEvidence(result, a, b));
      assert.deepEqual(beats.at(-1), { ...verdict, text: `${fixtureClimax(a.name)} ${verdict.text}` });
    }
  }
});

test("route forwards selected environment and reports actual provider attempts, including a rejected retry", async (t) => {
  for (const environment of ["land", "deep_water"] as Environment[]) {
    let observed: Environment | undefined;
    const server = await startFightServer(t, () => fixtureResult({ kind: "favored", animal: lion.name }),
      async (_result, _a, _b, options) => {
        observed = options?.environment;
        options?.onProviderAttempt?.();
        options?.onProviderAttempt?.();
        throw new FightError("INVALID_NARRATION", "Test-only rejected retry", 502);
      });
    const response = await server.post({ animalA: lion.name, animalB: hippo.name, environment });
    assert.equal(response.status, 200);
    assert.equal(observed, environment);
    assert.equal(response.headers.get("X-Narration-Attempts"), "2");
    const body = fightResponseSchemaFor(lion, hippo).parse(await response.json());
    assert.equal(body.narration_status, "unavailable");
    assert.deepEqual(body.beats, []);
    assert.deepEqual(body.result.outcome, { kind: "favored", animal: lion.name });
  }
});
