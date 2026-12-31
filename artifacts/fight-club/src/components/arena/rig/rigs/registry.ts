/**
 * The animals loaded so far. Each one's art and moves are fetched the first time it is asked for, so a bout
 * pays only for the two that fight. `./index` loads them all at once, for the lab and the tests.
 */
import type { Rig, Species } from "../types";

export const SPECIES: Species[] = ["Lion", "Saltwater crocodile", "African bush elephant", "Orca", "Gorilla", "Great white shark", "Tiger", "Grizzly bear", "Polar bear", "Rhinoceros", "Hippopotamus", "Komodo dragon"];

const LOADERS: Record<Species, () => Promise<Rig>> = {
  Lion: async () => (await import("./lion")).LION,
  "Saltwater crocodile": async () => (await import("./crocodile")).CROCODILE,
  "African bush elephant": async () => (await import("./elephant")).ELEPHANT,
  Orca: async () => (await import("./orca")).ORCA,
  Gorilla: async () => (await import("./gorilla")).GORILLA,
  "Great white shark": async () => (await import("./shark")).SHARK,
  Tiger: async () => (await import("./tiger")).TIGER,
  "Grizzly bear": async () => (await import("./grizzly")).GRIZZLY,
  "Polar bear": async () => (await import("./polar")).POLAR_BEAR,
  Rhinoceros: async () => (await import("./rhino")).RHINO,
  Hippopotamus: async () => (await import("./hippo")).HIPPO,
  "Komodo dragon": async () => (await import("./komodo")).KOMODO,
};

/** Read by everything that draws or moves an animal; only loaded ones are in it. */
export const RIGS = {} as Record<Species, Rig>;

/**
 * Whether an animal has a rig yet, by name. A roster batch adds animals before their rigs are authored; those have none, and every
 * page that draws an animal shows a named placeholder for them (a still) or the names alone (the bout) instead of a drawing.
 */
export const hasRig = (name: string): name is Species => Object.hasOwn(LOADERS, name);

/** Fetch the rigs of these animals. An animal that has none yet is passed over, not an error: it simply stays out of `RIGS`; ask `hasRig` first. */
export async function loadRigs(names: readonly string[]): Promise<void> {
  await Promise.all(names.filter(hasRig).map(async (name) => { RIGS[name] ??= await LOADERS[name](); }));
}
