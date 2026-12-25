import { afterEach, describe, expect, it, vi } from "vitest";
import { PHASES } from "../arena-stage";
import { BEAT_MS as LIVE_BEAT_MS, HOLD_MS as LIVE_HOLD_MS, PHASE_MS as LIVE_PHASE_MS } from "../bout-stage";
import { BEAT_MS, CLOCK_PHASES, HOLD_MS, PHASE_MS, readClock, totalMs } from "./clock";
import { crank } from "./crank";
import { createPlayhead, type Playhead, type Snapshot } from "./playhead";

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

describe("playhead time", () => {
  it("takes time from the timestamps, not from how many frames came", () => {
    for (const frame of [3, 16, 50, 125]) {
      const { head, clock } = make();
      head.play();
      clock.advance(1000, frame);
      expect(head.read().ms, `frame ${frame}`).toBeCloseTo(1000, 6);
    }
  });

  it("scales elapsed time by the speed and keeps the position when it changes", () => {
    const { head, clock } = make();
    head.setSpeed(2);
    head.play();
    clock.advance(500);
    expect(head.read().ms).toBeCloseTo(1000, 6);
    head.setSpeed(0.5);
    expect(head.read().ms).toBeCloseTo(1000, 6);
    clock.advance(400);
    expect(head.read().ms).toBeCloseTo(1200, 6);
  });

  it("ignores a speed that is not a positive number", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(200);
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) head.setSpeed(bad);
    clock.advance(200);
    expect(head.read().ms).toBeCloseTo(400, 6);
  });

  it("keeps the remainder across a pause, whatever the pause lasted", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(1000);
    head.pause();
    expect(head.read().ms).toBeCloseTo(1000, 6);
    clock.advance(60_000);
    head.play();
    clock.advance(500);
    expect(head.read().ms).toBeCloseTo(1500, 6);
  });

  it("counts a long frame in full when the tab is in front", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(4000, 400);
    expect(head.read().ms).toBeCloseTo(4000, 6);
    clock.advance(352, 352);
    expect(head.read().ms).toBeCloseTo(4352, 6);
  });

  it("ignores a timestamp that is not a number, and a seek to one", () => {
    const { head, clock, onDone } = make(1);
    head.play();
    clock.advance(100);
    const at = head.read().ms;
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) clock.tick(bad);
    expect(head.read()).toMatchObject({ ms: at, playing: true });
    head.pause();
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) head.seek(bad);
    expect(head.read().ms).toBe(at);
    head.play();
    clock.advance(100);
    expect(head.read().ms).toBeCloseTo(at + 100, 6);
    expect(Number.isNaN(head.read().ms)).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("does not complete from a seek to nothing: only when the time has reached the end", () => {
    const { head, clock, onDone } = make(1);
    head.seek(Number.NaN);
    head.play();
    clock.advance(200);
    expect(onDone).not.toHaveBeenCalled();
    expect(head.read()).toMatchObject({ ms: expect.any(Number), done: false, playing: true });
    expect(head.read().ms).toBeCloseTo(200, 6);
  });

  it("never runs backwards when a timestamp is older than the last one", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(300);
    const at = head.read().ms;
    clock.tick(clock.now - 100);
    expect(head.read().ms).toBe(at);
    clock.advance(100);
    expect(head.read().ms).toBeCloseTo(at + 100, 6);
  });

  it("completes exactly once and emits the end time, even when one frame overshoots", () => {
    const { head, clock, onDone, seen } = make(1);
    head.play();
    clock.advance(totalMs(1) - 30);
    clock.advance(200, 200);
    clock.advance(400, 200);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(head.read()).toMatchObject({ ms: totalMs(1), done: true, playing: false });
    expect(seen.filter((s) => s.ms === totalMs(1) && !s.playing && s.done).length).toBe(1);
    expect(clock.running).toBe(0);
  });

  describe("a tick already queued when a command arrives", () => {
    const stale = (command: (head: Playhead) => void) => {
      const rig = make();
      rig.head.play();
      rig.clock.advance(200);
      rig.clock.queue();
      command(rig.head);
      const before = rig.head.read();
      rig.clock.flush();
      return { ...rig, before };
    };

    it("falls through after a pause", () => {
      const { head, before } = stale((h) => h.pause());
      expect(head.read()).toEqual(before);
      expect(head.read()).toMatchObject({ playing: false });
      expect(head.read().ms).toBeCloseTo(200, 6);
    });

    it("falls through after a seek", () => {
      const { head, before, clock } = stale((h) => h.seek(5000));
      expect(head.read()).toEqual(before);
      expect(head.read().ms).toBe(5000);
      expect(clock.running).toBe(1);
    });

    it("falls through after a restart", () => {
      const { head, before, clock } = stale((h) => h.restart());
      expect(head.read()).toEqual(before);
      expect(head.read().ms).toBe(0);
      expect(clock.running).toBe(1);
    });

    it("is still the pending frame after a speed change, which cancels nothing: it counts at the new speed", () => {
      const { head, clock } = make();
      head.play();
      clock.advance(200);
      clock.queue();
      head.setSpeed(2);
      expect(head.read().ms).toBeCloseTo(200, 6);
      clock.flush();
      expect(head.read().ms).toBeCloseTo(232, 6);
      expect(clock.running).toBe(1);
    });

    it("falls through after a pause and a replay", () => {
      const { head, before, clock } = stale((h) => { h.pause(); h.play(); });
      expect(head.read()).toEqual(before);
      expect(head.read().ms).toBeCloseTo(200, 6);
      expect(clock.running).toBe(1);
    });
  });
});

describe("a command issued by a listener during a delivery", () => {
  /** Two listeners: the first runs `command` once when `when` says so; the second only records. */
  function twoListeners(beats: number, when: (s: Snapshot) => boolean, command: (head: Playhead) => void) {
    const rig = make(beats);
    rig.head.subscribe((s) => { // `make` already added a recorder; this is the commander
      if (!fired && when(s)) { fired = true; command(rig.head); }
    });
    let fired = false;
    const second: Snapshot[] = [];
    rig.head.subscribe((s) => second.push(s));
    return { ...rig, second, fired: () => fired };
  }
  const atEnd = (s: Snapshot) => s.done;
  const midRun = (s: Snapshot) => s.playing && s.ms > 0;

  it("lets a restart during the completion emit end the old delivery: no stale verdict, no onDone", () => {
    const rig = twoListeners(1, atEnd, (h) => h.restart());
    rig.head.play();
    rig.clock.advance(totalMs(1));
    expect(rig.fired()).toBe(true);
    expect(rig.second.at(-1)).toEqual(rig.head.read());
    expect(rig.second.at(-1)).toMatchObject({ ms: 0, playing: true, done: false });
    expect(rig.second.some((s) => s.done)).toBe(false);
    expect(rig.onDone).not.toHaveBeenCalled();
    rig.clock.advance(totalMs(1) + 100);
    expect(rig.onDone).toHaveBeenCalledTimes(1);
  });

  it("lets a seek during the completion emit end the old delivery", () => {
    const rig = twoListeners(1, atEnd, (h) => h.seek(1000));
    rig.head.play();
    rig.clock.advance(totalMs(1));
    expect(rig.second.at(-1)).toEqual(rig.head.read());
    expect(rig.second.at(-1)).toMatchObject({ ms: 1000, playing: false });
    expect(rig.second.some((s) => s.done)).toBe(false);
    expect(rig.onDone).not.toHaveBeenCalled();
  });

  it("keeps the verdict when a pause arrives during the completion emit, since the bout had already stopped", () => {
    const rig = twoListeners(1, atEnd, (h) => h.pause());
    rig.head.play();
    rig.clock.advance(totalMs(1) + 100);
    expect(rig.second.at(-1)).toMatchObject({ ms: totalMs(1), done: true, playing: false });
    expect(rig.onDone).toHaveBeenCalledTimes(1);
  });

  for (const [name, command, expected] of [
    ["restart", (h: Playhead) => h.restart(), { ms: 0, playing: true }],
    ["seek", (h: Playhead) => h.seek(5000), { ms: 5000, playing: true }],
    ["pause", (h: Playhead) => h.pause(), { playing: false }],
  ] as const) {
    it(`lets a ${name} during a mid-run tick end that delivery: the second listener never ends on the old tick`, () => {
      const rig = twoListeners(3, midRun, command);
      rig.head.play();
      rig.clock.advance(16);
      expect(rig.fired()).toBe(true);
      expect(rig.second.at(-1)).toEqual(rig.head.read());
      expect(rig.second.at(-1)).toMatchObject(expected);
      rig.clock.advance(48);
      expect(rig.second.at(-1)).toEqual(rig.head.read());
    });
  }
});

describe("a speed change", () => {
  it("never delivers, so a listener that sets the speed on every tick cannot loop", () => {
    const { head, clock } = make();
    const second: Snapshot[] = [];
    head.subscribe((s) => { if (s.playing && s.ms >= 16) head.setSpeed(2); });
    head.subscribe((s) => second.push(s));
    head.play();
    expect(() => clock.advance(500)).not.toThrow();
    // 16 ms at speed 1, then the rest at speed 2.
    expect(head.read().ms).toBeCloseTo(16 + (500 - 16) * 2, 6);
    expect(second.at(-1)).toEqual(head.read());
    expect(second.length).toBe(1 + Math.ceil(500 / 16));
  });

  it("changes nothing a listener can see: no snapshot, and the delivery in progress goes on", () => {
    const { head, clock } = make();
    const second: Snapshot[] = [];
    let fired = false;
    head.subscribe((s) => { if (!fired && s.playing && s.ms > 0) { fired = true; head.setSpeed(3); } });
    head.subscribe((s) => second.push(s));
    head.play();
    const before = second.length;
    clock.advance(16);
    expect(second.length).toBe(before + 1);
    expect(second.at(-1)).toMatchObject({ ms: 16, playing: true });
    const seen = vi.fn();
    head.subscribe(seen);
    head.setSpeed(3);
    head.setSpeed(0.5);
    expect(seen).not.toHaveBeenCalled();
  });

  it("keeps the position exact: time so far counts at the old speed, the rest at the new", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(7, 7);
    head.setSpeed(3);
    expect(head.read().ms).toBe(7);
    clock.advance(10, 10);
    expect(head.read().ms).toBeCloseTo(37, 6);
    head.setSpeed(1);
    clock.advance(5, 5);
    expect(head.read().ms).toBeCloseTo(42, 6);
  });

  it("is a no-op for the speed it already has", () => {
    const { head, clock } = make();
    head.play();
    clock.advance(100);
    const seen = vi.fn();
    head.subscribe(seen);
    head.setSpeed(1);
    expect(seen).not.toHaveBeenCalled();
    clock.advance(100);
    expect(head.read().ms).toBeCloseTo(200, 6);
  });
});

describe("a seek that changes nothing", () => {
  it("to the end, from a completion listener, leaves the verdict to be delivered", () => {
    const { head, clock, onDone } = make(1);
    head.subscribe((s) => { if (s.done) head.seek(head.total); });
    head.play();
    clock.advance(totalMs(1));
    expect(head.read()).toMatchObject({ ms: totalMs(1), done: true, playing: false });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("while stopped at the position it already holds neither notifies nor halts anything", () => {
    const { head, clock } = make();
    head.seek(500);
    const seen = vi.fn();
    head.subscribe(seen);
    head.seek(500);
    expect(seen).not.toHaveBeenCalled();
    head.play();
    clock.advance(100);
    expect(head.read().ms).toBeCloseTo(600, 6);
  });

  it("still cancels the verdict when it moves away from the end, and a replay still does too", () => {
    const away = make(1);
    away.head.subscribe((s) => { if (s.done) away.head.seek(1000); });
    away.head.play();
    away.clock.advance(totalMs(1));
    expect(away.onDone).not.toHaveBeenCalled();
    const again = make(1);
    again.head.subscribe((s) => { if (s.done) again.head.play(); });
    again.head.play();
    again.clock.advance(totalMs(1));
    expect(again.onDone).not.toHaveBeenCalled();
    expect(again.head.read()).toMatchObject({ ms: 0, playing: true });
  });
});

describe("a listener that throws", () => {
  const boom = () => { throw new Error("Fictional listener failure"); };
  const withBadListener = () => {
    const clock = crank();
    const onDone = vi.fn(), onListenerError = vi.fn();
    const head = createPlayhead(2, { onDone, onListenerError, driver: clock.driver });
    head.subscribe(boom);
    const seen: Snapshot[] = [];
    head.subscribe((s) => seen.push(s));
    return { clock, head, onDone, onListenerError, seen };
  };

  it("does not stop the others from being told, and the failure is reported, not lost", () => {
    const { clock, head, onListenerError, seen } = withBadListener();
    head.play();
    clock.advance(100);
    expect(seen.length).toBeGreaterThan(1);
    expect(onListenerError).toHaveBeenCalled();
    expect(onListenerError.mock.calls[0]![0]).toEqual(new Error("Fictional listener failure"));
  });

  it("still gives the verdict on the last frame", () => {
    const { clock, head, onDone, seen } = withBadListener();
    head.play();
    clock.advance(totalMs(2));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(seen.at(-1)).toMatchObject({ done: true, playing: false });
    expect(clock.running).toBe(0);
  });

  it("still pauses when the pause is announced to it", () => {
    const { clock, head } = withBadListener();
    head.play();
    clock.advance(500);
    expect(() => head.pause()).not.toThrow();
    expect(head.read().playing).toBe(false);
    expect(clock.running).toBe(0);
  });
});

describe("reporting a listener that throws", () => {
  const boom = () => { throw new Error("Fictional listener failure"); };
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("tells the console once for a listener that keeps throwing, not once for every frame, in development", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const clock = crank();
    const head = createPlayhead(2, { driver: clock.driver });
    head.subscribe(boom);
    head.play();
    clock.advance(totalMs(2));
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("tells once for each listener that throws, and the reporter given is held to the same", () => {
    const clock = crank();
    const reporter = vi.fn();
    const head = createPlayhead(2, { driver: clock.driver, onListenerError: reporter });
    head.subscribe(() => boom());
    head.subscribe(() => boom());
    head.play();
    clock.advance(1000);
    expect(reporter).toHaveBeenCalledTimes(2);
  });

  it("says nothing to the console in production", () => {
    vi.stubEnv("DEV", false);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const clock = crank();
    const onDone = vi.fn();
    const head = createPlayhead(2, { driver: clock.driver, onDone });
    head.subscribe(boom);
    head.play();
    clock.advance(totalMs(2));
    expect(log).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is not interrupted by a reporter that throws: the others are told and the verdict is given, on the last frame", () => {
    const clock = crank();
    const onDone = vi.fn();
    const head = createPlayhead(2, { driver: clock.driver, onDone, onListenerError: () => { throw new Error("Fictional reporter failure"); } });
    const seen: Snapshot[] = [];
    head.subscribe(boom);
    head.subscribe((s) => seen.push(s));
    head.play();
    expect(() => clock.advance(totalMs(2))).not.toThrow();
    expect(seen.at(-1)).toMatchObject({ done: true, playing: false });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
