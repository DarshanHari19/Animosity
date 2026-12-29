import { createHash } from "node:crypto";
import type { Beat, Environment, EngineContext } from "./schemas";
import { VERDICT_WORDING_REVISION } from "./verdict-grade";

export const EVAL_BYPASS_HEADER = "X-Animosity-Eval-Bypass-Cache";

export interface NarrationCache {
  get(key: string): Promise<unknown | null>;
  put(key: string, buildId: string, beats: Beat[]): Promise<void>;
}

/**
 * Version of the verdict sentence the server appends to a cached finish beat. Bump it whenever that
 * sentence's format changes: the key then changes with it, so an entry written under an older format
 * is never read, even when a deployment reuses the same build ID. Old rows are left in place.
 * 1 = "The X is favored: ..." (implicit, before graded verdicts; keys had no revision)
 * 2 = "The X is narrowly favored|favored|clearly favored: ..." (Phase 8 of docs/ARENA_SHOW_PLAN.md)
 */
export const FINISH_FORMAT_REVISION = VERDICT_WORDING_REVISION;

/** Ordered corners are intentional: reversing the matchup is a different narration. */
export function narrationCacheKey(
  animalA: string, animalB: string, environment: Environment,
  mode: EngineContext["mode"], buildId: string, finishFormat: number = FINISH_FORMAT_REVISION,
): string {
  return createHash("sha256")
    .update(JSON.stringify([animalA, animalB, environment, mode, buildId, `finish-format-${finishFormat}`])).digest("hex");
}
