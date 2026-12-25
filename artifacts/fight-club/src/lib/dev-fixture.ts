import type { Beat, FightInput, FightResponse } from "@workspace/api-client-react";
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";

/**
 * Development only: a stand-in for /api/fight for `?fixture=bout`, so a browser run (the screenshots, which block every write) can
 * reach the bout and the verdict without POSTing it, a paid model call on a cache miss. The pair is scored by the real engine on the
 * real traits, as the lab does, so the meter, the verdict and the factor captions are true to the data; only the play-by-play is canned,
 * and says so. None of it ships: pages/home.tsx imports this behind `import.meta.env.DEV`, which a production build drops, and the mark
 * below is how a build is checked for it.
 */
export const FIXTURE_MARK = "ANIMOSITY_DEV_FIXTURE";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const animal = (name: string) => {
  const found = roster.find((a) => a.name === name);
  if (!found) throw new Error(`Fixture has no traits for ${name}`);
  return found;
};

export async function fixtureFight({ animalA: a, animalB: b, environment = "land", mode = "realistic" }: FightInput): Promise<FightResponse> {
  const result = scoreMatchup(animal(a), animal(b), { environment, mode, encounter: "face_off" });
  const winner = result.outcome.kind === "favored" ? result.outcome.animal : null;
  // As the server does: only a favorite or a tie is narrated. Anything else has no beats, and says why in one line.
  const narrated = winner !== null || result.outcome.kind === "even";
  const environmental = narrated && result.deciding_factor === "environmental_advantage";
  // The favorite finishes it, and opens and closes the show; an even match is told the same way with nobody finishing.
  const first = winner ?? a, second = first === a ? b : a;
  // The response schema asks for a cited fact on every beat; this one says what it is.
  const beat = (action: Beat["action"], who: string | null, text: string): Beat => ({ action, animal: who, text: `Fixture: ${text}`, facts_used: ["Fixture: a canned line, not evidence."] });
  const beats: Beat[] = !narrated ? [] : [
    beat("approach", first, `${first} closes the distance.`),
    beat("charge", first, `${first} charges in.`),
    beat("dodge", second, `${second} slips aside.`),
    beat("bite", second, `${second} snaps back.`),
    beat("grapple", first, `${first} grips and bears down.`),
    beat("finish", winner, winner ? `${winner} ends it.` : "Neither gives way."),
  ];
  return {
    result: result as unknown as FightResponse["result"],
    beats,
    // One line, where the server gives one: when nothing is narrated, and when the win is by the other animal being unable to function.
    explanation: !narrated ? "Fixture: there is nothing to narrate for this pair on this floor."
      : environmental ? `Fixture: ${winner} is favored because the other animal can't function here.` : null,
    narration_status: narrated ? "available" : "not_required",
    narration_reason: null,
    narration_source: "model",
  };
}
