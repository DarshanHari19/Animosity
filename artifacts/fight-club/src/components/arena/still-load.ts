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

/** How long a figure waits for its drawing and animal before it shows the named placeholder instead. */
export const STILL_PATIENCE_MS = 7000;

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

type Slot = { ready: boolean; draw: () => void };
const slots: Slot[] = [];
type Handle = number | ReturnType<typeof setTimeout>;
let frame: Handle | null = null;
const later = (run: () => void): Handle => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(run) : setTimeout(run, 16));
const unlater = (handle: Handle) => (typeof requestAnimationFrame === "function" ? cancelAnimationFrame(handle as number) : clearTimeout(handle));
const waiting = () => slots.some((slot) => slot.ready);

function pump() {
  frame = null;
  // The top of the page first, among those that can be drawn: a figure still downloading is passed over, not waited for.
  const now = slots.filter((slot) => slot.ready).slice(0, DRAWS_PER_FRAME);
  for (const slot of now) slots.splice(slots.indexOf(slot), 1);
  for (const slot of now) slot.draw();
  if (waiting()) frame = later(pump);
}

/**
 * A place in the queue for drawing figures, kept in the order the figures asked (the top of the page first), whichever order their
 * downloads finish in. `ready()` says the figure can be drawn: it is then drawn within a few frames, never in the frame that said so, and
 * only a few to each frame. `cancel()` gives the place up (a figure that has gone has nothing to draw) and the frame with it, if nobody
 * else is waiting for one.
 */
export function reserveDraw(draw: () => void): { ready(): void; cancel(): void } {
  const slot: Slot = { ready: false, draw };
  slots.push(slot);
  return {
    ready() {
      if (slot.ready || !slots.includes(slot)) return;
      slot.ready = true;
      frame ??= later(pump);
    },
    cancel() {
      const at = slots.indexOf(slot);
      if (at >= 0) slots.splice(at, 1);
      if (frame !== null && !waiting()) { unlater(frame); frame = null; }
    },
  };
}

/** Resolves when a figure that has loaded may be drawn, in its turn (see `reserveDraw`), for a caller that has no place to keep. */
export function drawTurn(): Promise<void> {
  return new Promise((resolve) => { reserveDraw(resolve).ready(); });
}

/** For tests: forget everything that was loaded, as a fresh page would be. */
export function forgetStills(): void {
  kit = null;
  kitLoad = null;
  loaded.clear();
  loading.clear();
  slots.length = 0;
  if (frame !== null) unlater(frame);
  frame = null;
}
