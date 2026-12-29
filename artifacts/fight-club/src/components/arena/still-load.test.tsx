import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAWS_PER_FRAME, drawTurn, reserveDraw } from "./still-load";

beforeEach(() => { vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout"] }); });
afterEach(() => { vi.useRealTimers(); });

/** How many of the turns asked for have come round. */
function counter(n: number) {
  let done = 0;
  for (let i = 0; i < n; i++) void drawTurn().then(() => { done++; });
  return () => done;
}
const frame = async () => { await vi.advanceTimersByTimeAsync(16); };

describe("drawTurn", () => {
  it("lets only a few figures draw in each frame, so a page of them never makes one long task", async () => {
    expect(DRAWS_PER_FRAME).toBeGreaterThanOrEqual(2);
    expect(DRAWS_PER_FRAME).toBeLessThanOrEqual(6);
    const done = counter(14);
    expect(done()).toBe(0); // never within the frame that asked
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) { await frame(); seen.push(done()); }
    expect(seen).toEqual(Array.from({ length: 5 }, (_, i) => Math.min(DRAWS_PER_FRAME * (i + 1), 14)));
  });

  it("serves them in the order they asked, so what is on top of the page draws first", async () => {
    const order: number[] = [];
    for (let i = 0; i < 9; i++) void drawTurn().then(() => order.push(i));
    for (let i = 0; i < 4; i++) await frame();
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("goes quiet when the queue is empty, and starts again for the next to ask", async () => {
    const first = counter(2);
    await frame();
    expect(first()).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
    const second = counter(1);
    expect(second()).toBe(0);
    await frame();
    expect(second()).toBe(1);
  });
});

describe("reserveDraw", () => {
  /** A place in the queue for a figure that will draw when it is let, with a note of when it did. */
  const place = (name: string, drawn: string[]) => reserveDraw(() => { drawn.push(name); });

  it("serves them in the order they were reserved, not the order they became ready", async () => {
    const drawn: string[] = [];
    const slots = ["a", "b", "c", "d", "e", "f"].map((name) => place(name, drawn));
    for (const slot of [...slots].reverse()) slot.ready();
    await frame();
    expect(drawn).toEqual(["a", "b", "c", "d"]);
    await frame();
    expect(drawn).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("does not make those that are ready wait for one that is not", async () => {
    const drawn: string[] = [];
    const [first, ...rest] = ["a", "b", "c", "d", "e"].map((name) => place(name, drawn));
    for (const slot of rest) slot.ready();
    await frame();
    expect(drawn).toEqual(["b", "c", "d", "e"]);
    first!.ready();
    await frame();
    expect(drawn).toEqual(["b", "c", "d", "e", "a"]);
  });

  it("never lets a cancelled one draw, and gives up the frame when none is left", async () => {
    const drawn: string[] = [];
    const [a, b] = [place("a", drawn), place("b", drawn)];
    a.ready();
    b.ready();
    expect(vi.getTimerCount()).toBe(1);
    a.cancel();
    expect(vi.getTimerCount(), "b still wants it").toBe(1);
    b.cancel();
    expect(vi.getTimerCount(), "nobody does").toBe(0);
    await frame();
    expect(drawn).toEqual([]);
  });

  it("waits for no frame while nothing is ready, and for one as soon as something is", async () => {
    const drawn: string[] = [];
    const a = place("a", drawn);
    expect(vi.getTimerCount()).toBe(0);
    a.ready();
    expect(vi.getTimerCount()).toBe(1);
    await frame();
    expect(drawn).toEqual(["a"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
