import { describe, expect, it, vi } from "vitest";
import { PHASES } from "../arena-stage";
import { BEAT_MS as LIVE_BEAT_MS, HOLD_MS as LIVE_HOLD_MS, PHASE_MS as LIVE_PHASE_MS } from "../bout-stage";
import { BEAT_MS, CLOCK_PHASES, HOLD_MS, PHASE_MS, readClock, totalMs } from "./clock";
import { crank } from "./crank";
import { createPlayhead, type Snapshot } from "./playhead";

function make(beats = 3) {
  const clock = crank();
  const onDone = vi.fn();
  const head = createPlayhead(beats, { onDone, driver: clock.driver });
  const seen: Snapshot[] = [];
  head.subscribe((s) => seen.push(s));
  return { clock, onDone, head, seen };
}

describe("clock", () => {
  it("uses the live bout's beat, phase and hold timing", () => {
    expect([PHASE_MS, BEAT_MS, HOLD_MS]).toEqual([LIVE_PHASE_MS, LIVE_BEAT_MS, LIVE_HOLD_MS]);
    expect(CLOCK_PHASES).toEqual(PHASES);
    expect(totalMs(3)).toBe(3 * LIVE_BEAT_MS + LIVE_HOLD_MS);
    expect(totalMs(0)).toBe(0);
  });

  it("derives beat and phase from the time alone", () => {
    expect(readClock(0, 3)).toMatchObject({ beat: 0, phase: "approach", phaseMs: 0 });
    expect(readClock(750, 3)).toMatchObject({ beat: 0, phase: "contact", phaseMs: 0 });
    expect(readClock(1600, 3)).toMatchObject({ beat: 0, phase: "recoil", phaseMs: 100 });
    expect(readClock(2999, 3)).toMatchObject({ beat: 0, phase: "settle" });
    expect(readClock(3000, 3)).toMatchObject({ beat: 1, phase: "approach" });
    expect(readClock(9000, 3)).toMatchObject({ beat: 2, phase: "hold", done: false });
    expect(readClock(10500, 3)).toMatchObject({ beat: 2, phase: "hold", done: true });
  });

  it("clamps outside the bout", () => {
    expect(readClock(-5, 3)).toEqual(readClock(0, 3));
    expect(readClock(99999, 3)).toEqual(readClock(10500, 3));
    expect(readClock(10, 0)).toMatchObject({ ms: 0, beat: 0, done: false });
  });

  it("counts hit marks the way the live bout does: a beat lands after its approach", () => {
    expect(readClock(3100, 3).marksThrough).toBe(0);
    expect(readClock(3750, 3).marksThrough).toBe(1);
    expect(readClock(100, 3).marksThrough).toBe(-1);
    expect(readClock(9100, 3).marksThrough).toBe(2);
  });
});

describe("playhead", () => {
  it("starts paused at the top and only moves when played", () => {
    const { head, clock } = make();
    clock.advance(500);
    expect(head.read()).toMatchObject({ ms: 0, playing: false });
    head.play();
    clock.advance(800);
    expect(head.read().ms).toBeCloseTo(800, -1.5);
    expect(head.read()).toMatchObject({ phase: "contact", playing: true });
  });

  it("pauses where it is and resumes from there", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(1000);
    head.pause();
    const at = head.read().ms;
    clock.advance(2000);
    expect(head.read().ms).toBe(at);
    expect(clock.running).toBe(0);
    head.play();
    clock.advance(500);
    expect(head.read().ms).toBeCloseTo(at + 500, -1.5);
  });

  it("seeks while playing without a late tick overwriting it", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(100);
    head.seek(5000);
    expect(head.read().ms).toBe(5000);
    clock.advance(160);
    expect(head.read().ms).toBeCloseTo(5160, -1.5);
    head.pause();
    head.seek(200);
    clock.advance(400);
    expect(head.read().ms).toBe(200);
  });

  it("steps by beat: to the contact moment when paused, to the approach when playing", () => {
    const { head, clock } = make();
    head.step(1);
    expect(head.read()).toMatchObject({ beat: 1, phase: "contact", playing: false });
    head.step(-1);
    expect(head.read()).toMatchObject({ beat: 0, phase: "contact" });
    head.step(-1);
    expect(head.read().beat).toBe(0);
    head.play();
    head.step(1);
    expect(head.read()).toMatchObject({ beat: 1, phase: "approach", ms: BEAT_MS, playing: true });
    clock.advance(100);
    head.step(1);
    head.step(1);
    expect(head.read().beat).toBe(2);
  });

  it("completes once: stops at the end, after the verdict hold", () => {
    const { head, clock, onDone } = make(2);
    head.play();
    clock.advance(totalMs(2) - 100);
    expect(onDone).not.toHaveBeenCalled();
    expect(head.read()).toMatchObject({ phase: "hold", done: false });
    clock.advance(400);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(head.read()).toMatchObject({ ms: totalMs(2), done: true, playing: false });
    expect(clock.running).toBe(0);
  });

  it("restarts from the top, playing, and can complete again", () => {
    const { head, clock, onDone } = make(1);
    head.play();
    clock.advance(totalMs(1) + 100);
    head.restart();
    expect(head.read()).toMatchObject({ ms: 0, playing: true, done: false });
    clock.advance(totalMs(1) + 100);
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it("plays from the top when play is pressed at the end", () => {
    const { head } = make(1);
    head.seek(totalMs(1));
    head.play();
    expect(head.read()).toMatchObject({ ms: 0, playing: true });
  });

  it("does not call done for a scrub to the end", () => {
    const { head, onDone } = make(1);
    head.seek(totalMs(1));
    expect(onDone).not.toHaveBeenCalled();
  });

  it("changes speed in place", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(400);
    head.setSpeed(0.5);
    clock.advance(400);
    expect(head.read().ms).toBeCloseTo(600, -1.5);
  });

  it("stays idle with no beats", () => {
    const { head, clock, onDone } = make(0);
    head.play();
    head.step(1);
    head.restart();
    clock.advance(1000);
    expect(head.read()).toMatchObject({ ms: 0, playing: false, done: false });
    expect(onDone).not.toHaveBeenCalled();
  });

  it("tells subscribers about every change until they leave", () => {
    const { head, clock } = make();
    const fn = vi.fn();
    const leave = head.subscribe(fn);
    head.seek(100);
    expect(fn).toHaveBeenLastCalledWith(expect.objectContaining({ ms: 100 }));
    head.play();
    clock.advance(48);
    const calls = fn.mock.calls.length;
    leave();
    clock.advance(48);
    expect(fn.mock.calls.length).toBe(calls);
  });
});
