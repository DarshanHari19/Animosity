/**
 * The animals loaded so far. Each one's art and moves are fetched the first time it is asked for, so a bout
 * pays only for the two that fight. `./index` loads them all at once, for the lab and the tests.
 */
import type { Rig, Species } from "../types";

export const SPECIES: Species[] = ["Lion", "Saltwater crocodile", "African bush elephant", "Orca"];

const LOADERS: Record<Species, () => Promise<Rig>> = {
  Lion: async () => (await import("./lion")).LION,
  "Saltwater crocodile": async () => (await import("./crocodile")).CROCODILE,
  "African bush elephant": async () => (await import("./elephant")).ELEPHANT,
  Orca: async () => (await import("./orca")).ORCA,
};

/** Read by everything that draws or moves an animal; only loaded ones are in it. */
export const RIGS = {} as Record<Species, Rig>;

export async function loadRigs(names: readonly Species[]): Promise<void> {
  await Promise.all(names.map(async (name) => { RIGS[name] ??= await LOADERS[name](); }));
}
