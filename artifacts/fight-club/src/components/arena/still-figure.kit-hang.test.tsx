// The same patience for the other half of what a still waits for: the drawing's own import (the kit) never finishing.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StillFigure } from "./still-figure";
import { forgetStills, STILL_PATIENCE_MS } from "./still-load";

const seam = vi.hoisted(() => ({ hold: Promise.resolve() as Promise<void>, release: () => {} }));
vi.mock("./rig/still-kit", async (original) => { await seam.hold; return original(); });

const lion = { name: "Lion", primary_weapon: "bite" as const };
const state = (c: HTMLElement) => c.querySelector("[data-still]")?.getAttribute("data-still");
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  forgetStills();
  seam.hold = new Promise<void>((resolve) => { seam.release = resolve; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a still whose drawing never arrives", () => {
  it("waits a bounded time, then shows the old drawing with its name", async () => {
    const { container } = render(<StillFigure animal={lion} />);
    await settle();
    await wait(STILL_PATIENCE_MS - 1);
    expect(state(container)).toBe("loading");
    await wait(1);
    expect(state(container)).toBe("fallback");
    expect(screen.getByRole("img", { name: "Lion" }).getAttribute("data-body")).toBe("cat");
  });

  it("ignores the drawing when it lands after the figure gave up, and leaves no timer", async () => {
    const { container } = render(<StillFigure animal={lion} />);
    await settle();
    await wait(STILL_PATIENCE_MS);
    seam.release();
    await settle();
    await wait(1000);
    expect(state(container)).toBe("fallback");
    expect(vi.getTimerCount()).toBe(0);
  });
});
