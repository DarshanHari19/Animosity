/**
 * The lab's stand-in for /api/fight: the real engine scores the pair, and fixed lines take the place of
 * the narrator. Dev-only, like the lab itself; no model is called.
 */
import type { Beat, FightResponse } from "@workspace/api-client-react";
import type { Env, Mode } from "@/lib/arena";
import { scoreMatchup } from "../../../../../api-server/server/engine";
import traits from "../../../../../api-server/server/traits.json";
import { RIGS } from "./rigs";
import type { Species } from "./types";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const animal = (name: Species) => roster.find((a) => a.name === name)!;

export const massOf = (name: Species): number => animal(name).mass_kg;
export const SPECIES_LIST = Object.keys(RIGS) as Species[];

export function labFight(red: Species, blue: Species, environment: Env, mode: Mode): FightResponse {
  const result = scoreMatchup(animal(red), animal(blue), { environment, mode, encounter: "face_off" });
  const { outcome } = result;
  const winner = outcome.kind === "favored" ? (outcome.animal as Species) : null;
  const loser = winner === red ? blue : red;
  const beat = (action: Beat["action"], who: Species | null, text: string): Beat => ({ action, animal: who, text, facts_used: [] });
  const first = winner ?? red, second = winner ? loser : blue;
  const beats = outcome.kind !== "favored" && outcome.kind !== "even" ? [] : [
    beat("approach", first, `${first} closes the distance.`),
    beat("charge", second, `${second} charges first.`),
    beat("dodge", first, `${first} gets clear of the rush.`),
    beat("bite", second, `${second} answers with a bite.`),
    beat("grapple", first, `${first} takes hold and will not let go.`),
    beat("finish", winner, !winner ? "Neither gives way, and both break off."
      : mode === "forced_fight" ? `${winner} ends it: ${loser} goes down.` : `${winner} holds its ground and ${loser} limps away.`),
  ];
  return {
    result: result as unknown as FightResponse["result"], beats,
    narration_status: beats.length ? "ok" : "unavailable",
  } as FightResponse;
}
