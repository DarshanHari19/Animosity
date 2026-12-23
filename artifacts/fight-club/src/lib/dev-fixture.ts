import type { Beat, FightInput, FightResponse } from "@workspace/api-client-react";

/**
 * Development only: a canned fight for `?fixture=bout`, so a browser run (the screenshots, which block every write) can reach the
 * bout and the verdict without POSTing /api/fight, a paid model call on a cache miss. Nothing here is a score, a fact or a model's
 * narration. None of it ships: pages/home.tsx imports this behind `import.meta.env.DEV`, which a production build drops, and the
 * mark below is how a build is checked for it.
 */
export const FIXTURE_MARK = "ANIMOSITY_DEV_FIXTURE";

export async function fixtureFight({ animalA: a, animalB: b }: FightInput): Promise<FightResponse> {
  const mirror = a === b;
  const beat = (action: Beat["action"], animal: string | null, text: string): Beat => ({ action, animal, text: `Fixture: ${text}`, facts_used: [] });
  return {
    result: {
      outcome: mirror ? { kind: "even" } : { kind: "favored", animal: a },
      deciding_factor: "fighting_ability",
      evidence_quality: "mixed",
      encounter_label: "hypothetical",
      advantage_score: mirror ? 0 : 1,
      factors: [
        { name: "Size", value: mirror ? 0 : 0.8, reason: "Fixture factor, not a real comparison." },
        { name: "Bite force", value: mirror ? 0 : 0.4, reason: "Fixture factor, not a real comparison." },
        { name: "Environment", value: 0, reason: "Fixture factor, not a real comparison." },
      ],
    },
    beats: [
      beat("approach", a, `${a} closes the distance.`),
      beat("charge", a, `${a} charges in.`),
      beat("dodge", b, `${b} slips aside.`),
      beat("bite", b, `${b} snaps back.`),
      beat("grapple", a, `${a} grips and bears down.`),
      beat("finish", mirror ? null : a, mirror ? "Neither gives way." : `${a} ends it.`),
    ],
    explanation: null,
    narration_status: "available",
    narration_reason: null,
    narration_source: "model",
  };
}
