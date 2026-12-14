/** A hand-cranked frame source for the real Motion animation. */
export function crank() {
  let now = 0;
  const subscribers = new Set<(t: number) => void>();
  return {
    driver: (update: (t: number) => void) => ({
      start: () => { subscribers.add(update); },
      stop: () => { subscribers.delete(update); },
      now: () => now,
    }),
    advance(ms: number, frame = 16) {
      for (let left = ms; left > 0; left -= frame) {
        now += Math.min(frame, left);
        for (const update of [...subscribers]) update(now);
      }
    },
    get running() { return subscribers.size; },
  };
}
