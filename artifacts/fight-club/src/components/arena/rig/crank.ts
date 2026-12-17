/**
 * A hand-cranked frame source for the playhead's `driver` option: tests decide when each frame arrives and what
 * timestamp it carries, so the elapsed-time clock runs without a browser.
 */
export function crank() {
  let now = 0;
  let queued: Array<(t: number) => void> = [];
  const subscribers = new Set<(t: number) => void>();
  return {
    driver: (update: (t: number) => void) => ({
      start: () => { subscribers.add(update); },
      stop: () => { subscribers.delete(update); },
      now: () => now,
    }),
    /** Runs frames of `frame` ms until `ms` have passed, each carrying the time it arrives at. */
    advance(ms: number, frame = 16) {
      for (let left = ms; left > 0; left -= frame) {
        now += Math.min(frame, left);
        for (const update of [...subscribers]) update(now);
      }
    },
    /** Delivers one frame with a timestamp of the test's choosing, without moving the clock. */
    tick(t: number) {
      for (const update of [...subscribers]) update(t);
    },
    /** A frame the browser has already queued: it still arrives after the owner stopped, through `flush`. */
    queue() { queued = [...subscribers]; },
    flush() {
      now += 16;
      const late = queued;
      queued = [];
      for (const update of late) update(now);
    },
    get now() { return now; },
    get running() { return subscribers.size; },
  };
}
