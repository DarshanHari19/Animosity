/**
 * The clock owner: the only thing that advances time. The stage and the lab only read it, so wiring the
 * live bout later means handing them a different owner.
 *
 * Time is elapsed time: each frame adds the gap between its timestamp and the last one, scaled by the speed.
 * No frame is counted and nothing is scheduled ahead, so a pause keeps the remainder and a speed change keeps the position.
 */
import { readClock, stepMs, totalMs, type Reading } from "./clock";

export type Snapshot = Reading & { playing: boolean };

export type Playhead = {
  readonly beats: number;
  readonly total: number;
  read(): Snapshot;
  subscribe(listener: (s: Snapshot) => void): () => void;
  play(): void;
  pause(): void;
  seek(ms: number): void;
  step(direction: 1 | -1): void;
  restart(): void;
  setSpeed(speed: number): void;
};

/**
 * A source of frames. `driver(tick)` hands back a running handle: `start` asks for frames, each calling `tick` with a
 * timestamp in ms; `stop` cancels the pending one; `now` reads the same timeline, so the first frame has a baseline.
 */
export type Driver = (tick: (timestamp: number) => void) => { start(): void; stop(): void; now(): number };

/**
 * The browser's frames: one `requestAnimationFrame` pending at a time, cancelled on stop. A frame is stamped with
 * `performance.now()` when it runs rather than with the argument `requestAnimationFrame` passes, so the baseline and
 * every tick come from one clock (jsdom's frame timestamps start from a different origin).
 *
 * Time in the foreground is counted in full: a long frame (a slow task, a resize) advances the bout by as long as it took.
 * Time spent in the background is not. While the tab is hidden the clock stands still, so the bout comes back where it
 * left off instead of jumping ahead; the listener for that lives only while the driver runs.
 */
export const browserDriver: Driver = (tick) => {
  let handle = 0;
  let running = false;
  let skipped = 0;
  let hiddenAt: number | null = null;
  const clock = () => performance.now() - skipped;
  const hidden = () => document.visibilityState === "hidden";
  const visibility = () => {
    if (hidden()) hiddenAt ??= performance.now();
    else if (hiddenAt !== null) {
      skipped += performance.now() - hiddenAt;
      hiddenAt = null;
    }
  };
  const frame = () => {
    if (!running) return;
    handle = requestAnimationFrame(frame);
    if (!hidden()) tick(clock());
  };
  return {
    start() {
      running = true;
      visibility();
      document.addEventListener("visibilitychange", visibility);
      handle = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      document.removeEventListener("visibilitychange", visibility);
      cancelAnimationFrame(handle);
    },
    now: clock,
  };
};

/** What a failing listener is told to: the console while developing, and nothing in production, where nobody is there to read it. */
const toConsole = (error: unknown) => { if (import.meta.env.DEV) console.error(error); };

export function createPlayhead(beats: number, { onDone, driver = browserDriver, onListenerError = toConsole }:
  { onDone?: () => void; driver?: Driver; onListenerError?: (error: unknown) => void } = {}): Playhead {
  const total = totalMs(beats);
  const listeners = new Set<(s: Snapshot) => void>();
  let ms = 0;
  let speed = 1;
  let playing = false;
  let stop = () => {};
  // Counts the commands that change the run (a halt or a start). A delivery that finds the count moved on is stale:
  // a listener issued a command, whose own delivery is newer, so the old one stops and its verdict is not given.
  let generation = 0;

  // A listener that fails is reported once, not on every frame it fails on; and a reporter that fails in turn is nobody's business
  // but its own: nothing it throws may stop the others from being told or the verdict from being given.
  const complained = new WeakSet<object>();
  const complain = (listener: (s: Snapshot) => void, error: unknown) => {
    if (complained.has(listener)) return;
    complained.add(listener);
    try { onListenerError(error); } catch { /* the reporter's own failure is not reported again */ }
  };

  const read = (): Snapshot => ({ ...readClock(ms, beats), playing });
  const emit = () => {
    const snapshot = read();
    const mine = generation;
    for (const listener of listeners) {
      if (mine !== generation) return;
      // One listener's failure is its own: the others are still told, and the clock goes on to whatever it was doing (a verdict, a pause).
      try { listener(snapshot); } catch (error) { complain(listener, error); }
    }
  };

  /** Counts the time up to now at the current speed, without telling anyone. A no-op when nothing is running. */
  let settle = () => {};

  function start() {
    generation++;
    // Cleanup retires the callback before stopping: a late tick must not overwrite a seek or a pause.
    let live = true;
    let last = 0;
    const advance = (timestamp: number) => {
      if (!live || !Number.isFinite(timestamp)) return;
      // A timestamp older than the last one (a frame stamped before the baseline) adds nothing.
      const gap = Number.isFinite(last) ? Math.max(timestamp - last, 0) : 0;
      ms = Math.min(ms + gap * speed, total);
      last = Math.max(Number.isFinite(last) ? last : timestamp, timestamp);
    };
    const frames = driver((timestamp) => {
      if (!live) return;
      advance(timestamp);
      if (ms < total) return emit();
      halt();
      const run = generation;
      emit();
      // A command from a listener has started something newer; this run's verdict is no longer the news.
      if (run === generation) onDone?.();
    });
    last = frames.now();
    settle = () => advance(frames.now());
    stop = () => { live = false; frames.stop(); };
    frames.start();
  }

  function halt() {
    generation++;
    stop();
    stop = () => {};
    settle = () => {};
    playing = false;
  }

  /** Jumps to a time and carries on playing if it was. */
  function seek(to: number) {
    if (!Number.isFinite(to)) return;
    const target = readClock(to, beats).ms;
    // Stopped where it already is: nothing changes, so nothing is cancelled (a verdict in delivery stays the news) or announced.
    if (!playing && target === ms) return;
    const was = playing;
    halt();
    ms = target;
    playing = was && ms < total;
    if (playing) start();
    emit();
  }

  function play() {
    if (playing || !total) return;
    if (ms >= total) ms = 0;
    playing = true;
    start();
    emit();
  }

  return {
    beats,
    total,
    read,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    play,
    pause() {
      if (!playing) return;
      halt();
      emit();
    },
    seek,
    step(direction) {
      if (!beats) return;
      const beat = Math.min(Math.max(readClock(ms, beats).beat + direction, 0), beats - 1);
      seek(stepMs(beat, playing));
    },
    restart() {
      halt();
      ms = 0;
      play();
    },
    setSpeed(next) {
      if (!(next > 0) || !Number.isFinite(next) || next === speed) return;
      // The speed is not part of a snapshot, so this neither notifies nor ends a delivery. The time so far counts at the
      // old speed and the pending frame carries on at the new one, so the position stays exact.
      settle();
      speed = next;
    },
  };
}
