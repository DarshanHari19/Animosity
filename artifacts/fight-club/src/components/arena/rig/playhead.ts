/**
 * The clock owner: the only thing that advances time. The stage and the lab only read it, so wiring the
 * live bout later means handing them a different owner.
 */
import { animateValue } from "framer-motion";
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

type Driver = NonNullable<Parameters<typeof animateValue<number>>[0]["driver"]>;

export function createPlayhead(beats: number, { onDone, driver }: { onDone?: () => void; driver?: Driver } = {}): Playhead {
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
    // Cleanup retires the callbacks before stopping: a late tick must not overwrite a seek or a pause.
    let live = true;
    const controls = animateValue({
      keyframes: [ms, total],
      // Speed is folded into the duration: Motion's own `speed` setter reads the wall clock, not the driver.
      duration: (total - ms) / speed,
      ease: "linear",
      driver,
      onUpdate: (value) => {
        if (!live) return;
        ms = value;
        emit();
      },
      onComplete: () => {
        if (!live) return;
        halt();
        ms = total;
        emit();
        onDone?.();
      },
    });
    stop = () => { live = false; controls.stop(); };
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
      speed = next;
      if (!playing) return;
      halt();
      playing = true;
      start();
    },
  };
}
