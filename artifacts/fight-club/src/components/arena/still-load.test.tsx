import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAWS_PER_FRAME, drawTurn } from "./still-load";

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
