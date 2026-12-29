/**
 * Getting a bout's animals, stage and measurements, shared by everyone who asks. A page on the VS screen, the arena that
 * follows it and the stage inside the arena all want the same thing; they get the one load, and the measuring (see `work.ts`)
 * is one job for each thing measured. Work is held only while somebody holds a claim, and keeps its place when they all let go.
 *
 * - A claim that is released does not cancel what others still want; the last release pauses the measuring and leaves no timer.
 * - A load that fails fails every claim that shared it, once. The next claim made after that is a new attempt; nothing retries by itself.
 * - What finished stays finished: a later claim for the same bout is ready at once.
 *
 * This file is in the page's chunk, so it must not import the stage, the solver or the clock; they are fetched when asked for.
 */
import type { RigStage } from "./rig-stage";
import type { createPlayhead } from "./playhead";
import { hasRig, loadRigs } from "./rigs/registry";
import type { Species, Terrain } from "./types";
import { job } from "./work";

export type Loaded = { RigStage: typeof RigStage; createPlayhead: typeof createPlayhead };
export type Claim = {
  /** Resolves once the stage, the animals and the measuring are all there. */
  ready: Promise<Loaded>;
  /** Let go of the claim. Safe to call twice. */
  release(): void;
};

type Attempt = { owners: number; failed: boolean; ready: Promise<Loaded>; wake(): void; sleep(): void };
const attempts = new Map<string, Attempt>();

function begin(key: string, names: readonly Species[], terrain: Terrain): Attempt {
  let releases: (() => void)[] = [];
  let jobs: ReturnType<typeof job>[] | null = null;
  const attempt: Attempt = {
    owners: 0,
    failed: false,
    // Work is held while somebody holds a claim on an attempt that has not failed.
    wake() { if (jobs && !releases.length && attempt.owners > 0 && !attempt.failed) releases = jobs.map((j) => j.retain()); },
    sleep() { if (attempt.owners === 0 || attempt.failed) { releases.forEach((release) => release()); releases = []; } },
    ready: undefined as unknown as Promise<Loaded>,
  };
  attempt.ready = (async () => {
    const [stage, clock, scene] = await Promise.all([import("./rig-stage"), import("./playhead"), import("./scene"), loadRigs(names)]);
    jobs = scene.measurements(names, terrain).map((m) => job(m.key, m.steps));
    attempt.wake();
    await Promise.all(jobs.map((j) => j.finished));
    return { RigStage: stage.RigStage, createPlayhead: clock.createPlayhead };
  })();
  // Handled here, once, however many claims share the attempt; and the next claim starts afresh.
  // The count of who holds a claim is for their releases to bring down: a failure only stops the work.
  attempt.ready.catch(() => {
    attempt.failed = true;
    attempt.sleep();
    if (attempts.get(key) === attempt) attempts.delete(key);
  });
  return attempt;
}

/**
 * Ask for a bout: call this as the VS screen goes up, and `release` it when the screen is left; whatever mounts later joins it.
 * A bout with an animal that has no rig yet has no stage to fetch or measure: its `ready` rejects at once (it is the same "no stage"
 * a failed load is, so every caller already handles it), and nothing is attempted, held or remembered.
 */
export function claimBout(names: readonly Species[], terrain: Terrain = "sand"): Claim {
  const missing = names.find((name) => !hasRig(name));
  if (missing !== undefined) {
    const ready = Promise.reject<Loaded>(new Error(`There is no rig for ${missing} yet`));
    ready.catch(() => {});
    return { ready, release() {} };
  }
  const key = `${[...new Set(names)].sort().join("|")}/${terrain}`;
  let attempt = attempts.get(key);
  if (!attempt) attempts.set(key, attempt = begin(key, names, terrain));
  const mine = attempt;
  mine.owners++;
  mine.wake();
  let held = true;
  return {
    ready: mine.ready,
    release() {
      if (!held) return;
      held = false;
      mine.owners = Math.max(0, mine.owners - 1);
      mine.sleep();
    },
  };
}

/** One claim for as long as it takes: for a caller that only wants to wait for it. */
export async function loadBout(names: readonly Species[], terrain: Terrain = "sand"): Promise<Loaded> {
  const claim = claimBout(names, terrain);
  try {
    return await claim.ready;
  } finally {
    claim.release();
  }
}
