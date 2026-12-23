import type { Animal, Environment, EngineContext, MatchupResult } from "./schemas";
import type { FailureCheck } from "./narration-diagnostics";
import { withoutPostureHalf } from "./narration-number-wording";
import {
  gradeMismatch, isNegated, massEquivalenceMessage, namesWinner, probabilityMessage,
  statesGradeMassEquivalent, statesWinningOdds,
} from "./narration-verdict-claims";

const number = /\d|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|quarter)\b/i;
const reason = /\b(?:because|thanks to|due to)\b/i;
const percentage = /[%％]|\b(?:percent(?:age|ages|s|ile|iles)?|per[\s-]+cent|pct)\b/i;
const positiveClaim = /\b(?:wins?|won|winner|victor|victorious|victory|prevails?|prevailed|defeats?|defeated|beats|favou?red)\b/i;

/** Only the approved hard limits. Choreography and prose style are prompt guidance. */
export function climaxChecks(
  text: string, result: MatchupResult, a: Animal, b: Animal,
  _mode: EngineContext["mode"], _environment: Environment,
): FailureCheck[] {
  const messages: string[] = [];
  if (number.test(withoutPostureHalf(text))) messages.push("Climax must contain no numbers.");
  if (percentage.test(text)) messages.push("Climax must contain no percentages.");
  if (reason.test(text)) messages.push("Climax must not give reasons for the outcome.");
  if (/\bhypothetical\b/i.test(text)) messages.push("Climax must not use 'hypothetical'.");
  const clauses = text.split(/[.!?;,]|\b(?:until|while|although|but|as)\b/i);
  const grade = gradeMismatch(clauses, result, "climax");
  if (grade) messages.push(grade);
  if (statesWinningOdds(text)) messages.push(probabilityMessage);
  if (statesGradeMassEquivalent(text)) messages.push(massEquivalenceMessage);
  const other = (name: string) => (name === a.name ? b.name : a.name);
  if (result.outcome.kind === "even") {
    if (clauses.some(clause => (!isNegated(clause, "climax") && positiveClaim.test(clause)) ||
      [a.name, b.name].some(name => namesWinner(clause, name, other(name), "climax")))) {
      messages.push("An even climax must not name a winner.");
    }
  } else if (result.outcome.kind === "favored") {
    const favored = result.outcome.animal;
    if ([a.name, b.name].filter(name => name !== favored)
      .some(name => clauses.some(clause => namesWinner(clause, name, favored, "climax")))) {
      messages.push("A favored climax must not show the other animal winning.");
    }
  }
  return messages.length ? [{
    check: "text_consistency", path: ["climax"], text,
    issues: messages.map(message => ({ path: ["climax"], message })),
  }] : [];
}
