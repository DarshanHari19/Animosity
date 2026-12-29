import assert from "node:assert/strict";
import { test } from "node:test";
import { animals } from "./animals";
import { FightError } from "./errors";
import { animalAliases, namesAndAliases } from "./narration-animal-aliases";
import { climaxChecks } from "./narration-climax";
import { narrationTextChecks } from "./narration-text-checks";
import { narrateMatchup } from "./narrator";
import { scoreMatchup } from "./engine";
import type { Animal } from "./schemas";
import { fixtureBeats, fixtureClimax, fixtureResult } from "./test-helpers";

// A short name already on the alias list ("the hippo", "the croc") has to count as the animal in the wrong-winner checks of
// beats (narration-text-checks.ts) and of the climax (narration-climax.ts), exactly as the full name does. Before this fix
// "The hippo wins." passed in both while "Hippopotamus wins." was rejected. These tests read the alias list, so they cover
// whatever is on it: animals added to the roster later are covered without editing this file.

const find = (name: string) => animals.find(a => a.name === name)!;
const hippo = find("Hippopotamus"), lion = find("Lion"), shark = find("Great white shark");
const grizzly = find("Grizzly bear"), polar = find("Polar bear");
const pairs = animals.flatMap(a => animals.filter(b => b !== a).map((b): [Animal, Animal] => [a, b]));
const lower = (text: string) => text.toLowerCase();
const shares = (left: Animal, right: Animal, spelling: string) => namesAndAliases(right.name).some(other => lower(other) === lower(spelling))
  && namesAndAliases(left.name).some(other => lower(other) === lower(spelling));

const favoredOf = (animal: Animal) => fixtureResult({ kind: "favored", animal: animal.name });
const evenResult = fixtureResult({ kind: "even" });

/** Does the beat check reject this text? `favored` is the animal the outcome names (null: an even outcome). */
function beatRejected(text: string, favored: Animal | null, a: Animal, b: Animal): boolean {
  const beat = { ...fixtureBeats(a, a.name)[0]!, text, facts_used: ["Test-only evidence"] };
  return narrationTextChecks([beat], favored ? favoredOf(favored) : evenResult, a, b).length > 0;
}
/** Does the climax check reject this text? */
function climaxRejected(text: string, favored: Animal | null, a: Animal, b: Animal): boolean {
  return climaxChecks(text, favored ? favoredOf(favored) : evenResult, a, b, "forced_fight", "land").length > 0;
}

// ---- The reported bug, in the form it was found: the Lion is favored, the Hippopotamus is named by its short name ----

test("Lion favored over the Hippopotamus: 'The hippo wins.' and 'The hippo defeats the Lion.' are rejected in beats and the climax", () => {
  for (const text of ["The hippo wins.", "The hippo defeats the Lion.", "The Hippopotamus wins.", "The Hippopotamus defeats the Lion."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), true, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), true, `climax: ${text}`);
  }
  for (const text of ["The Lion wins.", "The lioness wins.", "The Lion defeats the hippo.", "The lioness defeats the Hippopotamus."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), false, `climax: ${text}`);
  }
});

test("the short name of an unfavored animal cannot be the subject of a win, whatever animals and short names are on the list", () => {
  const checked = new Set<string>();
  for (const [favored, other] of pairs) {
    for (const spelling of namesAndAliases(other.name)) {
      if (shares(other, favored, spelling)) continue; // a name both animals answer to is covered by its own test below
      checked.add(spelling);
      for (const text of [
        `The ${spelling} wins.`, `The ${spelling} defeats the ${favored.name}.`, `The ${spelling} emerges victorious.`,
        `The winner is ${spelling}.`, `Victory goes to ${spelling}.`, `THE ${spelling.toUpperCase()} WINS.`,
      ]) assert.equal(beatRejected(text, favored, favored, other), true, `beat ${favored.name} favored: ${text}`);
      for (const text of [
        `The ${spelling} wins.`, `The ${spelling} defeats the ${favored.name}.`, `The ${spelling} drives the ${favored.name} off.`,
        `The ${spelling} overpowers the ${favored.name}.`, `The ${spelling} pins the ${favored.name}.`, `The winner is ${spelling}.`,
      ]) assert.equal(climaxRejected(text, favored, other, favored), true, `climax ${favored.name} favored: ${text}`);
    }
  }
  // The tests above must really have exercised the short names, not just the full names.
  for (const [name, list] of Object.entries(animalAliases)) {
    if (!animals.some(a => a.name === name)) continue;
    for (const alias of list) assert.ok(checked.has(alias), `alias "${alias}" of ${name} was exercised`);
  }
});

test("a favored animal may still be named by its name or any short name as the subject of a win", () => {
  for (const [favored, other] of pairs) {
    for (const spelling of namesAndAliases(favored.name)) {
      for (const text of [`The ${spelling} wins.`, `The ${spelling} defeats the ${other.name}.`, `The ${spelling} emerges victorious.`]) {
        assert.equal(beatRejected(text, favored, favored, other), false, `beat ${favored.name} favored: ${text}`);
      }
      for (const text of [`The ${spelling} wins.`, `The ${spelling} drives the ${other.name} off.`, `The ${spelling} pins the ${other.name}.`]) {
        assert.equal(climaxRejected(text, favored, other, favored), false, `climax ${favored.name} favored: ${text}`);
      }
    }
  }
});

// ---- Same rule, wider names: the short form behaves exactly as the full name does, in everything else too ----

const templates = [
  "The {S} lunges at the {O}.", "The {S} rolls.", "The {S} wins the race to the bank.", "The {S} wins ground.", "The {S} defeats the {O}.",
  "The {S}'s jaws close.", "The {S}’s jaws close.", "The {S}s circle.", "The {S} beats its chest.", "The {S} beats the {O} to the bank.",
  "The {S} is not the winner.", "The {S} never wins.", "Neither the {S} nor the {O} wins.", "The winner is {S}.", "The {S} is favored.",
  "The {S} drives the {O} off.", "The {S} drives the {O} back.", "The {S} overpowers the {O}.", "The {S} pins the {O}.", "The {S} charges, and the {O} wins.",
  "The {S} and the {O} break apart.", "The {O} wins the {S}'s respect.", "The {S} emerges as the clear winner.", "Winner: {S}.",
];
const fill = (template: string, subject: string, other: string) => template.replaceAll("{S}", subject).replaceAll("{O}", other);

test("a short name behaves exactly as its full name in every sentence shape, for every outcome (beats and climax)", () => {
  let compared = 0;
  for (const [x, y] of pairs) {
    for (const outcome of [x, y, null] as const) {
      for (const template of templates) {
        for (const spelling of namesAndAliases(y.name).slice(1)) {
          if (shares(y, x, spelling)) continue; // a name both animals answer to: see the shared-name test
          const viaName = fill(template, y.name, x.name), viaAlias = fill(template, spelling, x.name);
          assert.equal(beatRejected(viaAlias, outcome, x, y), beatRejected(viaName, outcome, x, y), `beat ${outcome?.name ?? "even"}: ${viaAlias}`);
          assert.equal(climaxRejected(viaAlias, outcome, x, y), climaxRejected(viaName, outcome, x, y), `climax ${outcome?.name ?? "even"}: ${viaAlias}`);
          compared++;
        }
      }
    }
  }
  assert.ok(compared > 1000, `compared ${compared} sentences`);
});

test("ordinary action text with a short name as the subject passes, as it does with the full name", () => {
  for (const text of ["The hippo lunges at the Lion.", "The hippo lunges.", "The hippo's jaws snap shut.", "The hippo bares its tusks."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), false, `climax: ${text}`);
  }
  const crocodile = find("Saltwater crocodile");
  for (const text of ["The croc rolls.", "The croc lunges from the shallows.", "The saltwater croc thrashes."]) {
    assert.equal(beatRejected(text, lion, crocodile, lion), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, crocodile, lion), false, `climax: ${text}`);
  }
  // "wins the race to the bank" is rejected for the full name today (the pattern is a subject followed by "wins"), so it is for the short name.
  assert.equal(beatRejected("The Hippopotamus wins the race to the bank.", lion, hippo, lion), true);
  assert.equal(beatRejected("The hippo wins the race to the bank.", lion, hippo, lion), true);
  assert.equal(climaxRejected("The hippo wins the race to the bank.", lion, hippo, lion), true);
  // Plurals and possessives are not the animal, for the short name as for the full name.
  for (const text of ["The hippos win.", "The hippos' wins mount.", "The hippo's charge wins ground."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), beatRejected(text.replaceAll("hippo", "Hippopotamus"), lion, hippo, lion), text);
  }
  assert.equal(beatRejected("The hippo's tail wins.", lion, hippo, lion), false);
  // A negated claim is left alone, as it is for the full name.
  for (const text of ["The hippo is not the winner.", "The hippo never wins."]) assert.equal(beatRejected(text, lion, hippo, lion), false, text);
});

test("a short name of an animal that is not in the matchup is not a subject", () => {
  for (const text of ["The shark wins.", "The elephant defeats the Lion.", "The croc wins."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), false, `climax: ${text}`);
  }
  assert.equal(beatRejected("The Great white shark wins.", lion, hippo, lion), false); // the full name is not either
});

test("an even outcome: a short name cannot win in a beat or in the climax; the accepted even climaxes still pass", () => {
  for (const [a, b] of pairs) {
    for (const spelling of namesAndAliases(b.name)) {
      assert.equal(climaxRejected(`The ${spelling} drives the ${a.name} off.`, null, a, b), true, `even climax: ${spelling}`);
      assert.equal(climaxRejected(`The ${spelling} overpowers the ${a.name}.`, null, a, b), true, `even climax: ${spelling}`);
      assert.equal(beatRejected(`The winner is ${spelling}.`, null, a, b), true, `even beat: ${spelling}`);
      assert.equal(beatRejected(`The ${spelling} lunges at the ${a.name}.`, null, a, b), false, `even beat: ${spelling}`);
      assert.equal(climaxRejected(`The ${spelling} and the ${a.name} break apart, neither giving ground.`, null, a, b), false, `even climax: ${spelling}`);
    }
  }
  for (const text of ["Both animals break off, with neither giving ground.", "Neither animal wins.", "The hippo and the Lion break apart, neither giving ground."]) {
    assert.equal(climaxRejected(text, null, hippo, lion), false, text);
  }
  assert.equal(climaxRejected("The hippo drives the Lion off.", null, hippo, lion), true);
  assert.equal(climaxRejected("The Hippopotamus drives the Lion off.", null, hippo, lion), true); // as it always was
});

// ---- A name both animals answer to ("bear" for the Grizzly bear and the Polar bear) ----

test("a short name that both animals answer to never convicts the animal the outcome names", () => {
  // "the polar bear" contains "bear", a short name of the other animal too: that must not make the correct winner a wrong one.
  for (const text of ["The polar bear wins.", "The Polar bear defeats the Grizzly bear.", "The bear wins.", "The polar bear is the winner."]) {
    assert.equal(beatRejected(text, polar, polar, grizzly), false, `beat, Polar bear favored: ${text}`);
    assert.equal(climaxRejected(text, polar, polar, grizzly), false, `climax, Polar bear favored: ${text}`);
  }
  for (const text of ["The grizzly wins.", "The Grizzly bear wins.", "The grizzly bear defeats the Polar bear."]) {
    assert.equal(beatRejected(text, polar, polar, grizzly), true, `beat, Polar bear favored: ${text}`);
    assert.equal(climaxRejected(text, polar, polar, grizzly), true, `climax, Polar bear favored: ${text}`);
  }
  // ... and the other way round.
  for (const text of ["The grizzly wins.", "The Grizzly bear defeats the Polar bear.", "The bear wins."]) {
    assert.equal(beatRejected(text, grizzly, grizzly, polar), false, `beat, Grizzly bear favored: ${text}`);
    assert.equal(climaxRejected(text, grizzly, grizzly, polar), false, `climax, Grizzly bear favored: ${text}`);
  }
  for (const text of ["The Polar bear wins.", "The polar bear defeats the Grizzly bear."]) {
    assert.equal(beatRejected(text, grizzly, grizzly, polar), true, `beat, Grizzly bear favored: ${text}`);
    assert.equal(climaxRejected(text, grizzly, grizzly, polar), true, `climax, Grizzly bear favored: ${text}`);
  }
  // In an even outcome the shared name can be either animal, so a claim made with it is rejected.
  assert.equal(climaxRejected("The bear drives the Lion off.", null, grizzly, lion), true);
  assert.equal(climaxRejected("The bear drives the Polar bear off.", null, grizzly, polar), true);
});

// ---- The alias list is read when the check runs ----

test("a short name added to the list is covered with no other change", () => {
  const aliases = animalAliases[hippo.name]!;
  assert.equal(beatRejected("The river horse wins.", lion, hippo, lion), false);
  aliases.push("river horse");
  try {
    assert.equal(beatRejected("The river horse wins.", lion, hippo, lion), true);
    assert.equal(climaxRejected("The river horse drives the Lion off.", lion, hippo, lion), true);
    assert.equal(beatRejected("The river horse wins.", hippo, hippo, lion), false);
  } finally {
    aliases.pop();
  }
  assert.equal(beatRejected("The river horse wins.", lion, hippo, lion), false);
});

// ---- End to end through the narrator: the model gets one corrective retry, then the narration is rejected ----

const arena = { mode: "forced_fight", encounter: "face_off" } as const;
const scene = scoreMatchup(shark, lion, { ...arena, environment: "land" }); // the Lion is favored, the shark cannot fight on land
const sceneFavored = (scene.outcome as { animal: string }).animal;

async function narrate(attempts: Array<{ climax: string; beat: string }>) {
  let calls = 0;
  const retryMessages: string[] = [];
  try {
    const beats = await narrateMatchup(scene, shark, lion, {
      apiKey: "test-only", reserveProviderCall: () => {}, environment: "land", mode: "forced_fight",
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        if (calls > 0) retryMessages.push(body.messages.at(-1).content);
        const attempt = attempts[Math.min(calls, attempts.length - 1)]!;
        calls++;
        return Response.json({ choices: [{ message: { content: JSON.stringify({
          climax: attempt.climax,
          beats: Array.from({ length: 4 }, () => ({ text: attempt.beat, action: "approach", animal: shark.name, fact_ids: ["E1"] })),
        }) } }] });
      },
    });
    return { beats, error: null as unknown, calls, retryMessages };
  } catch (error) {
    return { beats: null, error, calls, retryMessages };
  }
}
const invalid = (result: { error: unknown }) => result.error instanceof FightError && result.error.code === "INVALID_NARRATION";

test("end to end: a short name stating the wrong winner in a beat or the climax is retried once, then rejected", async () => {
  assert.equal(sceneFavored, "Lion");
  const goodClimax = fixtureClimax("Lion"), goodBeat = `${shark.name} approaches.`;
  for (const bad of ["The shark wins.", "The shark defeats the Lion."]) {
    const inBeat = await narrate([{ climax: goodClimax, beat: bad }]);
    assert.ok(invalid(inBeat), `beat: ${bad}`);
    assert.equal(inBeat.calls, 2);
    assert.match(inBeat.retryMessages[0]!, /text_consistency/);
    const inClimax = await narrate([{ climax: bad, beat: goodBeat }]);
    assert.ok(invalid(inClimax), `climax: ${bad}`);
    assert.equal(inClimax.calls, 2);
    assert.match(inClimax.retryMessages[0]!, /text_consistency/);
    // A first attempt with the short name recovers when the retry is clean.
    const recovered = await narrate([{ climax: goodClimax, beat: bad }, { climax: goodClimax, beat: goodBeat }]);
    assert.equal(recovered.error, null);
    assert.equal(recovered.calls, 2);
  }
  const fine = await narrate([{ climax: goodClimax, beat: "The shark circles and the Lion watches." }]);
  assert.equal(fine.error, null);
  assert.equal(fine.calls, 1);
});
