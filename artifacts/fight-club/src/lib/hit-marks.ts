import type { Beat, BeatAction } from "@workspace/api-client-react";

/**
 * Cartoon hit marks that build up on a figure over the bout. Presentation only: they show who took a
 * landing action in the narration, never a score, and are a pure function of the beat index.
 */
export const MAX_MARKS = 3;

export type MarkKind = "scratch" | "scuff";
export type HitMark = { kind: MarkKind; beat: number };

/** Actions that land on the opponent. Dodge, approach, retreat and finish do not. */
export const HIT_KIND: Partial<Record<BeatAction, MarkKind>> = { bite: "scratch", grapple: "scratch", charge: "scuff" };

/** Marks on each animal after beats 0..through (inclusive), keeping the most recent MAX_MARKS. */
export function hitMarksAt(
  beats: readonly Beat[], through: number, { red, blue }: { red: string; blue: string },
): { red: HitMark[]; blue: HitMark[] } {
  const out = { red: [] as HitMark[], blue: [] as HitMark[] };
  // Mirror match: the narration names only the species, so who acted (and who was hit) is unknowable. Show none.
  if (red === blue) return out;
  const end = Math.min(through, beats.length - 1);
  for (let i = 0; i <= end; i++) {
    const beat = beats[i]!;
    const kind = HIT_KIND[beat.action];
    if (!kind || beat.animal === null) continue;
    if (beat.animal === red) out.blue.push({ kind, beat: i });
    else if (beat.animal === blue) out.red.push({ kind, beat: i });
  }
  out.red = out.red.slice(-MAX_MARKS);
  out.blue = out.blue.slice(-MAX_MARKS);
  return out;
}
