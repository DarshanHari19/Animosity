import assert from "node:assert/strict";
import { test } from "node:test";
import { animals } from "./animals";
import { FightError } from "./errors";
import { animalAliases, namesAndAliases, withFullName } from "./narration-animal-aliases";
import { climaxChecks } from "./narration-climax";
import { narrationTextChecks } from "./narration-text-checks";
import { narrateMatchup } from "./narrator";
import { scoreMatchup } from "./engine";
import type { Animal } from "./schemas";
import { fixtureBeats, fixtureClimax, fixtureResult } from "./test-helpers";

// A short name already on the alias list ("the hippo", "the great white") has to count as the animal in the two wrong-winner checks:
// the other animal winning in a favored outcome and any named winner in an even one, in beats (narration-text-checks.ts) and in the
// climax (narration-climax.ts), exactly as the full name does. Before this change "The hippo wins." passed the climax check and "The
// great white wins." passed both, while the full names were rejected. (The legacy non-finish check, which keeps its own five short names,
// already rejected "The hippo wins." in an ordinary beat, so the beat examples below that are new use names outside its list.)
// These tests read the alias list, so they cover whatever is on it: animals and short names added later need no edit here.

const find = (name: string) => animals.find(a => a.name === name)!;
const hippo = find("Hippopotamus"), lion = find("Lion"), shark = find("Great white shark"), gorilla = find("Gorilla");
const grizzly = find("Grizzly bear"), polar = find("Polar bear");
const pairs = animals.flatMap(a => animals.filter(b => b !== a).map((b): [Animal, Animal] => [a, b]));
const lower = (text: string) => text.toLowerCase();
/** A spelling both animals answer to ("bear" for the Grizzly bear and the Polar bear). */
const shares = (left: Animal, right: Animal, spelling: string) => [left, right].every(animal =>
  namesAndAliases(animal.name).some(other => lower(other) === lower(spelling)));
/** The short names of an animal, without its full name. */
const shortNames = (animal: Animal) => namesAndAliases(animal.name).slice(1);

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

// ---- The reported bug: the Lion is favored and the other animal is named by a short name ----

test("Lion favored: a short name of the other animal cannot win, in beats and in the climax", () => {
  for (const text of ["The hippo wins.", "The hippo defeats the Lion.", "The Hippopotamus wins.", "The Hippopotamus defeats the Lion."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), true, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), true, `climax: ${text}`);
  }
  // Short names outside the legacy non-finish list: these passed the beat check too.
  for (const text of ["The great white wins.", "The great white defeats the Lion.", "The Great white shark wins."]) {
    assert.equal(beatRejected(text, lion, shark, lion), true, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, shark, lion), true, `climax: ${text}`);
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
      checked.add(spelling); // a name both animals answer to is rejected too (owner decision, see the shared-name tests)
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
  // The loop must really have exercised the short names, not just the full names.
  for (const [name, list] of Object.entries(animalAliases)) {
    if (!animals.some(a => a.name === name)) continue;
    for (const alias of list) assert.ok(checked.has(alias), `alias "${alias}" of ${name} was exercised`);
  }
});

test("a favored animal may still be named by its name or by a short name only it answers to", () => {
  for (const [favored, other] of pairs) {
    for (const spelling of namesAndAliases(favored.name)) {
      if (shares(favored, other, spelling)) continue; // rejected whichever animal is favored, see the shared-name tests
      for (const text of [`The ${spelling} wins.`, `The ${spelling} defeats the ${other.name}.`, `The ${spelling} emerges victorious.`]) {
        assert.equal(beatRejected(text, favored, favored, other), false, `beat ${favored.name} favored: ${text}`);
      }
      for (const text of [`The ${spelling} wins.`, `The ${spelling} drives the ${other.name} off.`, `The ${spelling} pins the ${other.name}.`]) {
        assert.equal(climaxRejected(text, favored, other, favored), false, `climax ${favored.name} favored: ${text}`);
      }
    }
  }
});

// ---- Absolute expectations: what the full name does today (recorded from main), and the short name must do the same ----

// [text with {N} for the unfavored animal, the unfavored animal, rejected as a beat, rejected as the climax]. The Lion is the favored animal.
const table: Array<[string, Animal, boolean, boolean]> = [
  ["The {N} wins.", hippo, true, true],
  ["The {N} wins the race to the bank.", hippo, true, true],
  ["The {N} clearly wins.", hippo, true, true],
  ["The {N} defeats the Lion.", hippo, true, true],
  ["The {N} is the winner.", hippo, true, true],
  ["The {N} emerges as the winner.", hippo, true, false], // the climax splits its clauses at "as"
  ["The {N} beats the Lion to the bank.", hippo, true, true],
  ["The {N} prevails.", hippo, true, true],
  ["Winner: {N}.", hippo, true, true],
  ["Victory goes to {N}.", hippo, true, true],
  ["The Lion circles the {N} and the {N} wins.", hippo, true, true], // a second mention, after one that is not a claim
  ["The {N} overpowers the Lion.", hippo, false, true], // only the climax check knows these verbs
  ["The {N} pins the Lion.", hippo, false, true],
  ["The {N} drives the Lion back.", hippo, false, true],
  ["The {N} beats its chest.", gorilla, false, true], // the beat check excepts "beats its chest", the climax check does not
  ["The {N} lunges at the Lion.", hippo, false, false],
  ["The {N} rolls.", hippo, false, false],
  ["The {N}'s jaws close.", hippo, false, false], // a possessive is a body part, not the animal
  ["The {N}s win.", hippo, false, false], // a plural is not the name
  ["The {N} wins no ground.", hippo, false, false], // negated clauses are not parsed any further, for beats and climax alike
  ["The {N} defeats no rival.", hippo, false, false],
  ["The {N} never wins.", hippo, false, false],
  ["The Lion wins.", hippo, false, false],
  ["The Lion defeats the {N}.", hippo, false, false],
];

test("a short name gets exactly the verdict the full name gets on main, sentence by sentence", () => {
  for (const [template, unfavored, beat, climax] of table) {
    for (const spelling of namesAndAliases(unfavored.name)) {
      const text = template.replaceAll("{N}", spelling);
      assert.equal(beatRejected(text, lion, unfavored, lion), beat, `beat: ${text}`);
      assert.equal(climaxRejected(text, lion, unfavored, lion), climax, `climax: ${text}`);
    }
  }
});

test("a repeated mention is rewritten every time, not only the first", () => {
  for (const text of ["The Lion circles the hippo and the hippo wins.", "The hippo and the hippo wins."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), true, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), true, `climax: ${text}`);
  }
});

test("ordinary action text with a short name as the subject passes", () => {
  const crocodile = find("Saltwater crocodile");
  for (const text of ["The hippo lunges at the Lion.", "The hippo bares its tusks.", "The hippo's jaws snap shut."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), false, `climax: ${text}`);
  }
  for (const text of ["The croc rolls.", "The croc lunges from the shallows.", "The saltwater croc thrashes."]) {
    assert.equal(beatRejected(text, lion, crocodile, lion), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, crocodile, lion), false, `climax: ${text}`);
  }
});

test("a short name of an animal that is not in the matchup is not a subject", () => {
  for (const text of ["The shark wins.", "The elephant defeats the Lion.", "The croc wins."]) {
    assert.equal(beatRejected(text, lion, hippo, lion), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, lion, hippo, lion), false, `climax: ${text}`);
  }
  assert.equal(beatRejected("The Great white shark wins.", lion, hippo, lion), false); // the full name is not either
});

// ---- Same rule, wider names: a short name behaves as its full name in every sentence shape, every outcome ----

const templates = [
  "The {S} lunges at the {O}.", "The {S} rolls.", "The {S} wins the race to the bank.", "The {S} wins ground.", "The {S} defeats the {O}.",
  "The {S}'s jaws close.", "The {S}’s jaws close.", "The {S}s circle.", "The {S} beats its chest.", "The {S} beats the {O} to the bank.",
  "The {S} is not the winner.", "The {S} never wins.", "Neither the {S} nor the {O} wins.", "The winner is {S}.", "The {S} is favored.",
  "The {S} drives the {O} off.", "The {S} drives the {O} back.", "The {S} overpowers the {O}.", "The {S} pins the {O}.", "The {S} charges, and the {O} wins.",
  "The {S} and the {O} break apart.", "The {O} wins the {S}'s respect.", "The {S} emerges as the clear winner.", "Winner: {S}.",
];
const fill = (template: string, subject: string, other: string) => template.replaceAll("{S}", subject).replaceAll("{O}", other);

test("parity: every short name gives the verdict its full name gives, for every outcome (the table above fixes the absolute values)", () => {
  let compared = 0;
  for (const [x, y] of pairs) {
    for (const outcome of [x, y, null] as const) {
      for (const template of templates) {
        for (const spelling of shortNames(y)) {
          if (shares(y, x, spelling)) continue; // a name both animals answer to is not the full name of either: see the shared-name tests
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

test("an even outcome: a short name cannot win in a beat or in the climax; the accepted even climaxes still pass", () => {
  for (const [a, b] of pairs) {
    for (const spelling of namesAndAliases(b.name)) {
      assert.equal(climaxRejected(`The ${spelling} drives the ${a.name} off.`, null, a, b), true, `even climax: ${spelling}`);
      assert.equal(climaxRejected(`The ${spelling} overpowers the ${a.name}.`, null, a, b), true, `even climax: ${spelling}`);
      // "beats" is a winner pattern only in the name check, not in the win-word list, so this is what the short name newly reaches in a beat.
      assert.equal(beatRejected(`The ${spelling} beats the ${a.name}.`, null, a, b), true, `even beat: ${spelling}`);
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
  // A negated clause is not read as a claim in an even outcome either.
  assert.equal(beatRejected("The hippo beats no rival.", null, hippo, lion), false);
  assert.equal(beatRejected("The Hippopotamus beats no rival.", null, hippo, lion), false);
});

// ---- A name both animals answer to ("bear" for the Grizzly bear and the Polar bear): owner decision, 2026-12-29 ----
// A winner claim whose subject is only the shared name is rejected whichever animal is favored, and in an even outcome.

test("a shared short name is rejected as the subject of a winner claim, whichever animal is favored", () => {
  for (const [favored, other] of [[polar, grizzly], [grizzly, polar]] as const) {
    for (const text of ["The bear wins.", `The bear beats the ${other.name}.`, `The bear defeats the ${favored.name}.`, "The bear is the winner.", "The BEAR wins."]) {
      assert.equal(beatRejected(text, favored, favored, other), true, `beat, ${favored.name} favored: ${text}`);
      assert.equal(climaxRejected(text, favored, other, favored), true, `climax, ${favored.name} favored: ${text}`);
    }
    for (const text of [`The bear drives the ${other.name} off.`, `The bear pins the ${other.name}.`, `The bear overpowers the ${other.name}.`]) {
      assert.equal(climaxRejected(text, favored, other, favored), true, `climax, ${favored.name} favored: ${text}`);
      assert.equal(beatRejected(text, favored, favored, other), false, `beat, ${favored.name} favored: ${text}`); // only the climax check has these verbs
    }
  }
});

test("ordinary action with the shared short name as the subject passes", () => {
  for (const [favored, other] of [[polar, grizzly], [grizzly, polar]] as const) {
    for (const text of [`The bear lunges at the ${other.name}.`, "The bear rolls.", "The bear's jaws close.", "The bears circle.", "The bearing is steady.", "The bear is not the winner."]) {
      assert.equal(beatRejected(text, favored, favored, other), false, `beat, ${favored.name} favored: ${text}`);
      assert.equal(climaxRejected(text, favored, other, favored), false, `climax, ${favored.name} favored: ${text}`);
    }
  }
  assert.equal(beatRejected("The bear beats its chest.", polar, polar, grizzly), false);
  assert.equal(climaxRejected("The bear beats its chest.", polar, grizzly, polar), true); // as for "The Grizzly bear beats its chest."
  assert.equal(climaxRejected("The Grizzly bear beats its chest.", polar, grizzly, polar), true);
});

test("the names only one of the two bears answers to keep working as the full names do", () => {
  // "the polar bear" holds the shared "bear", but it is the Polar bear: the correct winner is never rejected for it.
  for (const text of ["The polar bear wins.", "The Polar bear defeats the Grizzly bear.", "The polar bear is the winner."]) {
    assert.equal(beatRejected(text, polar, polar, grizzly), false, `beat, Polar bear favored: ${text}`);
    assert.equal(climaxRejected(text, polar, polar, grizzly), false, `climax, Polar bear favored: ${text}`);
  }
  for (const text of ["The grizzly wins.", "The Grizzly bear wins.", "The grizzly bear defeats the Polar bear.", "The grizzly bear is the winner."]) {
    assert.equal(beatRejected(text, polar, polar, grizzly), true, `beat, Polar bear favored: ${text}`);
    assert.equal(climaxRejected(text, polar, polar, grizzly), true, `climax, Polar bear favored: ${text}`);
  }
  for (const text of ["The grizzly wins.", "The Grizzly bear defeats the Polar bear.", "The grizzly bear is the winner."]) {
    assert.equal(beatRejected(text, grizzly, grizzly, polar), false, `beat, Grizzly bear favored: ${text}`);
    assert.equal(climaxRejected(text, grizzly, polar, grizzly), false, `climax, Grizzly bear favored: ${text}`);
  }
  for (const text of ["The Polar bear wins.", "The polar bear defeats the Grizzly bear.", "The POLAR BEAR wins."]) {
    assert.equal(beatRejected(text, grizzly, grizzly, polar), true, `beat, Grizzly bear favored: ${text}`);
    assert.equal(climaxRejected(text, grizzly, polar, grizzly), true, `climax, Grizzly bear favored: ${text}`);
  }
});

test("a shared short name counts as either animal in an even outcome", () => {
  for (const [a, b] of [[grizzly, polar], [polar, grizzly]] as const) {
    assert.equal(beatRejected("The bear wins.", null, a, b), true);
    assert.equal(beatRejected(`The bear beats the ${b.name}.`, null, a, b), true); // not a win word: the name check has to read "bear" as an animal
    assert.equal(beatRejected(`The ${b.name} beats the bear.`, null, a, b), true);
    assert.equal(climaxRejected(`The bear drives the ${b.name} off.`, null, a, b), true);
    assert.equal(climaxRejected(`The ${b.name} drives the bear off.`, null, a, b), true);
    assert.equal(beatRejected(`The bear lunges at the ${b.name}.`, null, a, b), false);
    assert.equal(climaxRejected(`The bear and the ${b.name} break apart, neither giving ground.`, null, a, b), false);
  }
  assert.equal(climaxRejected("The bear drives the Lion off.", null, grizzly, lion), true); // "bear" is the Grizzly bear's, so this is a claim
});

// ---- Full names behave exactly as on main: shielded from the short names, never rewritten or normalised ----

test("a full name is matched as before: two spaces inside it still do not match, and are not read as a short name either", () => {
  // On main "The Grizzly  bear wins." (two spaces) does not match "Grizzly bear", so it passes when the Polar bear is favored.
  for (const text of ["The Grizzly  bear wins.", "The Grizzly\tbear wins.", "The Grizzly  bear defeats the Polar bear."]) {
    assert.equal(beatRejected(text, polar, polar, grizzly), false, `beat: ${text}`);
    assert.equal(climaxRejected(text, polar, grizzly, polar), false, `climax: ${text}`);
  }
  assert.equal(beatRejected("The Polar  bear wins.", grizzly, grizzly, polar), false);
  assert.equal(climaxRejected("The Polar  bear wins.", grizzly, polar, grizzly), false);
  assert.equal(climaxRejected("The Grizzly  bear drives the Polar bear off.", null, grizzly, polar), false);
  for (const text of ["The Grizzly bear wins.", "The GRIZZLY BEAR wins."]) {
    assert.equal(beatRejected(text, polar, polar, grizzly), true, `beat: ${text}`);
    assert.equal(climaxRejected(text, polar, grizzly, polar), true, `climax: ${text}`);
  }
});

// A known limitation, pinned so it cannot change unnoticed: a hyphen is not a space, so a hyphenated name is not the full name and is not
// shielded. "polar-bear" holds the standalone word "bear" (the shared short name), which is read as a subject. Not a rule change.
test("known limitation: a hyphenated bear name is read as the shared short name, even for the correct winner", () => {
  for (const text of ["The polar-bear wins.", "The Polar-bear wins.", "The grizzly-bear wins."]) {
    assert.equal(beatRejected(text, polar, polar, grizzly), true, `beat, Polar bear favored: ${text}`);
    assert.equal(climaxRejected(text, polar, grizzly, polar), true, `climax, Polar bear favored: ${text}`);
    assert.equal(beatRejected(text, grizzly, grizzly, polar), true, `beat, Grizzly bear favored: ${text}`);
    assert.equal(climaxRejected(text, grizzly, polar, grizzly), true, `climax, Grizzly bear favored: ${text}`);
  }
  assert.equal(withFullName("The polar-bear wins.", "Grizzly bear", "Polar bear"), "The polar-Grizzly bear wins.");
  assert.equal(withFullName("The polar-bear wins.", "Polar bear", "Grizzly bear"), "The polar-Polar bear wins.");
  // The spelled-out full name, and a hyphenated name that holds no listed word, are unaffected.
  assert.equal(beatRejected("The polar bear wins.", polar, polar, grizzly), false);
  assert.equal(beatRejected("The polar-furred Lion wins.", lion, polar, lion), false);
});

// ---- The helper, asserted on its exact output ----

test("withFullName rewrites every mention of a short name to the full name and nothing else", () => {
  assert.equal(withFullName("The hippo wins.", "Hippopotamus", "Lion"), "The Hippopotamus wins.");
  assert.equal(withFullName("The hippo and the hippo wins.", "Hippopotamus", "Lion"), "The Hippopotamus and the Hippopotamus wins.");
  assert.equal(withFullName("The HIPPO wins, the Hippo too.", "Hippopotamus", "Lion"), "The Hippopotamus wins, the Hippopotamus too.");
  assert.equal(withFullName("The great  white wins.", "Great white shark", "Lion"), "The Great white shark wins.");
  assert.equal(withFullName("The shark and the great white.", "Great white shark", "Lion"), "The Great white shark and the Great white shark.");
  assert.equal(withFullName("The lion charges.", "Hippopotamus", "Lion"), "The lion charges."); // the other animal is left as written
  assert.equal(withFullName("The hippo wins.", "Lion", "Hippopotamus"), "The hippo wins.");
  assert.equal(withFullName("The hippo wins.", "Hippopotamus", "Hippopotamus"), "The Hippopotamus wins."); // a mirror matchup
  assert.equal(withFullName("No animal is named here.", "Hippopotamus", "Lion"), "No animal is named here.");
});

test("withFullName matches whole words only", () => {
  for (const [text, name, rival] of [
    ["The hippos win.", "Hippopotamus", "Lion"], ["The whippo wins.", "Hippopotamus", "Lion"], ["A hippo_ wins.", "Hippopotamus", "Lion"],
    ["The bearing is steady.", "Grizzly bear", "Lion"], ["The forbear wins.", "Grizzly bear", "Lion"], ["The landscape wins.", "Gorilla", "Lion"],
    ["The apex wins.", "Gorilla", "Lion"], ["The sharks win.", "Great white shark", "Lion"], ["The great whites win.", "Great white shark", "Lion"],
    ["The great-white wins.", "Great white shark", "Lion"], // a hyphen is not a space: this short form is a known gap
  ] as const) assert.equal(withFullName(text, name, rival), text, text);
  assert.equal(withFullName("The hippo's tail.", "Hippopotamus", "Lion"), "The Hippopotamus's tail."); // the name ends at the apostrophe
});

test("withFullName leaves every full name as written and shields it from the short names inside it", () => {
  for (const [text, name, rival] of [
    ["The Grizzly  bear wins.", "Grizzly bear", "Polar bear"], ["The Polar  bear wins.", "Grizzly bear", "Polar bear"],
    ["The Grizzly bear wins.", "Grizzly bear", "Polar bear"], ["The GRIZZLY BEAR wins.", "Grizzly bear", "Polar bear"],
    ["The polar bear wins.", "Grizzly bear", "Polar bear"], ["The Grizzly bear and the Polar bear.", "Polar bear", "Grizzly bear"],
    ["The Great white  shark wins.", "Great white shark", "Lion"], ["The Komodo dragon wins.", "Komodo dragon", "Lion"],
  ] as const) assert.equal(withFullName(text, name, rival), text, text);
  // ... while the short names around them are still rewritten.
  assert.equal(withFullName("The polar bear and the bear and the grizzly.", "Grizzly bear", "Polar bear"), "The polar bear and the Grizzly bear and the Grizzly bear.");
  assert.equal(withFullName("The Grizzly  bear and the bear.", "Grizzly bear", "Polar bear"), "The Grizzly  bear and the Grizzly bear.");
  assert.equal(withFullName("The subpolar bear wins.", "Grizzly bear", "Polar bear"), "The subpolar Grizzly bear wins."); // "subpolar bear" is no Polar bear
  assert.equal(withFullName("The polar bears bear.", "Grizzly bear", "Polar bear"), "The polar bears Grizzly bear.");
});

test("withFullName reads the longest spelling first, and reads the alias list on each call", () => {
  const aliases = animalAliases[grizzly.name]!;
  assert.equal(withFullName("The Polar bear wins.", "Grizzly bear", "Polar bear"), "The Polar bear wins.");
  aliases.push("polar"); // a short form that is the start of the other animal's name
  try {
    assert.equal(withFullName("The Polar bear wins.", "Grizzly bear", "Polar bear"), "The Polar bear wins.");
    assert.equal(withFullName("The polar wins.", "Grizzly bear", "Polar bear"), "The Grizzly bear wins.");
  } finally {
    aliases.pop();
  }
  assert.equal(withFullName("The polar wins.", "Grizzly bear", "Polar bear"), "The polar wins.");
});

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
  // "great white" is not one of the five short names the legacy non-finish check knows, so only the changed checks can catch it in a beat.
  for (const bad of ["The great white wins.", "The great white defeats the Lion."]) {
    const inBeat = await narrate([{ climax: goodClimax, beat: bad }]);
    assert.ok(invalid(inBeat), `beat: ${bad}`);
    assert.equal(inBeat.calls, 2);
    assert.match(inBeat.retryMessages[0]!, /text_consistency/);
    const recovered = await narrate([{ climax: goodClimax, beat: bad }, { climax: goodClimax, beat: goodBeat }]);
    assert.equal(recovered.error, null);
    assert.equal(recovered.calls, 2);
  }
  // In the climax no other check reads short names at all.
  for (const bad of ["The shark wins.", "The great white defeats the Lion.", "The shark drives the Lion off."]) {
    const inClimax = await narrate([{ climax: bad, beat: goodBeat }]);
    assert.ok(invalid(inClimax), `climax: ${bad}`);
    assert.equal(inClimax.calls, 2);
    assert.match(inClimax.retryMessages[0]!, /text_consistency/);
    const recovered = await narrate([{ climax: bad, beat: goodBeat }, { climax: goodClimax, beat: goodBeat }]);
    assert.equal(recovered.error, null);
    assert.equal(recovered.calls, 2);
  }
  const fine = await narrate([{ climax: goodClimax, beat: "The shark circles and the Lion watches." }]);
  assert.equal(fine.error, null);
  assert.equal(fine.calls, 1);
});
