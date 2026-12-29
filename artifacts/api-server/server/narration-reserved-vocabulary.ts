import type { Beat } from "./schemas";
import type { FailureCheck } from "./narration-diagnostics";
import { namesAndAliases } from "./narration-animal-aliases";

/**
 * Phase 8 (docs/ARENA_SHOW_PLAN.md), round 3: the server's deterministic finish is the only place a verdict appears.
 * Model-written text (every non-finish beat and the climax; never the appended server sentence) may not state one.
 *
 * This does not work out who a sentence favors, at what grade, or whether it is negated: a reserved word is rejected
 * wherever it appears, whichever animal is named, with no negation exception ("not favored" is rejected too). The list
 * was settled against the recorded narration corpus (see METHODOLOGY.md): the win family (win, wins, won, winning) is left
 * to the checks that existed before Phase 8, because "neither animal wins the clash" is real accepted narration.
 */

// Fixed phrases, not negation parsing. Whitespace is normalised first, so spacing cannot defeat them.
// The idiom is exempt everywhere: "moves at odds with the beat of the steps".
const idiom = /\bat odds with\b/gi;
// How accepted even climaxes end ("... ends with no winner", "... ends without a winner", "... with no clear winner",
// "... neither declared the winner"). Exempt only in the climax of an even outcome, and only these fixed forms. Anywhere else, or in
// any other form ("is no winner", "is not no winner", "ends with a winner"), "winner" is a verdict word.
const evenClimaxForms = [
  /\b(?:with no|without (?:a|an|any)) (?:(?:clear|outright|single|declared) )?winner\b/gi,
  /\bno (?:clear|outright|single) winner\b/gi,
  /\bneither(?: animal)?(?: is| was)? declared the winner\b/gi,
];

const escapeName = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");

// Up to five words, a comma allowed after a word ("will, almost certainly, have won"), never across a full stop, semicolon or colon.
// Beats are short. The repetition is bounded and unambiguous (a word, an optional comma, spaces), so it cannot backtrack badly.
const gap = "(?:\\w+,?\\s+){0,5}";
// A modal ("will", "would", "should", "shall"), then the gap, as in "will probably", "will have", "will almost certainly have".
const modal = `\\b(?:will|would|should|shall),?\\s+${gap}`;

/**
 * "beat" and "defeat" are also ordinary action verbs ("should beat a retreat", "will beat the water with its paws", "is likely to
 * turn and then beat a retreat"), so after a modal, or after likely/bound/expected to, they count only when their object is one of
 * this matchup's two animals ("the Lion", "Lion", or a short form such as "the hippo" from narration-animal-aliases.ts) or
 * "its/the opponent, rival, foe". This is a fixed pattern built from the names. It does not work out who is the subject or whether
 * anything is negated. A possessive ("the hippo's tail", "the Hippopotamus' jaws") is a body part, not the animal. The name ends
 * at a non-word character, so a name such as "Lion (adult)" still matches.
 */
function animalObject(names: readonly string[]): string {
  const spellings = [...new Set(names.flatMap(namesAndAliases))].sort((left, right) => right.length - left.length);
  const animals = spellings.map(escapeName).join("|");
  // The lookahead picks the longest spelling once (names are sorted longest first) and \1 then consumes exactly that, so a
  // possessive of a long name ("the grizzly bear's tail") cannot be rescued by backing off to a shorter alias ("grizzly").
  return `(?:by\\s+)?(?:(?:the\\s+)?(?=(${animals})(?!\\w))\\1(?!['’])|(?:its|the)\\s+(?:opponent|rival|foe)(?!\\w)(?!['’]))`;
}

// "prevailing" before one of these nouns is weather ("swimming against prevailing currents"), not a result. With no noun after it,
// it is still a claim ("will be prevailing", "will be prevailing over the Lion").
const prevailing = "prevailing(?!\\s+(?:winds?|currents?|tides?|conditions?|weather|breezes?|swells?|flows?|gusts?)\\b)";

function reservedPatterns(names: readonly string[]): RegExp[] {
  return [
    /\bfavou?r\w*/gi, // favor, favored, favorite, favors, favoring, favorable ... (so also the three grade phrases)
    /\b(?:winners?|victors?|victory|victories|victorious(?:ly)?)\b/gi,
    /\bodds\b/gi,
    // Likelihood of a result. The verb has to be a result verb, so "likely sidesteps", "expected to lunge" and "bounds across" are untouched.
    new RegExp(`\\b(?:likely|bound|expected)\\s+to,?\\s+${gap}(?:win|prevail)\\b`, "gi"),
    // ... and beat/defeat only with an animal object, as after a modal ("is likely to turn and then beat a retreat" passes).
    new RegExp(`\\b(?:likely|bound|expected)\\s+to,?\\s+${gap}(?:beat|defeat)\\s+${animalObject(names)}`, "gi"),
    // (a comma may follow "to": "is likely to, almost certainly, beat the Lion")
    // "The Lion will win." and its inflections: will have won, will have prevailed, will be winning, will be prevailing, will be beaten.
    // "prevailing" counts only after "be" ("prevailing winds" is weather), and "won" and "prevailed" are only verbs.
    new RegExp(`${modal}(?:win|prevail|won|prevailed)\\b`, "gi"),
    // After "be/been" up to two more words ("will be thoroughly defeated", "will have been utterly beaten").
    new RegExp(`${modal}(?:be|been)\\s+(?:\\w+,?\\s+){0,2}(?:winning|${prevailing}|beaten|defeated)\\b`, "gi"),
    new RegExp(`${modal}(?:beat|beating|beaten|defeat|defeating|defeated)\\s+${animalObject(names)}`, "gi"),
    // "probably" and a result verb. The verb forms only: "probably faces prevailing winds" is not a verdict.
    /\bprobabl[ye]\s+(?:\w+\s+){0,2}(?:wins?|winning|won|prevails?|prevailed)\b/gi,
    new RegExp(`\\b(?:(?:is|are|was|were|be|been)\\s+probabl[ye]|probabl[ye]\\s+(?:be|been))\\s+${prevailing}\\b`, "gi"),
    // "chance(s) of/to" or "likelihood of/to" a result. "takes a chance", "takes no chances" and "chances a leap" are not that.
    /\b(?:chances?|likelihood)\s+(?:of|to)\s+(?:\w+\s+){0,2}(?:win(?:ning)?|beat(?:ing)?|defeat(?:ing)?|prevail(?:ing)?|surviv(?:e|ing))\b/gi,
    /\bprobabilit(?:y|ies)\b/gi,
    /\bverdicts?\b/gi,
    /\btoo close to call\b/gi, // the engine's own even wording: the server finish says it, the model must not
    // "comes out on top". "on top of the bank" is a place.
    /\bcom(?:e|es|ing) out on top\b(?!\s+of\b)|\bcame out on top\b(?!\s+of\b)/gi,
    /\bsmart money\b/gi,
    /\bha(?:s|ve) the edge\b/gi, // only this exact form: "the water's edge" and "edges closer" are movement
  ];
}

const message = (found: string[]) =>
  `Reserved for the server's verdict: ${found.map((word) => `"${word}"`).join(", ")}. Narration must not say who wins or is favored, ` +
  "a favorite, a winner, odds, chances or likelihood of winning, a probability, a verdict or a grade. Describe the action only.";

function reservedWords(text: string, evenClimax: boolean, patterns: RegExp[]): string[] {
  const exempt = evenClimax ? [idiom, ...evenClimaxForms] : [idiom];
  const scanned = exempt.reduce((rest, phrase) => rest.replace(phrase, " "), text.replace(/\s+/g, " "));
  return [...new Set(patterns.flatMap((pattern) => [...scanned.matchAll(pattern)].map(([word]) => word.toLowerCase())))];
}

/**
 * Model-authored text only: the non-finish beats and the climax. Never pass the server's appended finish.
 * `outcomeKind` is `result.outcome.kind`; the "no winner" phrases are exempt only in the climax of an `even` outcome.
 * `animalNames` are the two selected animals' names, used only to recognise "will beat the Lion" as a result claim.
 */
export function reservedVerdictChecks(beats: Beat[], climax: string, outcomeKind: string, animalNames: readonly string[]): FailureCheck[] {
  const failures: FailureCheck[] = [];
  const patterns = reservedPatterns(animalNames);
  const report = (path: Array<string | number>, text: string, evenClimax: boolean) => {
    const found = reservedWords(text, evenClimax, patterns);
    if (found.length) failures.push({ check: "text_consistency", path, text, issues: [{ path, message: message(found) }] });
  };
  beats.forEach((beat, index) => report(["beats", index, "text"], beat.text, false));
  report(["climax"], climax, outcomeKind === "even");
  return failures;
}
