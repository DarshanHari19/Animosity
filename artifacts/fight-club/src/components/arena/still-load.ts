/**
 * Getting the rigs a still needs, shared by every figure on the page. The drawing (the kit) is one lazy import; each animal is
 * fetched when a figure first asks for it and stays loaded, and the two are asked for together, not one after the other. A failed
 * load is forgotten, so the next figure to mount tries again; nothing retries by itself. This file is in the page's chunk: it imports
 * the registry (small: it only knows how to fetch each animal, and the bout's preload has it in the chunk already), never the kit or a rig.
 */
import { loadRigs } from "./rig/rigs/registry";
import type { Species } from "./rig/types";

type Kit = typeof import("./rig/still-kit");

let kit: Kit | null = null;
let kitLoad: Promise<Kit> | null = null;
const loaded = new Set<Species>();
const loading = new Map<Species, Promise<void>>();

/** The kit, once it has arrived. */
export const stillKit = () => kit;

/** Whether a figure of this animal can be drawn now, without waiting. */
export const stillReady = (species: Species) => kit !== null && loaded.has(species);

/** Fetch the kit and the animal. Figures asking for the same animal share the one load; a failure rejects them all, once. */
export function loadStill(species: Species): Promise<void> {
  let load = loading.get(species);
  if (!load) {
    load = (async () => {
      const [k] = await Promise.all([kitLoad ??= import("./rig/still-kit"), loadRigs([species])]);
      kit = k;
      loaded.add(species);
    })();
    const attempt = load;
    attempt.catch(() => {
      if (loading.get(species) === attempt) loading.delete(species);
      kitLoad = null;
    });
    loading.set(species, load);
  }
  return load;
}

/** For tests: forget everything that was loaded, as a fresh page would be. */
export function forgetStills(): void {
  kit = null;
  kitLoad = null;
  loaded.clear();
  loading.clear();
}
