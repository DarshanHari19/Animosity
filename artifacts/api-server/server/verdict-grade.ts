/**
 * How strongly the scored factors separate the animals, for a favored verdict (METHODOLOGY.md, "Verdict grades").
 * Presentation only: it reads the engine's result and never scores, picks a winner or changes an outcome.
 *
 * Pure and dependency-free so the same code can run in the server's finish template, in the frontend and
 * in the static share build (which import it by relative path, as they already do for `wording.ts`).
 * It takes a structural slice of the result, so both the server's and the generated client's types fit.
 */
export type GradedResult = {
  outcome: { kind: string; animal?: string; animals?: string[] };
  advantage_score: number | null;
  deciding_factor: string | null;
};

export type VerdictGrade = "narrow" | "standard" | "clear";

/** |advantage| at which "favored" starts, and at which "clearly favored" starts. The engine's 0.5 cutoff is the floor. */
export const STANDARD_FROM = 1.2;
export const CLEAR_FROM = 2.4;
const ENGINE_CUTOFF = 0.5;

/**
 * Revision of the verdict wording a finished matchup shows. It keys the narration cache (so an entry written
 * with an older finish sentence is never read) and versions the poster image URL in the share pages (so a
 * crawler or cache that holds an older poster fetches the new one). Raise it whenever the wording changes.
 */
export const VERDICT_WORDING_REVISION = 2;

/** The three verdict phrases, weakest first. Every one reads "[Animal] <phrase>". */
export const FAVORED_PHRASES = ["narrowly favored", "favored", "clearly favored"] as const;
export type FavoredPhrase = (typeof FAVORED_PHRASES)[number];

const PHRASE: Record<VerdictGrade, FavoredPhrase> = {
  narrow: "narrowly favored", standard: "favored", clear: "clearly favored",
};

/**
 * The grade of a scored favored result, from the absolute, unrounded advantage score. Null for everything
 * else: even and gated outcomes, a terrain-gated favorite (no numeric margin), and a favored result whose
 * score is missing or below the engine's own cutoff (inconsistent data never gets an invented margin).
 */
export function verdictGrade(result: GradedResult): VerdictGrade | null {
  if (result.outcome.kind !== "favored" || result.deciding_factor === "environmental_advantage") return null;
  const score = result.advantage_score;
  if (score === null || !Number.isFinite(score)) return null;
  const size = Math.abs(score);
  if (size < ENGINE_CUTOFF) return null;
  return size >= CLEAR_FROM ? "clear" : size >= STANDARD_FROM ? "standard" : "narrow";
}

/** "narrowly favored", "favored" or "clearly favored". An ungraded favored result reads plain "favored". */
export function favoredPhrase(result: GradedResult): FavoredPhrase {
  const grade = verdictGrade(result);
  return grade ? PHRASE[grade] : "favored";
}
