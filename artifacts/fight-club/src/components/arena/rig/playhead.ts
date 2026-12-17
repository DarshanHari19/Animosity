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

/** The longest a single frame may advance the bout. A hidden tab gets no frames, so it comes back to where it left off. */
export const MAX_FRAME_MS = 250;

/**
 * The browser's frames: one `requestAnimationFrame` pending at a time, cancelled on stop. A frame is stamped with
 * `performance.now()` when it runs rather than with the argument `requestAnimationFrame` passes, so the baseline and
 * every tick come from one clock (jsdom's frame timestamps start from a different origin).
 */
export const browserDriver: Driver = (tick) => {
  let handle = 0;
  let running = false;
  const frame = () => {
    if (!running) return;
    handle = requestAnimationFrame(frame);
    tick(performance.now());
  };
  return {
    start() { running = true; handle = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(handle); },
    now: () => performance.now(),
  };
};

export function createPlayhead(beats: number, { onDone, driver = browserDriver }: { onDone?: () => void; driver?: Driver } = {}): Playhead {
  const total = totalMs(beats);
  const listeners = new Set<(s: Snapshot) => void>();
  let ms = 0;
  let speed = 1;
  let playing = false;
  let stop = () => {};

  const read = (): Snapshot => ({ ...readClock(ms, beats), playing });
  const emit = () => {
    const snapshot = read();
    for (const listener of listeners) listener(snapshot);
  };

  function start() {
    // Cleanup retires the callback before stopping: a late tick must not overwrite a seek or a pause.
    let live = true;
    let last = 0;
    const frames = driver((timestamp) => {
      if (!live) return;
      // A timestamp older than the last one (a frame stamped before the baseline) adds nothing.
      ms = Math.min(ms + Math.min(Math.max(timestamp - last, 0), MAX_FRAME_MS) * speed, total);
      last = Math.max(last, timestamp);
      if (ms < total) return emit();
      halt();
      emit();
      onDone?.();
    });
    last = frames.now();
    stop = () => { live = false; frames.stop(); };
    frames.start();
  }

  function halt() {
    stop();
    stop = () => {};
    playing = false;
  }

  /** Jumps to a time and carries on playing if it was. */
  function seek(to: number) {
    const was = playing;
    halt();
    ms = readClock(to, beats).ms;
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
      if (!(next > 0) || !Number.isFinite(next)) return;
      speed = next;
      if (!playing) return;
      halt();
      playing = true;
      start();
    },
  };
}
