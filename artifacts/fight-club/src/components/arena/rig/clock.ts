/**
 * The playhead contract: one time in ms for a whole bout, with the live bout's beat and phase timing
 * (bout-stage.tsx). Everything on screen is derived from this reading, so nothing can drift.
 */
/** The four moments a beat plays as, and the hold that follows the last beat. */
export type Phase = "approach" | "contact" | "recoil" | "settle" | "hold";

export const PHASE_MS = 750;
export const BEAT_MS = 4 * PHASE_MS;
/** The hold before the verdict. */
export const HOLD_MS = 1500;
export const CLOCK_PHASES = ["approach", "contact", "recoil", "settle"] as const satisfies readonly Phase[];
/** Where a paused step lands inside the contact moment: shorter than any hit-stop. */
export const STILL_MS = 44;

export type Reading = {
  ms: number;
  beat: number;
  phase: Phase;
  phaseMs: number;
  /** The last beat whose hit mark is showing; a beat's mark arrives with its contact. -1 for none. */
  marksThrough: number;
  done: boolean;
};

export const totalMs = (beats: number): number => (beats ? beats * BEAT_MS + HOLD_MS : 0);

export function readClock(time: number, beats: number): Reading {
  const total = totalMs(beats);
  const ms = Math.min(Math.max(time, 0), total);
  const beat = Math.max(0, Math.min(Math.floor(ms / BEAT_MS), beats - 1));
  const into = ms - beat * BEAT_MS;
  const holding = beats > 0 && into >= BEAT_MS;
  const phase: Phase = holding ? "hold" : CLOCK_PHASES[Math.floor(into / PHASE_MS)]!;
  return {
    ms, beat, phase,
    phaseMs: holding ? into - BEAT_MS : into % PHASE_MS,
    marksThrough: phase === "approach" ? beat - 1 : beat,
    done: total > 0 && ms === total,
  };
}

/** Where stepping to a beat lands: its approach when playing, its contact moment when paused. */
export const stepMs = (beat: number, playing: boolean): number => beat * BEAT_MS + (playing ? 0 : PHASE_MS + STILL_MS);
