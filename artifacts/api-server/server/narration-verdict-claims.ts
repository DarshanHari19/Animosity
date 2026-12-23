import { verdictGrade, type GradedResult } from "./verdict-grade";

/**
 * Claims about who wins and how clearly, in model-written text. Beats and the climax are
 * checked by different callers (they split clauses differently and the climax has its own
 * choreography allowances), but both ask this one module, so they cannot drift apart:
 * one winner detector, one grade rule, one odds rule, one mass-equivalence rule.
 */

export type ClaimMode = "beat" | "climax";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const negation: Record<ClaimMode, RegExp> = {
  beat: /\b(?:no|not|never|neither|without)\b/i,
  climax: /\b(?:no|not|never|neither|without|cannot|can't)\b/i,
};

/** True when a clause says the opposite of "no / not / never ..." applies, so it states nothing. */
export const isNegated = (clause: string, mode: ClaimMode) => negation[mode].test(clause);

// What each caller already rejected before graded verdicts, kept as it was: no check is loosened.
const legacy: Record<ClaimMode, (animal: string) => RegExp> = {
  beat: (animal) => new RegExp(`${animal}(?:\\s+(?:clearly|decisively|ultimately))?\\s+` +
    `(?:(?:is|was|becomes|became|emerges|emerged|remains|stands)(?:\\s+(?:as|the|clear|sole))*\\s+)?` +
    `(?:wins?|won|winner|victor|victorious|prevails?|prevailed|defeats?|defeated|beats(?!\\s+(?:(?:its|his|her|their|the)\\s+)?chest\\b)|favored)\\b`, "i"),
  climax: (animal) => new RegExp(`${animal}(?:\\s+(?:clearly|decisively|ultimately))?\\s+` +
    `(?:(?:is|was|becomes|became|emerges|emerged|remains|stands)(?:\\s+(?:as|the|clear|sole))*\\s+)?` +
    `(?:wins?|won|winner|victor|victorious|prevails?|prevailed|defeats?|defeated|beats|favou?red|overpowers?|pins?)\\b`, "i"),
};

const copula = "(?:is|was|becomes|became|emerges|emerged|remains|stands)";
// "narrowly beats the snapping jaws" is movement, "is narrowly defeated by the current" is passive:
// the qualified verb only counts as a victory when its object is the opponent.
const opponentObjectVerbs: Record<ClaimMode, string> = {
  beat: "beats|defeats|defeated",
  climax: "beats|defeats|defeated|overpowers?|pins?",
};

/** Does this clause say `name` wins, is the winner, or is favored (with any graded qualifier)? */
export function namesWinner(clause: string, name: string, other: string, mode: ClaimMode): boolean {
  if (isNegated(clause, mode)) return false;
  const animal = `\\b${escape(name)}\\b`;
  const opponent = `(?:the\\s+)?(?:${escape(other)}|other\\s+animal|opponent|rival|foe|adversary)|(?:its|his|her|their)\\s+(?:opponent|rival|foe|adversary)`;
  const patterns = [
    legacy[mode](animal),
    // "is narrowly favored", "is clearly the winner", "narrowly is favored".
    new RegExp(`${animal}\\s+(?:(?:narrowly|clearly)\\s+)?${copula}\\s+(?:(?:as|the|clear|sole|narrowly|clearly)\\s+)*(?:favou?red|winner|victor|victorious)\\b`, "i"),
    new RegExp(`${animal}\\s+narrowly\\s+(?:wins?|won|prevails?|prevailed)\\b`, "i"),
    new RegExp(`${animal}\\s+narrowly\\s+(?:${opponentObjectVerbs[mode]})\\s+(?:${opponent})\\b`, "i"),
    new RegExp(`\\b(?:(?:winner|victor)\\s*(?:(?:is|was)\\s*)?[:=]?|victory\\s+goes\\s+to)\\s*${animal}`, "i"),
  ];
  if (mode === "climax") patterns.push(new RegExp(`${animal}\\s+drives?\\b[^.!?;]*\\b(?:off|back|away)\\b`, "i"));
  return patterns.some((pattern) => pattern.test(clause));
}

// ---- The grade belongs to the server ----

const gradeClaims = [
  /\b(narrowly|clearly)\s+(?:(?:is|was|as|the)\s+)*(?:favou?red|winner|victor|victorious)\b/i,
  /\b(?:favou?red|winner|victor|victorious)\s+(narrowly|clearly)\b/i,
  /\b(narrowly)\s+(?:wins?|won|prevails?|prevailed)\b/i,
];

/**
 * The graded phrase a clause states ("narrowly favored", "clearly the winner"), or null.
 * Plain "favored" and a bare adverb like "clearly wins" are not grades.
 */
function statedGrade(clause: string): "narrow" | "clear" | null {
  for (const pattern of gradeClaims) {
    const found = pattern.exec(clause)?.[1];
    if (found) return found.toLowerCase() === "narrowly" ? "narrow" : "clear";
  }
  return null;
}

export const gradeMismatchMessage =
  "Do not state a verdict grade that differs from the engine's (narrowly favored, favored, clearly favored); the server writes the final verdict.";

/**
 * The server owns the verdict grade. Model text may repeat the server's own grade, but it may not
 * state another one, or grade a terrain-gated or even result (which have no grade).
 */
export function gradeMismatch(clauses: string[], result: GradedResult, mode: ClaimMode): string | null {
  const own = verdictGrade(result);
  for (const clause of clauses) {
    if (isNegated(clause, mode)) continue;
    const stated = statedGrade(clause);
    if (stated && stated !== own) return gradeMismatchMessage;
  }
  return null;
}

// ---- No probabilities, and no grade-to-mass equivalences ----

const winning = "(?:wins?|winning|won|victor\\w*|prevail\\w*|beat(?:s|ing)?|defeat\\w*|favou?r\\w*)";
const chance = "(?:odds|probabilit(?:y|ies)|likelihood|chances?)";
const probabilityPatterns = [
  /\b\d+(?:\.\d+)?\s*(?:to|:|-)\s*\d+(?:\.\d+)?\s+odds\b/i,
  new RegExp(`\\b${chance}\\b[^.!?;]{0,40}\\b${winning}\\b`, "i"),
  new RegExp(`\\b${winning}\\b[^.!?;]{0,40}\\b${chance}\\b`, "i"),
  /\b(?:probable|likely)\s+(?:winner|victor)\b/i,
];

export const probabilityMessage = "Do not give odds, probabilities or chances of winning; the engine does not produce them.";

export const statesWinningOdds = (text: string) => probabilityPatterns.some((pattern) => pattern.test(text));

// "clearly favored, equivalent to triple the mass": a grade is not a mass ratio.
const gradeSubject = "(?:(?:narrowly|clearly)\\s+favou?red|verdict|grade|margin)";
const equivalence = "(?:equivalent|equals?|equal\\s+to|amounts?\\s+to|corresponds?|tantamount|same\\s+as|translates?|means|implies)";
const massWord = "(?:mass|weight|weigh\\w*|heav(?:y|ier)|doubl\\w+|tripl\\w+|twice|thrice|times)";
const massEquivalence = new RegExp(`\\b${gradeSubject}\\b[^.!?;]{0,80}\\b${equivalence}\\b[^.!?;]{0,60}\\b${massWord}\\b`, "i");

export const massEquivalenceMessage = "A verdict grade is not equivalent to a mass ratio: do not say what a grade amounts to in mass.";

export const statesGradeMassEquivalent = (text: string) => massEquivalence.test(text);
