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

/**
 * How many figures that have just loaded may be drawn in one frame. A rig costs about 3 ms to draw at a 4x slowdown, so the twelve of a
 * picker drawn together were one task of about 45 ms, with the layout after it more than 60; four is about 13 ms, a quarter of a frame.
 */
export const DRAWS_PER_FRAME = 4;

const turns: (() => void)[] = [];
let frame: number | ReturnType<typeof setTimeout> | null = null;
const later = (run: () => void) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(run) : setTimeout(run, 16));

function pump() {
  frame = null;
  for (const go of turns.splice(0, DRAWS_PER_FRAME)) go();
  if (turns.length) frame = later(pump);
}

/**
 * Resolves when a figure that has loaded may be drawn: a few in each frame, never in the frame that asked, in the order they asked
 * (the top of the page first). A figure that was already loaded when it mounted doesn't wait; it is drawn with the page.
 */
export function drawTurn(): Promise<void> {
  return new Promise((resolve) => {
    turns.push(resolve);
    frame ??= later(pump);
  });
}

/** For tests: forget everything that was loaded, as a fresh page would be. */
export function forgetStills(): void {
  kit = null;
  kitLoad = null;
  loaded.clear();
  loading.clear();
  turns.length = 0;
  frame = null;
}
