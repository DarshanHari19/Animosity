import type { Factor, MatchupResult } from "@workspace/api-client-react";
import { isScored, outcomeTitle, TERRAINS, type Env } from "@/lib/arena";

/**
 * The edge meter replays the engine's own scored factors across the bout. It is presentation only:
 * the running sum uses the same factor values, in the same order, as the engine's advantage_score,
 * so the final position is that score exactly. Positive values favor the red corner (animal A).
 */

/** Scores inside +-BAND are "too close to call" (the engine's cutoff). */
export const BAND = 0.5;
/** The meter shows at least +-MIN_SCALE; a larger running sum widens the scale so it never clips. */
export const MIN_SCALE = 3;

export type Lean = "red" | "blue" | "even";

export function edgeLean(sum: number): Lean {
  if (sum >= BAND) return "red";
  if (sum <= -BAND) return "blue";
  return "even";
}

/**
 * Beat (0-based) on which factor `i` lands: round((i + 1) * (beats - 1) / factors).
 * Factors spread evenly, the last one lands on the final beat, the first beat stays centered
 * (unless there are more factors than beats, in which case they share beats), and a one-beat
 * bout shows everything at once.
 */
export function landingBeat(i: number, factorCount: number, beatCount: number): number {
  if (factorCount <= 0 || beatCount <= 1) return 0;
  return Math.min(beatCount - 1, Math.round(((i + 1) * (beatCount - 1)) / factorCount));
}

export type EdgeState = {
  /** Running sum of the factors revealed so far. */
  sum: number;
  /** sum / scale, always within -1..1 (negative is toward blue). */
  position: number;
  scale: number;
  /** How many factors are revealed at this beat. */
  revealed: number;
  /** Indexes of the factors that land exactly on this beat. */
  landed: number[];
  /** Indexes of the factors that landed most recently (this beat or the last beat that had any). */
  latest: number[];
};

/**
 * Reveal order: factors that don't move the meter (not compared, or value 0) come first, scoring factors
 * after them, each group in engine order. So the last beat always shows what actually decided the edge.
 */
export function orderFactors(factors: readonly Factor[]): Factor[] {
  const moves = (x: Factor) => isScored(x) && x.value !== 0;
  return [...factors.filter((x) => !moves(x)), ...factors.filter(moves)];
}

/**
 * Pure function of the beat index: stepping back is just calling it with a smaller index.
 * `landed` and `latest` index into `orderFactors(factors)`.
 */
export function edgeAt(engineFactors: readonly Factor[], beatCount: number, beatIndex: number): EdgeState {
  const factors = orderFactors(engineFactors);
  const at = Math.max(-1, Math.min(beatIndex, Math.max(0, beatCount - 1)));
  const lands = factors.map((_, i) => landingBeat(i, factors.length, beatCount));
  let running = 0;
  let widest = MIN_SCALE;
  for (const fac of factors) { running += fac.value; widest = Math.max(widest, Math.abs(running)); }

  let sum = 0;
  let revealed = 0;
  let latestBeat = -1;
  for (let i = 0; i < factors.length; i++) {
    if (lands[i]! > at) break;
    sum += factors[i]!.value;
    revealed = i + 1;
    latestBeat = lands[i]!;
  }
  // Reordering can change float rounding; once everything is revealed use the engine's own order and sum.
  if (revealed === factors.length) sum = engineFactors.reduce((s, x) => s + x.value, 0);
  const landed = lands.flatMap((b, i) => (b === at ? [i] : []));
  const latest = lands.flatMap((b, i) => (b === latestBeat && i < revealed ? [i] : []));
  const position = Math.max(-1, Math.min(1, sum / widest));
  return { sum, position, scale: widest, revealed, landed, latest };
}

export function edgeLabel(sum: number, red: string, blue: string): string {
  const lean = edgeLean(sum);
  return lean === "red" ? `Edge: ${red}` : lean === "blue" ? `Edge: ${blue}` : "Edge: too close to call";
}

type Names = { red: string; blue: string; env: Env };

const where = (env: Env) => TERRAINS[env].short.toLowerCase();

/** Plain words for one scored factor, from its name, sign and reason. No numbers. */
export function factorCaption(factor: Factor, { red, blue, env }: Names): string {
  const { name, value, reason } = factor;
  if (reason.startsWith("Not compared")) return name === "Bite force" ? "Bite: not compared" : `${name}: not compared`;
  if (name === "Environment") {
    if (value > 0) return `Floor: ${blue} hampered ${where(env)}`;
    if (value < 0) return `Floor: ${red} hampered ${where(env)}`;
    return `Floor: both hampered ${where(env)}`;
  }
  if (value > 0) return `${name} favors ${red}`;
  if (value < 0) return `${name} favors ${blue}`;
  return `${name}: level`;
}

/** Caption when the engine scored no advantage: the meter stays centered. Mirrors the verdict wording. */
export function nullScoreCaption(outcome: MatchupResult["outcome"], { red, blue, env }: Names): string {
  switch (outcome.kind) {
    case "favored": {
      const other = outcome.animal === red ? blue : red;
      return `Floor decides: ${other} can't fight ${where(env)}`;
    }
    // Only unscored outcomes reach here, so there is no grade to carry.
    case "no_engagement": return outcomeTitle({ outcome, advantage_score: null, deciding_factor: null });
    default: return `${outcomeTitle({ outcome, advantage_score: null, deciding_factor: null })}: no edge to show`;
  }
}
