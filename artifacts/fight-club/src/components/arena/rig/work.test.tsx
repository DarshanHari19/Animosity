// The one place background work is scheduled: shared by key, a short slice at a time behind a timer, and only while someone needs it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { job } from "./work";

/** Time that moves only when the test says so, plus `perStep` ms each time a step runs. */
let now = 0;
const clockOf = (perStep: number) => {
  now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  return () => { now += perStep; };
};

function counting(total: number, tick: () => void) {
  const state = { ran: 0, made: 0 };
  const make = function* () { state.made++; for (let i = 0; i < total; i++) { tick(); state.ran++; yield; } };
  return { state, make };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("background work", () => {
  it("does nothing until someone holds it, then does a slice at a time behind one timer", async () => {
    const { state, make } = counting(10, clockOf(3));
    const mine = job("slices", make);
    expect(vi.getTimerCount()).toBe(0);
    mine.retain();
    expect(state.ran).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    // A slice is cut at 8 ms: three steps of 3 ms, not all ten.
    expect(state.ran).toBeGreaterThan(0);
    expect(state.ran).toBeLessThan(10);
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    expect(state.ran).toBe(10);
    await mine.finished;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("runs the work once for everyone who asks for it, and resolves them all together", async () => {
    const { state, make } = counting(6, clockOf(1));
    const first = job("shared", make), second = job("shared", make), third = job("shared", make);
    expect(second).toBe(first);
    expect(third.finished).toBe(first.finished);
    first.retain(); second.retain(); third.retain();
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    await first.finished;
    expect(state.made).toBe(1);
    expect(state.ran).toBe(6);
  });

  it("stops when the last holder lets go, leaves no timer behind, and picks up where it was when someone asks again", async () => {
    const { state, make } = counting(40, clockOf(3));
    const mine = job("cancel", make);
    const one = mine.retain(), two = mine.retain();
    await vi.advanceTimersByTimeAsync(0);
    const first = state.ran;
    expect(first).toBeGreaterThan(0);
    one();
    expect(vi.getTimerCount()).toBe(1);
    two();
    two();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(state.ran).toBe(first);
    const again = mine.retain();
    await vi.runAllTimersAsync();
    await mine.finished;
    expect(state.ran).toBe(40);
    expect(state.made).toBe(1);
    again();
  });

  it("keeps a finished job's answer: asking again does no work and finishes at once", async () => {
    const { state, make } = counting(3, clockOf(1));
    const mine = job("done", make);
    mine.retain();
    await vi.runAllTimersAsync();
    await mine.finished;
    const later = job("done", make);
    later.retain();
    expect(vi.getTimerCount()).toBe(0);
    await later.finished;
    expect(state).toEqual({ ran: 3, made: 1 });
  });

  it("finishes, not fails, a job whose steps throw, so nothing waiting on it hangs", async () => {
    const mine = job("throws", function* () { yield; throw new Error("Fictional failure"); });
    mine.retain();
    await vi.runAllTimersAsync();
    await expect(mine.finished).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
