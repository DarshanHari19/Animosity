// The drawing's own import (the kit) lands after the figure gave up: the figure keeps the placeholder, the kit is kept, and the next figure
// to mount draws its rig at once. (A file of its own: the mocked import is held for as long as a file lives.)
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StillFigure } from "./still-figure";
import { forgetStills, STILL_PATIENCE_MS, stillKit, stillReady } from "./still-load";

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

describe("a drawing that arrives after the figure gave up", () => {
  it("is ignored by that figure, kept, and drawn at once by the next", async () => {
    const first = render(<StillFigure animal={lion} />);
    await settle();
    await wait(STILL_PATIENCE_MS);
    expect(state(first.container)).toBe("fallback");
    expect(stillKit(), "not here yet").toBeNull();
    seam.release();
    await settle();
    await wait(1000);
    // It did arrive (the import was let go), and was kept ...
    expect(stillKit(), "the import was released").not.toBeNull();
    expect(stillReady("Lion")).toBe(true);
    // ... but the figure that gave up does not take it up,
    expect(state(first.container)).toBe("fallback");
    expect(vi.getTimerCount()).toBe(0);
    first.unmount();
    // and the next one to mount has it straight away.
    const { container } = render(<StillFigure animal={lion} />);
    expect(state(container)).toBe("rig");
    expect(screen.getByRole("img", { name: "Lion" })).toBeInTheDocument();
  });
});
