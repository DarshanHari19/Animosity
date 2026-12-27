import type { Beat } from "./schemas";
import type { FailureCheck } from "./narration-diagnostics";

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
// How real accepted even climaxes end ("... ends with no winner", "... ends without a winner"). Exempt only in the climax of
// an even outcome. Anywhere else, or in any other form ("is no winner", "is not no winner"), "winner" is a verdict word.
const evenClimaxForms = /\b(?:with no|without a) winner\b/gi;

const reserved: RegExp[] = [
  /\bfavou?r\w*/gi, // favor, favored, favorite, favors, favoring, favorable ... (so also the three grade phrases)
  /\b(?:winners?|victors?|victory|victories|victorious(?:ly)?)\b/gi,
  /\bodds\b/gi,
  // Likelihood of a result. The verb has to be a result verb, so "likely sidesteps", "expected to lunge" and "bounds across" are untouched.
  /\b(?:likely|bound|expected)\s+to\s+(?:\w+\s+){0,2}(?:win|prevail|beat|defeat)\b/gi,
  /\b(?:will|would|should|shall)\s+(?:\w+\s+){0,2}(?:win|prevail)\b/gi, // "The Lion will win."
  /\bprobabl[ye]\s+(?:\w+\s+){0,2}(?:wins?|winning|won|prevail\w*)\b/gi,
  // "chance(s) of/to" or "likelihood of/to" a result. "takes a chance", "takes no chances" and "chances a leap" are not that.
  /\b(?:chances?|likelihood)\s+(?:of|to)\s+(?:\w+\s+){0,2}(?:win(?:ning)?|beat(?:ing)?|defeat(?:ing)?|prevail(?:ing)?|surviv(?:e|ing))\b/gi,
  /\bprobabilit(?:y|ies)\b/gi,
  /\bverdicts?\b/gi,
  /\btoo close to call\b/gi, // the engine's own even wording: the server finish says it, the model must not
  /\bcom(?:e|es|ing) out on top\b|\bcame out on top\b/gi,
  /\bsmart money\b/gi,
  /\bha(?:s|ve) the edge\b/gi, // only this exact form: "the water's edge" and "edges closer" are movement
];

const message = (found: string[]) =>
  `Reserved for the server's verdict: ${found.map((word) => `"${word}"`).join(", ")}. Narration must not say who wins or is favored, ` +
  "a favorite, a winner, odds, chances or likelihood of winning, a probability, a verdict or a grade. Describe the action only.";

function reservedWords(text: string, evenClimax: boolean): string[] {
  const exempt = evenClimax ? [idiom, evenClimaxForms] : [idiom];
  const scanned = exempt.reduce((rest, phrase) => rest.replace(phrase, " "), text.replace(/\s+/g, " "));
  return [...new Set(reserved.flatMap((pattern) => [...scanned.matchAll(pattern)].map(([word]) => word.toLowerCase())))];
}

/**
 * Model-authored text only: the non-finish beats and the climax. Never pass the server's appended finish.
 * `outcomeKind` is `result.outcome.kind`; the "no winner" phrases are exempt only in the climax of an `even` outcome.
 */
export function reservedVerdictChecks(beats: Beat[], climax: string, outcomeKind: string): FailureCheck[] {
  const failures: FailureCheck[] = [];
  const report = (path: Array<string | number>, text: string, evenClimax: boolean) => {
    const found = reservedWords(text, evenClimax);
    if (found.length) failures.push({ check: "text_consistency", path, text, issues: [{ path, message: message(found) }] });
  };
  beats.forEach((beat, index) => report(["beats", index, "text"], beat.text, false));
  report(["climax"], climax, outcomeKind === "even");
  return failures;
}
