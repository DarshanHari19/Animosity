/**
 * Background work for the animation, shared by name: whoever asks for a job under a key gets the one job, however many ask.
 * It runs in short slices behind a single timer (so input and painting get in between), only while at least one holder
 * wants it, and it keeps its place when everyone lets go: the next holder carries on from there. Nothing here knows what
 * the work is, which keeps it out of the chunk of whatever does.
 */

/** Longest the page is held for by one slice, in ms. */
export const SLICE_MS = 8;

export type Job = {
  /** Resolves when the work is done, or has failed: whoever waits on it never hangs on a throw. */
  finished: Promise<void>;
  /** Wants it done. Returns the way to stop wanting it, once. */
  retain(): () => void;
};

type Entry = Job & { steps: Generator<void, void>; holders: number; done: boolean; settle(): void };

const jobs = new Map<string, Entry>();
const active = new Set<Entry>();
let timer: ReturnType<typeof setTimeout> | undefined;

function slice() {
  timer = undefined;
  const until = performance.now() + SLICE_MS;
  do {
    const next = active.values().next().value;
    if (!next) return;
    // Finished, or failed: either way nothing waits any longer. A failed measure is simply made again where it is needed.
    let over: boolean;
    try { over = !!next.steps.next().done; } catch { over = true; }
    if (over) {
      next.done = true;
      active.delete(next);
      next.settle();
    }
  } while (active.size && performance.now() < until);
  if (active.size) timer = setTimeout(slice, 0);
}

function arrange() {
  if (active.size && timer === undefined) timer = setTimeout(slice, 0);
  if (!active.size && timer !== undefined) { clearTimeout(timer); timer = undefined; }
}

/** The job for `key`; `make` is called once, when it is first asked for. */
export function job(key: string, make: () => Generator<void, void>): Job {
  const known = jobs.get(key);
  if (known) return known;
  let settle!: () => void;
  const entry: Entry = {
    steps: make(), holders: 0, done: false,
    finished: new Promise<void>((resolve) => { settle = resolve; }),
    settle: () => settle(),
    retain() {
      let held = true;
      entry.holders++;
      if (!entry.done) { active.add(entry); arrange(); }
      return () => {
        if (!held) return;
        held = false;
        if (--entry.holders === 0) { active.delete(entry); arrange(); }
      };
    },
  };
  jobs.set(key, entry);
  return entry;
}
