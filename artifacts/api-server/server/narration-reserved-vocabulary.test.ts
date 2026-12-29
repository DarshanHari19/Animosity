import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { animals } from "./animals";
import { animalAliases } from "./narration-animal-aliases";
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
): Promise<{ beats: Beat[] | null; error: unknown; calls: number; retryMessages: string[]; systemPrompt: string; userPrompt: string }> {
  let calls = 0;
  let systemPrompt = "";
  let userPrompt = "";
  const retryMessages: string[] = [];
  try {
    const beats = await narrateMatchup(result, a, b, {
      apiKey: "test-only", reserveProviderCall: () => {}, environment, mode: "forced_fight",
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        systemPrompt = body.messages[0].content;
        userPrompt = body.messages[1].content;
        if (calls > 0) retryMessages.push(body.messages.at(-1).content);
        const attempt = attempts[Math.min(calls, attempts.length - 1)]!;
        calls++;
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          climax: attempt.climax,
          beats: Array.from({ length: 4 }, () => ({ text: attempt.beat ?? `${a.name} approaches.`, action: "approach", animal: a.name, fact_ids: ["E1"] })),
        }) } }] });
      },
    });
    return { beats, error: null, calls, retryMessages, systemPrompt, userPrompt };
  } catch (error) {
    return { beats: null, error, calls, retryMessages, systemPrompt, userPrompt };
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
  // Round 4: the direct forms the reviewers listed.
  ["clear", "The Lion will win."],
  ["clear", "The Hippopotamus would win the clash."],
  ["clear", "The Lion should win this one."],
  ["clear", "The Lion stands victoriously over the Hippopotamus."],
  ["clear", "The Lion has a chance to defeat the Hippopotamus."],
  ["clear", "The Lion has little chance of defeating the Hippopotamus."],
  ["clear", "The Hippopotamus has a high likelihood of winning."],
  ["clear", "The Lion is likely to beat the Hippopotamus."],
  ["clear", "The Lion is expected to defeat the Hippopotamus."],
  ["clear", "The verdict is already clear."],
  ["clear", "The Hippopotamus comes out on top."],
  ["clear", "The smart money is on the Lion."],
  ["clear", "The Hippopotamus has the edge over the Lion."],
  ["terrain", "The Lion will win on land."],
  ["terrain", "The bout is too close to call."],
  ["clear", "The bout is too close to call."],
  ["even", "The bout is too close to call."],
  ["even", "The Gorilla will win."],
  ["even", "The Gorilla comes out on top."],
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
  // "threshold" is not reserved: it is a place, not a grade, and a grade threshold needs a number the number checks already catch.
  ["clear", "The Lion crosses the threshold of the shallows."],
  ["clear", "The Lion is expected to lunge, so the Hippopotamus swings its head."],
  ["clear", "The Hippopotamus edges closer along the water's edge."],
  ["clear", "The Lion bounds to the edge of the shallows."],
  ["clear", "The Lion will brace as the Hippopotamus charges."],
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

// ---- Round 5: modal beat/defeat aimed at an animal, inflected modal forms, "on top of", "prevailing winds" ----

const modalClaims = (x: string, y: string) => [
  `The ${x} will beat the ${y}.`, `The ${y} will beat the ${x}.`,
  `The ${x} should defeat the ${y}.`, `The ${y} should defeat the ${x}.`,
  `The ${x} will be winning.`, `The ${y} will be winning.`,
  `The ${x} will have won.`, `The ${y} will have won.`,
  `The ${x} would easily beat its opponent.`, `The ${y} will have beaten the ${x}.`,
  `The ${x} will be beaten by the ${y}.`, `The ${y} shall be defeated.`,
  `The ${x} will be prevailing.`, `The ${y} would have prevailed.`,
];

test("modal beat/defeat aimed at either animal, and the inflected modal forms, are rejected on every outcome (end to end)", async () => {
  for (const name of ["clear", "terrain", "even"] as const) {
    const scene = scenes[name]();
    for (const text of modalClaims(scene.a.name, scene.b.name)) {
      const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
      assert.ok(rejected(inClimax), `climax (${name}): ${text}`);
      assert.match(inClimax.retryMessages[0]!, RESERVED, `climax (${name}): ${text}`);
      const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
      assert.ok(rejected(inBeat), `beat (${name}): ${text}`);
      assert.match(inBeat.retryMessages[0]!, RESERVED, `beat (${name}): ${text}`);
    }
  }
});

test("action wording around the same verbs still passes, as a beat and as a climax (end to end)", async () => {
  for (const [name, text] of [
    // The favored animal is the subject on a scored result: a pre-Phase-8 beat check already rejects the other animal "coming out on top".
    ["clear", "The Hippopotamus should beat a retreat toward the bank."],
    ["clear", "The Hippopotamus will beat the water with its paws."],
    ["clear", "The Hippopotamus will beat the Lion's tail aside."],
    ["clear", "The Hippopotamus comes out on top of the bank."],
    ["clear", "The Hippopotamus probably faces prevailing winds."],
    ["terrain", "The Lion will beat the surf with its paws."],
    ["terrain", "The Lion comes out on top of the dune."],
  ] as const) {
    const scene = scenes[name]();
    const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
    assert.equal(inClimax.error, null, `climax (${name}): ${text}: ${String(inClimax.error)}`);
    assert.equal(inClimax.calls, 1, `climax (${name}): ${text}`);
    const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
    assert.equal(inBeat.error, null, `beat (${name}): ${text}: ${String(inBeat.error)}`);
    assert.equal(inBeat.calls, 1, `beat (${name}): ${text}`);
  }
});

test("the modal object is a fixed pattern built from the two animal names, with no attribution and no negation parsing", () => {
  const names = ["Great white shark", "Lion"];
  const check = (text: string) => reservedVerdictChecks([beat(text)], "The Lion drives the Great white shark off.", "favored", names).length > 0;
  for (const text of [
    "The Great white shark will beat the Lion.", "The Lion should defeat the Great white shark.", "The Lion will not beat the Great white shark.",
    "The Lion will beat its opponent.", "The Lion will defeat the rival.", "The Lion will beat the foe.", "The Lion would have beaten the Great white shark.",
    "The Lion will easily defeat the Great  white shark.", "The Lion will be beaten.", "The Lion should be defeated by the Great white shark.",
    "The Lion will be winning.", "The Lion will have won.", "The Lion will have prevailed.", "The Lion will be prevailing.",
    "The Lion is probably prevailing.", "The Lion will probably prevail.",
  ]) assert.equal(check(text), true, text);
  for (const text of [
    "The Lion should beat a retreat.", "The Lion will beat the water with its paws.", "The Lion will beat the Great white shark's fin aside.",
    "The Lion will beat the air.", "The Lion beats the Great white shark to the bank.",
  ]) assert.equal(check(text), false, text);
  // Names from another matchup are not this matchup's names.
  assert.equal(reservedVerdictChecks([beat("The Tiger will beat the Lion.")], "x", "favored", ["Hippopotamus", "Gorilla"]).length, 0);
});

test("'comes out on top' is reserved, but 'on top of' is a place; 'prevailing' is reserved only as a verb", () => {
  for (const text of ["The Hippopotamus comes out on top.", "The Hippopotamus came out on top, spent.", "The Lion comes out on top!"]) assert.equal(flagged(text), true, text);
  for (const text of ["The Lion comes out on top of the bank.", "The Lion came out on top of the log.", "The Lion comes out on top of  the dune."]) assert.equal(flagged(text), false, text);
  for (const text of [
    "The Lion probably faces prevailing winds.", "The Lion probably braces against the prevailing current.", "A prevailing breeze pushes the spray.",
    "The Lion probably senses the prevailing wind.", "The Lion should face the prevailing winds.", "The Lion will brace in the prevailing current.",
  ]) assert.equal(flagged(text), false, text);
  for (const text of [
    "The Lion will probably prevail.", "The Lion will probably prevail against the current.", "The Lion probably prevails.", "The Lion probably prevailed.",
    "The Lion is probably prevailing.", "The Lion would prevail.",
    // Accepted, very-low-likelihood false positive, listed in METHODOLOGY's known limits:
    "The Lion would prevail against the current.",
  ]) assert.equal(flagged(text), true, text);
});

// ---- Round 6: aliases as the object, longer gaps after the modal, possessive spellings, names ending in punctuation ----

const aliasLiterals: Record<keyof typeof scenes, string[]> = {
  clear: ["The Lion will beat the hippo.", "The Lion should defeat the hippo.", "The Hippopotamus will have beaten the Lion."],
  terrain: ["The Lion will beat the shark.", "The Lion will beat the great white.", "The Great white shark will defeat the Lion."],
  even: ["The Gorilla will beat the bear.", "The Gorilla will beat the grizzly.", "The Grizzly bear will defeat the Gorilla."],
};

test("an alias of either animal as the object of a modal beat/defeat is rejected on every outcome (end to end)", async () => {
  for (const name of ["clear", "terrain", "even"] as const) {
    const scene = scenes[name]();
    for (const text of aliasLiterals[name]) {
      const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
      assert.ok(rejected(inClimax), `climax (${name}): ${text}`);
      assert.match(inClimax.retryMessages[0]!, RESERVED, `climax (${name}): ${text}`);
      const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
      assert.ok(rejected(inBeat), `beat (${name}): ${text}`);
      assert.match(inBeat.retryMessages[0]!, RESERVED, `beat (${name}): ${text}`);
    }
  }
});

test("every current animal: its name and its aliases are an object of a modal beat/defeat; a possessive is not", () => {
  const pairs: Array<[string, string[]]> = [
    ["Lion", ["lion", "lioness"]], ["Grizzly bear", ["grizzly bear", "bear", "grizzly"]],
    ["Saltwater crocodile", ["saltwater crocodile", "crocodile", "croc", "saltwater croc", "saltie"]], ["Gorilla", ["gorilla", "silverback", "ape"]],
    ["Hippopotamus", ["hippopotamus", "hippo"]], ["Great white shark", ["great white shark", "shark", "great white"]],
    ["Rhinoceros", ["rhinoceros", "rhino"]], ["Tiger", ["tiger"]], ["Polar bear", ["polar bear", "bear"]],
    ["African bush elephant", ["african bush elephant", "bush elephant", "elephant"]], ["Orca", ["orca", "killer whale", "whale"]],
    ["Komodo dragon", ["komodo dragon", "komodo", "dragon"]],
    // Roster batch 1: the full name and the short form narration uses (owner approved the short forms on 2026-12-29).
    ["Spotted hyena", ["spotted hyena", "hyena"]], ["Pantanal jaguar", ["pantanal jaguar", "jaguar"]],
    ["Gray wolf", ["gray wolf", "wolf"]], ["American plains bison", ["american plains bison", "bison"]],
  ];
  assert.deepEqual(pairs.map(([name]) => name).sort(), animals.map(a => a.name).sort(), "every roster animal is covered");
  for (const [name, spellings] of pairs) {
    const other = name === "Lion" ? "Tiger" : "Lion";
    const check = (text: string) => reservedVerdictChecks([beat(text)], "x", "favored", [other, name]).length > 0;
    for (const spelling of spellings) {
      for (const text of [`The ${other} will beat the ${spelling}.`, `The ${other} should defeat the ${spelling}!`, `The ${other} would have beaten the ${spelling}`,
        `The ${other} will beat ${spelling.toUpperCase()}.`]) assert.equal(check(text), true, text);
      for (const text of [`The ${other} will beat the ${spelling}'s tail aside.`, `The ${other} will beat the ${spelling}’s tail aside.`,
        `The ${other} will beat the ${spelling}' jaws aside.`, `The ${other} will beat the ${spelling}’ jaws aside.`]) assert.equal(check(text), false, text);
    }
  }
});

test("the alias map covers everything the legacy non-finish checker knows (it is not exported, so read from its source)", () => {
  const source = fs.readFileSync(new URL("./narration-non-finish.ts", import.meta.url), "utf8");
  const block = /const aliases: Record<string, string\[\]> = \{([^}]*)\}/.exec(source)![1]!;
  const legacy = [...block.matchAll(/(?:"([^"]+)"|(\w+)):\s*\[([^\]]*)\]/g)].map(m => [m[1] ?? m[2]!, [...m[3]!.matchAll(/"([^"]+)"/g)].map(x => x[1]!)] as const);
  assert.ok(legacy.length >= 5, "found the legacy map");
  for (const [name, list] of legacy) for (const alias of list) assert.ok(animalAliases[name]?.includes(alias), `${name}: ${alias}`);
});

test("a name ending in punctuation still matches as an object, and a possessive of it does not", () => {
  const names = ["Lion (adult)", "Hippopotamus"];
  const check = (text: string) => reservedVerdictChecks([beat(text)], "x", "favored", names).length > 0;
  assert.equal(check("The Hippopotamus will beat the Lion (adult)."), true);
  assert.equal(check("The Hippopotamus will beat the Lion (adult) now."), true);
  assert.equal(check("The Hippopotamus will beat the Lion (adult)'s paws aside."), false);
});

// Words between the modal and the verb: up to five, commas allowed between them, never across a full stop, semicolon or colon.
const gapClaims: Array<[number, string]> = [
  [3, "The Lion will almost certainly have won."], [4, "The Lion will almost certainly soon have won."], [5, "The Lion will almost certainly very soon have won."],
  [3, "The Lion will very likely have beaten the Hippopotamus."], [4, "The Lion will very likely soon have beaten the Hippopotamus."],
  [5, "The Lion will very likely quite soon have beaten the Hippopotamus."], [3, "The Lion will almost certainly eventually beat the Hippopotamus."],
  [3, "The Hippopotamus will have been thoroughly defeated by the Lion."], [4, "The Hippopotamus will almost certainly have been thoroughly defeated."],
  [5, "The Hippopotamus will almost certainly very soon have been utterly defeated."], [3, "The Lion will almost certainly have prevailed."],
  [4, "The Lion will almost certainly soon have prevailed."], [5, "The Lion will almost certainly very soon have prevailed."],
  [3, "The Lion would very probably go on to win."], [5, "The Lion should almost certainly very soon be winning."],
  [3, "The Lion will, almost certainly, have won."], [3, "The Lion is very likely to eventually win."], [5, "The Lion is almost certainly expected to eventually prevail."],
];

test("up to five words between the modal and the result verb are still a result claim (unit)", () => {
  for (const [, text] of gapClaims) assert.equal(flagged(text), true, text);
});

test("three-to-five-word gaps are rejected as a beat and as a climax on every outcome (end to end)", async () => {
  for (const name of ["clear", "terrain", "even"] as const) {
    const scene = scenes[name]();
    const swap = (text: string) => text.replaceAll("Hippopotamus", scene.a.name).replaceAll("Lion", scene.b.name);
    for (const [, claim] of gapClaims) {
      const text = swap(claim);
      const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
      assert.ok(rejected(inClimax), `climax (${name}): ${text}`);
      assert.match(inClimax.retryMessages[0]!, RESERVED, `climax (${name}): ${text}`);
      const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
      assert.ok(rejected(inBeat), `beat (${name}): ${text}`);
      assert.match(inBeat.retryMessages[0]!, RESERVED, `beat (${name}): ${text}`);
    }
  }
});

test("the longer gap keeps the action controls passing, stops at a clause break, and stays bounded and fast", () => {
  for (const text of [
    "The Lion will slowly circle the Hippopotamus then beat the water with its paws.", "The Lion will turn and beat the Hippopotamus's flank aside.",
    "The Lion will quickly spin around and face the prevailing winds.", "The Lion will slowly turn to face the prevailing wind.",
    "The Lion will wait, and then the Hippopotamus will move.", "The Lion will circle; the Hippopotamus gains ground.",
    "The Lion should beat a retreat toward the bank.", "The Lion will beat the water with its paws.",
  ]) assert.equal(flagged(text), false, text);
  // A full stop, semicolon or colon between the modal and the verb ends the clause (a comma does not: "will, almost certainly, have won").
  for (const text of ["The Lion will wait. Very soon the Hippopotamus have won ground nearby.", "The Lion will circle; the Hippopotamus have almost certainly very soon won.",
    "The Lion will wait: the Hippopotamus have almost certainly very soon won."]) assert.equal(flagged(text), false, text);
  // Bounded by design: a seventh word is out of reach (a known limit, in METHODOLOGY).
  assert.equal(flagged("The Lion will almost certainly very soon now again have won."), false);
  // No catastrophic backtracking on a long beat of repeated modals and words.
  const hostile = `The Lion ${"will almost certainly very soon now again ".repeat(400)}sleep.`;
  const started = performance.now();
  assert.equal(flagged(hostile), false);
  assert.ok(performance.now() - started < 500, `took ${performance.now() - started} ms`);
});

// ---- Round 8: the even-climax exemption covers the forms main accepts; the prompt's own instructions avoid reserved words ----
// On an even result, main accepts these climaxes; round 7 rejected them.
const evenForms = [
  "ending the clash with no clear winner",
  "ending the clash with no outright winner",
  "ending the clash with no single winner",
  "ending the clash without a clear winner",
  "ending the clash without any winner",
  "ending the clash with no declared winner",
  "ending the clash with no winner",
  "ending the clash without a winner",
  "and there is no clear winner",
  "and neither declared the winner",
  "and neither is declared the winner",
  "and neither animal is declared the winner",
];

test("the widened even-climax forms pass in the climax of an even outcome only (end to end)", async () => {
  const even = scenes.even();
  for (const form of evenForms) {
    const text = `The Gorilla and the Grizzly bear break apart, ${form}.`;
    const r = await narrate(even.result, even.a, even.b, even.environment, [{ climax: text }]);
    assert.equal(r.error, null, `even climax: ${text}: ${String(r.error)}`);
    assert.equal(r.calls, 1, `even climax: ${text}`);
    // The same wording as an ordinary beat of an even result, and on scored and terrain-gated results, is rejected.
    const inBeat = await narrate(even.result, even.a, even.b, even.environment, [{ climax: validClimax(even), beat: text }]);
    assert.ok(rejected(inBeat), `even beat: ${text}`);
    assert.match(inBeat.retryMessages[0]!, RESERVED, `even beat: ${text}`);
    for (const name of ["clear", "terrain"] as const) {
      const scene = scenes[name]();
      const climax = `The ${scene.a.name} and the ${scene.b.name} break apart, ${form}.`;
      const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax }]);
      assert.ok(rejected(inClimax), `${name} climax: ${climax}`);
      assert.match(inClimax.retryMessages[0]!, RESERVED, `${name} climax: ${climax}`);
    }
  }
});

test("a winner claim elsewhere in an even climax is still rejected, whatever exempt wording is beside it (end to end)", async () => {
  const even = scenes.even();
  for (const text of [
    "The Gorilla is no winner.", "The Gorilla is not no winner.", "The Gorilla is  no winner.", "The Gorilla ends the clash with a winner.",
    "The Gorilla ends the clash with a clear winner.", "The Gorilla and the Grizzly bear break apart, with no clear winner, yet the Gorilla is the winner.",
    "The Gorilla and the Grizzly bear break apart and neither declared the winner, but the Gorilla is the victor.",
    "The Gorilla is a clear winner.", "The Gorilla and the Grizzly bear break apart, with no clear winner, and the Gorilla is favored.",
    "The Gorilla and the Grizzly bear break apart, neither is the winner.",
  ]) {
    const r = await narrate(even.result, even.a, even.b, even.environment, [{ climax: text }]);
    assert.ok(rejected(r), text);
    assert.match(r.retryMessages[0]!, RESERVED, text);
  }
});

test("prompt instructions avoid the reserved words, so the model is not primed to repeat them", async () => {
  // The one allowed exception is the prohibition itself, which has to name what is forbidden.
  const prohibition = /^The server announces the verdict after your narration/;
  for (const name of ["clear", "terrain", "even"] as const) {
    const scene = scenes[name]();
    const r = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene) }]);
    const user = JSON.parse(r.userPrompt) as { climax_requirements: string };
    const sentences = [...r.systemPrompt.split(/(?<=[.!?])\s+(?=[A-Z])/), user.climax_requirements].filter(s => !prohibition.test(s));
    assert.ok(sentences.length > 20, "the prompt was split into its instruction sentences");
    const offending = sentences.flatMap(sentence =>
      reservedVerdictChecks([beat(sentence)], "x", "favored", [scene.a.name, scene.b.name]).map(c => `${sentence} -> ${c.issues![0]!.message}`));
    assert.deepEqual(offending, [], `${name}: reserved words in the instructions`);
  }
});

test("the reworded instructions keep their meaning: the outcome-named animal and the other animal", async () => {
  const scene = scenes.clear();
  const r = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene) }]);
  const p = r.systemPrompt;
  for (const phrase of [
    "The animal the outcome names may gain ground, push, drive back, or press its opponent",
    "The animal the outcome names never escapes: it drives the other animal off or holds its ground",
    "only the other animal escapes hurt", "what the animal the outcome names physically does", "Name both animals when the outcome names one",
    "Follow the supplied outcome, not a different one", "Do not explain the outcome", "For even, neither animal may decisively win the fight. Temporary gains and reversals are allowed.",
  ]) assert.ok(p.includes(phrase), phrase);
});

// ---- Round 7: adjectival "prevailing" before a noun, and "likely/bound/expected to beat/defeat" needs an animal object ----
// Both texts below pass on main (7a18547) and on round 5; round 6 wrongly rejected them.

const roundSevenPasses: Array<[keyof typeof scenes, string]> = [
  ["clear", "The Hippopotamus will be swimming against prevailing currents."],
  ["terrain", "The Lion will be swimming against prevailing currents."],
  ["clear", "The Hippopotamus is likely to turn and then beat a retreat."],
  ["terrain", "The Lion is likely to turn and then beat a retreat."],
  ["clear", "The Hippopotamus is expected to beat the water with its paws."],
  ["clear", "The Hippopotamus is bound to beat the Lion's tail aside."],
];

test("adjectival 'prevailing' before a noun, and likely/expected to beat an object that is not an animal, pass (end to end)", async () => {
  for (const [name, text] of roundSevenPasses) {
    const scene = scenes[name]();
    const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
    assert.equal(inClimax.error, null, `climax (${name}): ${text}: ${String(inClimax.error)}`);
    assert.equal(inClimax.calls, 1, `climax (${name}): ${text}`);
    const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
    assert.equal(inBeat.error, null, `beat (${name}): ${text}: ${String(inBeat.error)}`);
    assert.equal(inBeat.calls, 1, `beat (${name}): ${text}`);
  }
});

test("'prevailing' before winds, currents, tide, conditions, weather and the like is weather; with no noun it is still reserved", () => {
  for (const noun of ["winds", "wind", "currents", "current", "tide", "tides", "conditions", "weather", "breeze", "swell"]) {
    for (const text of [`The Lion will be swimming against prevailing ${noun}.`, `The Lion will have been fighting prevailing ${noun}.`]) {
      assert.equal(flagged(text), false, text);
    }
  }
  for (const text of [
    "The Lion will be prevailing.", "The Lion will be prevailing over the Hippopotamus.", "The Lion will have been prevailing.", "The Lion is probably prevailing.",
    "The Lion will be prevailing against the current.", "The Lion will be swimming and prevailing.", "The Lion will be prevailing, windless.",
  ]) assert.equal(flagged(text), true, text);
});

test("likely, bound or expected to beat/defeat counts only with an animal object (name, alias, or its/the opponent, rival, foe)", () => {
  const check = (text: string) => reservedVerdictChecks([beat(text)], "x", "favored", ["Hippopotamus", "Lion"]).length > 0;
  for (const text of [
    "The Lion is likely to beat the Hippopotamus.", "The Lion is likely to beat the hippo.", "The Lion is expected to defeat its opponent.",
    "The Lion is bound to beat the rival.", "The Lion is likely to very soon quite easily beat the Hippopotamus.", "The Lion is expected to defeat the foe.",
    "The Hippopotamus is likely to win.", "The Hippopotamus is expected to prevail.", "The Lion is likely to, almost certainly, beat the lion.",
  ]) assert.equal(check(text), true, text);
  for (const text of [
    "The Lion is likely to turn and then beat a retreat.", "The Lion is expected to beat the water with its paws.", "The Lion is bound to beat a path through the reeds.",
    "The Lion is likely to beat the Hippopotamus's jaws aside.", "The Lion is likely to beat the hippo's tail aside.", "The Lion is likely to lunge.",
    "The Lion is expected to beat back the spray.",
  ]) assert.equal(check(text), false, text);
});

test("a documented false positive: a modal beat aimed at an animal's short form in a race to a place is rejected", () => {
  // "The Orca should beat the shark to the surface" is rejected because "shark" is an alias (METHODOLOGY, known limits).
  assert.equal(reservedVerdictChecks([beat("The Orca should beat the shark to the surface.")], "x", "favored", ["Orca", "Great white shark"]).length > 0, true);
  // The other direction of the same limit: a pronoun object is not an animal name, so "is likely to beat it" now passes (round 7 changed
  // this on purpose; before, any "likely to beat/defeat" was reserved). The same limit already applied after a modal.
  for (const text of ["The Lion is likely to beat it.", "The Lion is expected to defeat it.", "The Lion will beat it."]) {
    assert.equal(reservedVerdictChecks([beat(text)], "x", "favored", ["Hippopotamus", "Lion"]).length, 0, text);
  }
});

// ---- 3. The reserved-vocabulary check itself ----

const beat = (text: string): Beat => ({ text, action: "approach", animal: "Hippopotamus", facts_used: [] });
const flagged = (text: string, asClimax = false, kind: "favored" | "even" | "no_engagement" = "favored") =>
  reservedVerdictChecks(asClimax ? [] : [beat(text)], asClimax ? text : "The Hippopotamus approaches.", kind, ["Hippopotamus", "Lion"]).length > 0;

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
    "The Lion is narrowly favored below the 1.2 threshold.",
    "The Lion will win.", "The Lion would win.", "The Lion should win the clash.", "The Lion will probably win.", "The Lion will surely prevail.",
    "The Lion stands victoriously over it.", "The Lion has a chance to defeat it.", "The Lion has little chance of defeating it.",
    "A high likelihood of winning.", "The likelihood of the Lion prevailing is high.", "The Lion is likely to beat the Hippopotamus.", "The Lion is expected to defeat its opponent.",
    "The verdict is clear.", "It is too close to call.", "The Hippopotamus comes out on top.", "The Hippopotamus came out on top.",
    "The smart money is on the Lion.", "The Hippopotamus has the edge over the Lion.", "Both animals have the edge.",
  ]) {
    assert.equal(flagged(text), true, `beat: ${text}`);
    assert.equal(flagged(text, true), true, `climax: ${text}`);
  }
});

test("'at odds with' is exempt everywhere; 'with no winner' and 'without a winner' only in the climax of an even outcome", () => {
  for (const kind of ["favored", "even", "no_engagement"] as const) {
    for (const text of ["The Lion moves at odds with the beat of the steps.", "The Hippopotamus is At Odds   With the current."]) {
      assert.equal(flagged(text, false, kind), false, `${kind} beat: ${text}`);
      assert.equal(flagged(text, true, kind), false, `${kind} climax: ${text}`);
    }
  }
  const fixed = ["The standoff ends with no winner.", "The standoff ends without a winner.", "Both animals break apart with no winner.",
    "The standoff ends with  no winner.", "The standoff ends without\na winner.", "The standoff ends WITHOUT A WINNER."];
  for (const text of fixed) {
    assert.equal(flagged(text, true, "even"), false, `even climax: ${text}`);
    assert.equal(flagged(text, false, "even"), true, `even beat: ${text}`);
    for (const kind of ["favored", "no_engagement"] as const) {
      assert.equal(flagged(text, true, kind), true, `${kind} climax: ${text}`);
      assert.equal(flagged(text, false, kind), true, `${kind} beat: ${text}`);
    }
  }
  // Only the two corpus forms, whatever the outcome: a copula, a double negative or other wording is a verdict.
  for (const text of ["The Lion is no winner.", "The Lion is  no winner.", "The Lion is not no winner.", "The Lion ends as no winner.",
    "There is no winner.", "No winner emerges.", "The bout has no winner.", "Neither is a winner."]) {
    for (const kind of ["favored", "even"] as const) assert.equal(flagged(text, true, kind), true, `${kind} climax: ${text}`);
  }
  // The exemption removes only the fixed phrase; the same sentence with a real verdict word is still rejected.
  for (const text of [
    "The Lion is at odds with the Hippopotamus, and the odds are long.", "The standoff ends with no winner, yet the Hippopotamus is the winner.",
    "The standoff ends without a winner, and the Lion is favored.",
  ]) for (const kind of ["favored", "even"] as const) assert.equal(flagged(text, true, kind), true, `${kind}: ${text}`);
});

// Round 4: the two phrases across every outcome, as a beat and as the climax, through the real narrator.
const evenPhrases = ["the standoff ends without a winner", "the standoff ends with no winner"];
test("'without a winner' and 'with no winner' pass only in the climax of an even outcome (end to end)", async () => {
  for (const phrase of evenPhrases) {
    for (const name of ["clear", "terrain", "even"] as const) {
      const scene = scenes[name]();
      const [x, y] = [scene.a.name, scene.b.name];
      const text = `The ${x} and the ${y} break apart, each holding its ground, and ${phrase}.`;
      const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
      if (name === "even") {
        assert.equal(inClimax.error, null, `even climax: ${text}: ${String(inClimax.error)}`);
        assert.equal(inClimax.calls, 1, `even climax: ${text}`);
      } else {
        assert.ok(rejected(inClimax), `${name} climax: ${text}`);
        assert.match(inClimax.retryMessages[0]!, RESERVED, `${name} climax: ${text}`);
      }
      const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
      assert.ok(rejected(inBeat), `${name} beat: ${text}`);
      assert.match(inBeat.retryMessages[0]!, RESERVED, `${name} beat: ${text}`);
    }
  }
});

test("the double negative and the double-space copula are still rejected in an even climax (end to end)", async () => {
  const scene = scenes.even();
  for (const text of ["The Gorilla is not no winner.", "The Gorilla is  no winner.", "The Gorilla and the Grizzly bear break apart, and the Gorilla is no winner."]) {
    const r = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
    assert.ok(rejected(r), text);
    assert.match(r.retryMessages[0]!, RESERVED, text);
  }
  // Extra whitespace inside the fixed phrase does not defeat it.
  const spaced = await narrate(scene.result, scene.a, scene.b, scene.environment,
    [{ climax: "The Gorilla and the Grizzly bear break apart, neither giving ground, and the standoff ends  with   no winner." }]);
  assert.equal(spaced.error, null, String(spaced.error));
});

test("real accepted even climaxes recorded in docs/evals (eval runs of 2026-11-08 and 2026-11-18) are still accepted", () => {
  // These shipped as model-written climaxes. The list was narrowed (the win family left out, "no winner" and "without a winner"
  // exempt) precisely so that this wording keeps working.
  for (const text of [
    "Both the Gorilla and the Lion break off apart, neither giving ground, and the standoff ends without a winner.",
    "The Tiger and the Lion break apart on the land, each holding its ground, and neither animal wins the clash.",
    "Both Saltwater crocodiles break apart in the shallows, neither giving ground, and the standoff ends without a winner.",
    "The Gorilla and the Lion both break off and pull apart, neither giving ground, as the standoff ends with no winner.",
  ]) assert.equal(flagged(text, true, "even"), false, text);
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
    "The Lion crosses the threshold of the shallows.", "The Lion is expected to lunge.", "The Lion likely sidesteps.",
    "The Hippopotamus edges closer along the water's edge.", "The Lion bounds to the edge of the bank.", "The Lion will brace for the charge.",
  ]) assert.equal(flagged(text), false, text);
});

test("each finding names the beat or the climax it is in, and the word that was found", () => {
  const beats: Beat[] = [beat("The Hippopotamus approaches."), beat("The Lion is a clear favorite."), beat("The Lion has long odds.")];
  const found = reservedVerdictChecks(beats, "The Hippopotamus is the winner.", "favored", ["Hippopotamus", "Lion"]);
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
  assert.match(r.systemPrompt, /must never state a verdict or use verdict words/);
  assert.match(r.systemPrompt, /describe the action only, and the climax still follows the outcome choreography below/);
  // The old wording told the model never to "imply who wins", which the climax (it shows the winner finishing) contradicts.
  assert.doesNotMatch(r.systemPrompt, /never say or imply who wins/);
});

// ---- Roster batch 1: short forms for the four new animals ("the wolf", "the bison") ----
// Owner approved on 2026-12-29: hyena, jaguar, wolf and bison join the alias map, so "will beat the wolf" is a result claim like "will beat the hippo".

const batchAliases = [["Spotted hyena", "hyena"], ["Pantanal jaguar", "jaguar"], ["Gray wolf", "wolf"], ["American plains bison", "bison"]] as const;
/** Each new animal against the Lion on land in a forced fight (a favored result either way). */
const batchScene = (name: string): Scene => {
  const a = find(name);
  const result = scoreMatchup(a, lion, { ...arena, environment: "land" });
  return { result, a, b: lion, environment: "land", favored: result.outcome.kind === "favored" ? result.outcome.animal : null };
};

test("a short form of a new animal as the object of a modal beat/defeat is rejected, as a beat and as the climax (end to end)", async () => {
  for (const [name, alias] of batchAliases) {
    const scene = batchScene(name);
    assert.notEqual(scene.favored, null, name);
    for (const text of [
      `The Lion will beat the ${alias}.`, `the lion will beat the ${alias}`, `The Lion should defeat the ${alias}!`,
      `The ${alias[0]!.toUpperCase()}${alias.slice(1)} will have beaten the Lion.`, `The Lion is likely to beat the ${alias}.`,
    ]) {
      const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
      assert.ok(rejected(inClimax), `climax (${name}): ${text}`);
      assert.match(inClimax.retryMessages[0]!, RESERVED, `climax (${name}): ${text}`);
      const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
      assert.ok(rejected(inBeat), `beat (${name}): ${text}`);
      assert.match(inBeat.retryMessages[0]!, RESERVED, `beat (${name}): ${text}`);
    }
  }
});

test("the new short forms treat plurals, derived words and possessives exactly as the existing short forms do", () => {
  const hit = (names: string[], text: string) => reservedVerdictChecks([beat(text)], "x", "favored", names).length > 0;
  const forms = (alias: string) => [
    `The Lion will beat the ${alias}.`, `The Lion will beat the ${alias}s.`, `The Lion will beat the ${alias}es.`, `The Lion will beat the ${alias}ed.`,
    `The Lion will beat the ${alias}'s flank aside.`, `The Lion will beat the ${alias}’s flank aside.`, `The Lion will beat the ${alias}' flank aside.`,
    `The Lion will beat the ${alias}-like growl aside.`, `The Lion will beat the ${alias}, then circle.`, `The Lion will beat ${alias.toUpperCase()}.`,
  ];
  // The same ten sentence shapes, for an old short form and each new one: every shape must give the same answer.
  const old = forms("hippo").map(text => hit(["Hippopotamus", "Lion"], text));
  assert.deepEqual(old.slice(0, 2), [true, false], "the convention: the word must end at a word break");
  for (const [name, alias] of batchAliases) {
    assert.deepEqual(forms(alias).map(text => hit([name, "Lion"], text)), old, `${name} / ${alias}`);
  }
  // Irregular forms the existing short forms never matched either: "wolves", "wolfhound", "wolfing".
  for (const text of ["The Lion will beat the wolves.", "The Lion will beat the wolfhound.", "The Lion will beat the hyenas.", "The Lion will beat the jaguars."]) {
    assert.equal(hit(["Gray wolf", "Lion"], text) || hit(["Spotted hyena", "Lion"], text) || hit(["Pantanal jaguar", "Lion"], text), false, text);
  }
});

test("the new short forms do not flag ordinary action text, and only count for a matchup that names the animal", () => {
  const hit = (names: string[], text: string) => reservedVerdictChecks([beat(text)], "The Lion drives the wolf off.", "favored", names).length > 0;
  for (const [name, alias] of batchAliases) {
    for (const text of [
      `The ${alias} should beat a retreat toward the treeline.`, `The ${alias} will beat the snow from its coat.`,
      `The Lion will beat the ${alias}'s flank aside.`, `The Lion will beat the water with its paws while the ${alias} circles.`,
      `The ${alias} will beat the dust off its flank.`, `The Lion wolfed down the scraps beside the ${alias}.`, "The Lion will wolf down the scraps.",
      `The ${alias} comes out on top of the ridge.`, `The ${alias} probably faces prevailing winds.`,
    ]) assert.equal(hit([name, "Lion"], text), false, text);
    // Not this matchup's animal: a short form counts only when its animal is one of the two.
    assert.equal(hit(["Tiger", "Lion"], `The Lion will beat the ${alias}.`), false, `${alias} in a Tiger/Lion matchup`);
    assert.equal(hit([name, "Lion"], `The Lion will beat the ${alias}.`), true, `${alias} in its own matchup`);
  }
});

test("a documented false positive of the new short forms: a modal beat that means 'drive back' is rejected, as a beat and as a climax", () => {
  // Same accepted class as "should beat the shark to the surface" (METHODOLOGY, known limits): the check does not read what the sentence means,
  // only that a modal beat/defeat is followed by an animal's name or short form. This pins the current behavior; no pattern was changed.
  for (const [name, alias] of batchAliases) {
    const names = [name, "Lion"];
    const text = `The Lion will beat the ${alias} back with its paws.`;
    assert.equal(reservedVerdictChecks([beat(text)], "x", "favored", names).length > 0, true, `beat: ${text}`);
    assert.equal(reservedVerdictChecks([], text, "favored", names).length > 0, true, `climax: ${text}`);
    // Only the animal as the object counts: the same words about a thing pass.
    assert.equal(reservedVerdictChecks([beat("The Lion will beat the dust back with its paws.")], "x", "favored", names).length, 0);
  }
});

// ---- Roster batch 1: partial names "grey wolf", "american bison", "plains bison" (owner approved 2026-12-29) ----
// "timber wolf" and "buffalo" stay out on purpose (documented known limits in METHODOLOGY).

const partialNames = [["Gray wolf", "grey wolf"], ["American plains bison", "american bison"], ["American plains bison", "plains bison"]] as const;

test("a partial name of a new animal as the object of a modal beat/defeat is rejected, as a beat and as a climax (end to end)", async () => {
  for (const [name, alias] of partialNames) {
    const scene = batchScene(name);
    assert.notEqual(scene.favored, null, name);
    const cap = alias.replace(/\b\w/g, c => c.toUpperCase());
    for (const text of [
      `The Lion will beat the ${alias}.`, `the lion will beat the ${alias}`, `The Lion should defeat the ${alias}!`,
      `The ${cap} will have beaten the Lion.`, `The Lion is likely to beat the ${alias}.`, `The Lion will beat the ${cap}.`,
    ]) {
      const inClimax = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: text }]);
      assert.ok(rejected(inClimax), `climax (${name}): ${text}`);
      assert.match(inClimax.retryMessages[0]!, RESERVED, `climax (${name}): ${text}`);
      const inBeat = await narrate(scene.result, scene.a, scene.b, scene.environment, [{ climax: validClimax(scene), beat: text }]);
      assert.ok(rejected(inBeat), `beat (${name}): ${text}`);
      assert.match(inBeat.retryMessages[0]!, RESERVED, `beat (${name}): ${text}`);
    }
  }
});

test("the partial names handle plurals, possessives and ordinary action text like the other short forms; timber wolf and buffalo are still not recognized", () => {
  const hit = (names: string[], text: string) => reservedVerdictChecks([beat(text)], "x", "favored", names).length > 0;
  const shapes = [
    (a: string) => `The Lion will beat the ${a}s.`, (a: string) => `The Lion will beat the ${a}'s flank aside.`,
    (a: string) => `The Lion will beat the ${a}’s flank aside.`, (a: string) => `The Lion will beat the ${a}' flank aside.`,
    (a: string) => `The Lion will beat the ${a}, then circle.`,
  ];
  for (const [name, alias] of partialNames) {
    const names = [name, "Lion"];
    // Same answer as the existing short form "hippo" for the same sentence shape.
    for (const shape of shapes) assert.equal(hit(names, shape(alias)), hit(["Hippopotamus", "Lion"], shape("hippo")), shape(alias));
    for (const text of [
      `The ${alias} herd crosses the flats.`, `The Lion circles the ${alias}.`, `The ${alias} lowers its head and the Lion backs away.`,
      `The Lion watches the ${alias}'s tail.`, `The ${alias} will brace for the charge.`, `The Lion will beat the dust from its mane while the ${alias} waits.`,
    ]) assert.equal(hit(names, text), false, text);
    // An alias counts only in its own matchup.
    assert.equal(hit(["Tiger", "Lion"], `The Lion will beat the ${alias}.`), false, alias);
  }
  for (const text of ["The Lion will beat the timber wolf.", "The Lion will beat the buffalo.", "The Lion will beat the Timber Wolf."]) {
    assert.equal(hit(["Gray wolf", "American plains bison", "Lion"], text), false, text);
  }
});
