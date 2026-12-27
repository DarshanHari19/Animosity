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

// Fixed phrases removed before scanning. They are phrases, not negation parsing: only the exact words are skipped, so
// "There is no winner, yet the Lion is the winner" is still rejected on its second "winner".
const exemptPhrases = [
  /\bat odds with\b/gi, // the idiom, as in "at odds with the beat of the steps"
  // How real accepted even climaxes end ("... ends with no winner", "... ends without a winner"). Not after a copula:
  // "The Lion is no winner" says something about one animal, which is a verdict.
  /(?<!\b(?:is|was|are|were|be|as)\s)\bno winner\b/gi, /\bwithout a winner\b/gi,
];

const reserved: RegExp[] = [
  /\bfavou?r\w*/gi, // favor, favored, favorite, favors, favoring, favorable ... (so also the three grade phrases)
  /\b(?:winners?|victors?|victory|victories|victorious)\b/gi,
  /\bodds\b/gi,
  // Likelihood of winning. The verb has to be win or prevail, so "likely sidesteps" and "bounds across" are untouched.
  /\b(?:likely|bound|expected)\s+to\s+(?:\w+\s+){0,2}(?:win|prevail)\b/gi,
  /\bprobabl[ye]\s+(?:\w+\s+){0,2}(?:wins?|winning|won|prevail\w*)\b/gi,
  // "chance of/to" a result. "takes a chance", "takes no chances" and "chances a leap" are not that.
  /\bchances?\s+(?:of|to)\s+(?:\w+\s+){0,2}(?:win(?:ning)?|beat(?:ing)?|prevail(?:ing)?|surviv(?:e|ing))\b/gi,
  /\bprobabilit(?:y|ies)\b/gi,
  /\bthresholds?\b/gi,
];

const message = (found: string[]) =>
  `Reserved for the server's verdict: ${found.map((word) => `"${word}"`).join(", ")}. Narration must not say who wins or is favored, ` +
  "a favorite, a winner, odds, chances or likelihood of winning, a probability, a grade or a threshold. Describe the action only.";

function reservedWords(text: string): string[] {
  const scanned = exemptPhrases.reduce((rest, phrase) => rest.replace(phrase, " "), text);
  return [...new Set(reserved.flatMap((pattern) => [...scanned.matchAll(pattern)].map(([word]) => word.toLowerCase())))];
}

/** Model-authored text only: the non-finish beats and the climax. Never pass the server's appended finish. */
export function reservedVerdictChecks(beats: Beat[], climax: string): FailureCheck[] {
  const failures: FailureCheck[] = [];
  const report = (path: Array<string | number>, text: string) => {
    const found = reservedWords(text);
    if (found.length) failures.push({ check: "text_consistency", path, text, issues: [{ path, message: message(found) }] });
  };
  beats.forEach((beat, index) => report(["beats", index, "text"], beat.text));
  report(["climax"], climax);
  return failures;
}
