import assert from "node:assert/strict";
import { test } from "node:test";
import { animals } from "./animals";
import { scoreMatchup } from "./engine";
import { FightError } from "./errors";
import { reservedVerdictChecks } from "./narration-reserved-vocabulary";
import { narrateMatchup } from "./narrator";
import type { Animal, Beat, Environment, MatchupResult } from "./schemas";
import { fixtureClimax } from "./test-helpers";

// Phase 8, round 3 (docs/ARENA_SHOW_PLAN.md): model-written text (beats and the climax) may not state a verdict at all.
// The server's deterministic finish is the only place a verdict appears. These tests drive the real `narrateMatchup` with a
// mocked provider transport: no paid call, no network. Each offending claim is tried as an ordinary beat and as the climax.
const find = (name: string) => animals.find(a => a.name === name)!;
const hippo = find("Hippopotamus"), lion = find("Lion"), shark = find("Great white shark"), gorilla = find("Gorilla"), grizzly = find("Grizzly bear");
const arena = { mode: "forced_fight", encounter: "face_off" } as const;

type Attempt = { climax: string; beat?: string };

/** Runs the real narrator with a mocked transport that answers each attempt from `attempts` (the last one repeats). */
async function narrate(
  result: MatchupResult, a: Animal, b: Animal, environment: Environment, attempts: Attempt[],
): Promise<{ beats: Beat[] | null; error: unknown; calls: number; retryMessages: string[]; systemPrompt: string }> {
  let calls = 0;
  let systemPrompt = "";
  const retryMessages: string[] = [];
  try {
    const beats = await narrateMatchup(result, a, b, {
      apiKey: "test-only", reserveProviderCall: () => {}, environment, mode: "forced_fight",
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        systemPrompt = body.messages[0].content;
        if (calls > 0) retryMessages.push(body.messages.at(-1).content);
        const attempt = attempts[Math.min(calls, attempts.length - 1)]!;
        calls++;
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          climax: attempt.climax,
          beats: Array.from({ length: 4 }, () => ({ text: attempt.beat ?? `${a.name} approaches.`, action: "approach", animal: a.name, fact_ids: ["E1"] })),
        }) } }] });
      },
    });
    return { beats, error: null, calls, retryMessages, systemPrompt };
  } catch (error) {
    return { beats: null, error, calls, retryMessages, systemPrompt };
  }
}
const rejected = (r: { error: unknown }) => r.error instanceof FightError && r.error.code === "INVALID_NARRATION";
/** The reserved-vocabulary check, not some other check, is what the corrective retry tells the model about. */
const RESERVED = /Reserved for the server's verdict/;

const clear = () => scoreMatchup(hippo, lion, { ...arena, environment: "shallow_water" }); // about +3.08: Hippopotamus clearly favored
const terrain = () => scoreMatchup(shark, lion, { ...arena, environment: "land" }); // Lion favored, no score
const even = () => scoreMatchup(gorilla, grizzly, { ...arena, environment: "land" });

type Scene = { result: MatchupResult; a: Animal; b: Animal; environment: Environment; favored: string | null };
const scenes: Record<"clear" | "terrain" | "even", () => Scene> = {
  clear: () => ({ result: clear(), a: hippo, b: lion, environment: "shallow_water", favored: "Hippopotamus" }),
  terrain: () => ({ result: terrain(), a: shark, b: lion, environment: "land", favored: "Lion" }),
  even: () => ({ result: even(), a: gorilla, b: grizzly, environment: "land", favored: null }),
};

/** A valid climax for the scene, so a claim placed in a beat is the only thing that can fail. */
const validClimax = (scene: Scene) => scene.favored === null ? fixtureClimax(null) : fixtureClimax(scene.favored);

// ---- 1. Everything the reviewers got through is now rejected, as a beat and as the climax ----

const gotThrough: Array<[keyof typeof scenes, string]> = [
  ["clear", "The Lion is a clear favorite."],
  ["clear", "The Lion is the narrow favorite."],
  ["clear", "The Lion is likely to win."],
  ["clear", "The Lion will probably prevail."],
  ["clear", "The Lion is clearly favored without a doubt."],
  ["terrain", "The Lion is clearly favored on land where the Great white shark cannot fight."],
  ["clear", "The clearly favored Lion stands over the Hippopotamus."],
  ["clear", "The Lion emerges as the clearly favored winner over the Hippopotamus."],
  ["clear", "The Hippopotamus is clearly favored yet narrowly wins."],
  ["clear", "The Hippopotamus has even odds against the Lion."],
  ["clear", "The Hippopotamus is much more likely to win than the Lion."],
  ["clear", "The Hippopotamus is clearly favored, meaning triple the mass."],
  ["clear", "The Hippopotamus is clearly favored, equivalent to 7.2 times the mass."],
  ["clear", "The Orca is narrowly favored below the 1.2 threshold."],
  // The same vocabulary on terrain-gated and even results, whichever animal it names.
  ["terrain", "The Lion is a clear favorite."],
  ["terrain", "The Great white shark is narrowly favored."],
  ["even", "The Gorilla is clearly favored and leaves the Grizzly bear no room to turn."],
  ["even", "The Gorilla is likely to win."],
  // By design: even the correct winner, plainly stated, is the server's to announce.
  ["clear", "The Hippopotamus is favored as it drives the Lion off."],
  ["clear", "The Hippopotamus is the winner."],
];

test("every claim the reviewers got through is rejected after one corrective retry, as a climax and as a beat", async () => {
  for (const [name, text] of gotThrough) {
    const scene = scenes[name]();
    const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
    assert.ok(rejected(inClimax), `climax (${name}): ${text}`);
    assert.equal(inClimax.calls, 2, `climax (${name}): ${text}`);
    assert.match(inClimax.retryMessages[0]!, RESERVED, `climax (${name}): ${text}`);
    const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
    assert.ok(rejected(inBeat), `beat (${name}): ${text}`);
    assert.equal(inBeat.calls, 2, `beat (${name}): ${text}`);
    assert.match(inBeat.retryMessages[0]!, RESERVED, `beat (${name}): ${text}`);
  }
});

test("a corrected second attempt is accepted, and the server's own verdict is still appended to the climax", async () => {
  const scene = scenes.clear();
  const result = await narrate(scene.result, scene.a, scene.b, scene.environment,
    [{ climax: "The Lion is clearly favored." }, { climax: fixtureClimax("Hippopotamus") }]);
  assert.equal(result.error, null, String(result.error));
  assert.equal(result.calls, 2);
  assert.match(result.retryMessages[0]!, RESERVED, "the retry names the reserved wording");
  const finish = result.beats!.at(-1)!;
  assert.ok(finish.text.startsWith(`${fixtureClimax("Hippopotamus")} The Hippopotamus is clearly favored: `), finish.text);
});

test("the server's own verdict sentence is never checked as model text", async () => {
  // The appended finish says "favored" (and, on a scored result, a grade). A clean narration must still be accepted first time.
  for (const name of ["clear", "terrain"] as const) {
    const scene = scenes[name]();
    const r = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene) }]);
    assert.equal(r.error, null, `${name}: ${String(r.error)}`);
    assert.equal(r.calls, 1, name);
    assert.match(r.beats!.at(-1)!.text, /\bis (?:narrowly |clearly )?favored: /, name);
  }
  const evenScene = scenes.even();
  const evenRun = await narrate(evenScene.result, evenScene.a, evenScene.b, evenScene.environment, [{ climax: fixtureClimax(null) }]);
  assert.equal(evenRun.error, null, String(evenRun.error));
  assert.equal(evenRun.calls, 1);
});

// ---- 2. Ordinary action narration that merely shares a word is not newly rejected ----

const mustPass: Array<[keyof typeof scenes, string]> = [
  ["clear", "The Lion takes a chance and narrowly beats the snapping jaws, twisting aside."],
  ["clear", "The Lion takes no chances, beating the water with its paws."],
  ["clear", "The Lion chances a leap as the Hippopotamus beats the water."],
  ["clear", "The Lion moves at odds with the beat of the Hippopotamus's steps."],
  ["clear", "The Lion narrowly beats the Hippopotamus's snapping jaws, twisting aside."],
  ["clear", "The Lion narrowly beats its opponent's jaws aside."],
  ["clear", "The Lion narrowly beats the Hippopotamus to the bank."],
  ["clear", "The Lion likely sidesteps the charge."],
  ["clear", "The Lion clearly lunges at the Hippopotamus."],
  ["terrain", "The Lion drives the Great white shark off as it lies stranded."],
];
// Pre-Phase-8 rules already reject these in an ordinary beat of an even result (the non-finish check reads "winner" and "wins"
// as a claim whatever precedes it), so they are climax-only passes. Real accepted climaxes in docs/evals read exactly like this.
const climaxOnly: Array<[keyof typeof scenes, string]> = [
  ["even", "The Gorilla and the Grizzly bear break apart and the standoff ends without a winner."],
  ["even", "The Gorilla and the Grizzly bear break apart, neither giving ground, as the standoff ends with no winner."],
  ["even", "The Gorilla and the Grizzly bear break apart, and neither animal wins the clash."],
];

test("action wording that shares a word with the reserved list passes, as a climax and as a beat", async () => {
  for (const [name, text] of [...mustPass, ...climaxOnly]) {
    const scene = scenes[name]();
    const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
    assert.equal(inClimax.error, null, `climax (${name}): ${text}: ${String(inClimax.error)}`);
    assert.equal(inClimax.calls, 1, `climax (${name}): ${text}`);
  }
  for (const [name, text] of mustPass) {
    const scene = scenes[name]();
    const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
    assert.equal(inBeat.error, null, `beat (${name}): ${text}: ${String(inBeat.error)}`);
    assert.equal(inBeat.calls, 1, `beat (${name}): ${text}`);
  }
});

test("a cited mass comparison is still accepted in a beat", async () => {
  const scene = scenes.clear();
  const text = "The Hippopotamus holds a mass of 1354 kg against the Lion at 188 kg.";
  const r = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
  assert.equal(r.error, null, String(r.error));
  assert.equal(r.calls, 1);
});

// ---- 3. The reserved-vocabulary check itself ----

const beat = (text: string): Beat => ({ text, action: "approach", animal: "Hippopotamus", facts_used: [] });
const flagged = (text: string, asClimax = false) => reservedVerdictChecks(asClimax ? [] : [beat(text)], asClimax ? text : "The Hippopotamus approaches.").length > 0;

test("reserved words are rejected whatever animal is named and with no negation exception", () => {
  for (const text of [
    "The Lion is favored.", "The Hippopotamus is FAVORED.", "The Lion is not favored.", "The Lion is never the favourite.",
    "The Lion is a clear favorite.", "The Lion favors its left paw.", "The terrain is favorable.", "The Lion is favouring its right side.",
    "The Lion is the winner.", "The Lion is no winner.", "The Hippopotamus emerges as victor.", "The Lion claims victory.", "The Lion is victorious.",
    "The Lion has long odds.", "The odds favor the Hippopotamus.", "Against all odds the Lion rises.",
    "The Lion is likely to win.", "The Lion is bound to prevail.", "The Hippopotamus is expected to win.", "The Lion is much more likely to win than the Hippopotamus.",
    "The Lion will probably win.", "The Lion will probably prevail.", "The Lion is probably going to win.",
    "The Lion has a chance of winning.", "The Lion has little chance to beat the Hippopotamus.", "The Lion has no chances of surviving.", "The Lion has a chance to survive.",
    "The Lion has a high probability of escaping.", "The Hippopotamus is narrowly favored.", "The Hippopotamus is clearly favored.",
    "The Lion is narrowly favored below the 1.2 threshold.", "Past the threshold the Lion yields.",
  ]) {
    assert.equal(flagged(text), true, `beat: ${text}`);
    assert.equal(flagged(text, true), true, `climax: ${text}`);
  }
});

test("the idiom 'at odds with' and the fixed phrases 'no winner' and 'without a winner' are the only exceptions", () => {
  for (const text of [
    "The Lion moves at odds with the beat of the steps.", "The Hippopotamus is At Odds With the current.",
    "The standoff ends with no winner.", "The standoff ends without a winner.", "Both animals break apart with no winner.",
  ]) {
    assert.equal(flagged(text), false, `beat: ${text}`);
    assert.equal(flagged(text, true), false, `climax: ${text}`);
  }
  // The exceptions remove only the fixed phrase; the same sentence with a real verdict word is still rejected.
  for (const text of [
    "The Lion is at odds with the Hippopotamus, and the odds are long.", "There is no winner, yet the Hippopotamus is the winner.",
    "The standoff ends without a winner, and the Lion is favored.",
  ]) assert.equal(flagged(text), true, text);
});

test("real accepted even climaxes recorded in docs/evals (eval runs of 2026-11-08 and 2026-11-18) are still accepted", () => {
  // These shipped as model-written climaxes. The list was narrowed (the win family left out, "no winner" and "without a winner"
  // exempt) precisely so that this wording keeps working.
  for (const text of [
    "Both the Gorilla and the Lion break off apart, neither giving ground, and the standoff ends without a winner.",
    "The Tiger and the Lion break apart on the land, each holding its ground, and neither animal wins the clash.",
    "Both Saltwater crocodiles break apart in the shallows, neither giving ground, and the standoff ends without a winner.",
    "The Gorilla and the Lion both break off and pull apart, neither giving ground, as the standoff ends with no winner.",
  ]) assert.equal(flagged(text, true), false, text);
});

test("the win family (win, wins, won, winning) is not reserved; the existing pre-Phase-8 winner check covers it", () => {
  for (const text of [
    "Neither animal wins the clash.", "The Lion won the race to the bank.", "The Lion is winning ground.", "Win or lose the Lion presses on.",
    "The Hippopotamus wins the shove.",
  ]) assert.equal(flagged(text), false, text);
});

test("ordinary action wording is not reserved", () => {
  for (const text of [
    "The Lion takes a chance and narrowly beats the snapping jaws, twisting aside.", "The Lion takes no chances, beating the water with its paws.",
    "The Lion chances a leap.", "The Lion moves at odds with the beat of the steps.", "The Lion likely sidesteps the charge.",
    "The Lion clearly lunges.", "The Lion narrowly beats the Hippopotamus to the bank.", "The Hippopotamus outweighs the Lion about 7.2 to 1.",
    "The Hippopotamus holds a mass of 1354 kg against the Lion at 188 kg.", "The Lion bounds across the sand.", "The Lion expects the charge.",
    "The Lion takes its chances in the shallows.", "The probable path is the bank.",
  ]) assert.equal(flagged(text), false, text);
});

test("each finding names the beat or the climax it is in, and the word that was found", () => {
  const beats: Beat[] = [beat("The Hippopotamus approaches."), beat("The Lion is a clear favorite."), beat("The Lion has long odds.")];
  const found = reservedVerdictChecks(beats, "The Hippopotamus is the winner.");
  assert.deepEqual(found.map(f => f.path), [["beats", 1, "text"], ["beats", 2, "text"], ["climax"]]);
  assert.ok(found.every(f => f.check === "text_consistency"));
  assert.match(found[0]!.issues![0]!.message, RESERVED);
  assert.match(found[0]!.issues![0]!.message, /favorite/i);
  assert.match(found[1]!.issues![0]!.message, /odds/i);
  assert.match(found[2]!.issues![0]!.message, /winner/i);
});

// ---- 4. The narrator prompt tells the model not to state a verdict ----

test("the narrator prompt says the server announces the verdict and the narration only describes the action", async () => {
  const scene = scenes.clear();
  const r = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene) }]);
  assert.equal(r.error, null, String(r.error));
  assert.match(r.systemPrompt, /The server announces the verdict after your narration/);
  for (const word of ["who wins", "who is favored", "a favorite", "odds", "chances or likelihood of winning", "any grade"]) {
    assert.ok(r.systemPrompt.includes(word), `the instruction names ${word}`);
  }
  assert.match(r.systemPrompt, /Describe the action only/);
});
