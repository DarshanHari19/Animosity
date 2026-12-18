/**
 * Turns a real fight response into what the rigs act out, one segment per narrated beat. It reads the
 * verdict and never changes it: a knockdown happens only on an eligible finish.
 */
import type { Beat } from "@workspace/api-client-react";
import { TERRAINS, type Env, type Mode } from "@/lib/arena";
import { hitMarksAt, type HitMark } from "@/lib/hit-marks";
import type { Move, SegmentSpec, Side, Terrain } from "./types";

export type BoutInput = {
  beats: readonly Beat[];
  outcome: { kind: string; animal?: string | null };
  mode: Mode;
  environment: Env;
  red: string;
  blue: string;
};

export type Bout = { segments: readonly SegmentSpec[]; beats: readonly Beat[]; names: { red: string; blue: string }; terrain: Terrain };

/** FNV-1a: stable across sessions, so the same bout always throws the same sparks. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

export function buildBout({ beats, outcome, mode, environment, red, blue }: BoutInput): Bout {
  // In a mirror match the narration names only the species, so neither side can be said to have acted.
  const sideOf = (name: string | null): Side | null =>
    name === null || red === blue ? null : name === red ? "red" : name === blue ? "blue" : null;

  const segments = beats.map((beat, i): SegmentSpec => {
    const seed = hash([red, blue, environment, mode, i].join("|"));
    const actor = sideOf(beat.animal);
    if (beat.action !== "finish") return { action: beat.action, actor, seed };
    // The finish follows the verdict: the same rule arena-stage.tsx uses for who goes down.
    const won = actor !== null && outcome.kind === "favored" && outcome.animal === beat.animal;
    if (!won) return { action: "breakoff", actor: null, seed };
    return { action: mode === "forced_fight" ? "finish" : "drive_off", actor, seed };
  });
  return { segments, beats, names: { red, blue }, terrain: TERRAINS[environment].floor };
}

/** The hit marks showing once beat `through` has landed: exactly the live bout's rule. */
export function marksAt(bout: Bout, through: number): { red: HitMark[]; blue: HitMark[] } {
  return hitMarksAt(bout.beats, through, bout.names);
}

/** One move on its own, for the lab's buttons and for tests. */
export const soloBout = (action: Move, actor: Side | null, terrain: Terrain = "sand"): Bout =>
  ({ segments: [{ action, actor }], beats: [], names: { red: "red", blue: "blue" }, terrain });
