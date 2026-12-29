// A download that never finishes is not a failure the browser reports: nothing rejects, so a figure waiting on it waits for ever.
// Each figure gives up after a patience of its own and shows the named placeholder; the load, if it ever lands, is ignored by that figure
// (and kept for the next one to mount). The two things a still waits for are held back separately here: the animal, then the drawing.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FighterGrid } from "./fighter-grid";
import { StillFigure } from "./still-figure";
import { forgetStills, STILL_PATIENCE_MS } from "./still-load";
import { hasRig } from "./rig/rigs/registry";
import traits from "../../../../api-server/server/traits.json";
import type { Animal } from "@workspace/api-client-react";

const seam = vi.hoisted(() => ({ hold: Promise.resolve() as Promise<void>, release: () => {} }));
// The animals' download is held until the test lets it through: a connection that has stalled, not one that has broken.
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  return { ...real, loadRigs: async (names: Parameters<typeof real.loadRigs>[0]) => { await seam.hold; return real.loadRigs(names); } };
});

const roster = traits as unknown as Animal[];
const lion = { name: "Lion", primary_weapon: "bite" as const };
const tiger = { name: "Tiger", primary_weapon: "claws" as const };
const state = (c: HTMLElement) => c.querySelector("[data-still]")?.getAttribute("data-still");
const states = () => [...document.querySelectorAll("[data-still]")].map((el) => el.getAttribute("data-still"));
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  forgetStills();
  seam.hold = new Promise<void>((resolve) => { seam.release = resolve; });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("a still whose animal never arrives", () => {
  it("waits a bounded time, then shows the named placeholder", async () => {
    expect(STILL_PATIENCE_MS).toBeGreaterThan(0);
    expect(STILL_PATIENCE_MS, "sooner than the live bout, which carries far more").toBeLessThan(8000);
    // Cold, on a phone at 4x CPU over 50 kB/s HTTP/1.1 with 2 s of latency, the last of twelve rigs arrives at about 6.4 s: that is slow, not stalled.
    expect(STILL_PATIENCE_MS, "longer than the slowest connection that still delivers").toBeGreaterThan(6500);
    const { container } = render(<StillFigure animal={lion} />);
    await settle();
    await wait(STILL_PATIENCE_MS - 1);
    expect(state(container)).toBe("loading");
    await wait(1);
    expect(state(container)).toBe("fallback");
    const placeholder = screen.getByRole("img", { name: "Lion" });
    expect(placeholder.hasAttribute("data-body"), "the old drawing is gone").toBe(false);
    expect(placeholder.getAttribute("viewBox")).toBe("0 0 240 140");
    expect(placeholder.querySelectorAll("polygon")).toHaveLength(0);
  });

  it("ignores the animal when it lands after the figure gave up, and leaves the next figure to draw it at once", async () => {
    const first = render(<StillFigure animal={lion} />);
    await settle();
    await wait(STILL_PATIENCE_MS);
    seam.release();
    await settle();
    await wait(1000);
    expect(state(first.container)).toBe("fallback");
    expect(vi.getTimerCount()).toBe(0);
    first.unmount();
    const { container } = render(<StillFigure animal={lion} />);
    expect(state(container), "what arrived late is kept").toBe("rig");
  });

  it("leaves no timer behind when the figure goes away, or when it is given another animal", async () => {
    const gone = render(<StillFigure animal={lion} />);
    await settle();
    gone.unmount();
    expect(vi.getTimerCount()).toBe(0);

    const { container, rerender } = render(<StillFigure animal={lion} />);
    await settle();
    await wait(STILL_PATIENCE_MS - 2000);
    rerender(<StillFigure animal={tiger} />);
    // The lion's patience would run out here; the tiger's has two seconds more to go.
    await wait(2500);
    expect(state(container), "the tiger is still being waited for").toBe("loading");
    expect(screen.getByRole("img", { name: "Tiger" })).toBeInTheDocument();
    await wait(STILL_PATIENCE_MS);
    expect(state(container)).toBe("fallback");
    expect(screen.getByRole("img", { name: "Tiger" })).toBeInTheDocument();
  });

  it("waits on a timer while the animal is on its way, and ends it when the animal arrives in time", async () => {
    const { container } = render(<StillFigure animal={lion} />);
    await settle();
    expect(vi.getTimerCount(), "the patience is running").toBeGreaterThan(0);
    seam.release();
    await settle();
    await wait(100);
    expect(state(container)).toBe("rig");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives every figure of a page the named placeholder, and keeps every tile a button", async () => {
    render(<FighterGrid list={roster} a="" b="" onPick={() => {}} />);
    await settle();
    // An animal with no rig yet is the placeholder from the start; the others wait for their download and then give up on it.
    expect(states()).toEqual(roster.map((x) => (hasRig(x.name) ? "loading" : "fallback")));
    await wait(STILL_PATIENCE_MS);
    expect(states()).toEqual(Array(roster.length).fill("fallback"));
    expect(screen.getAllByRole("button")).toHaveLength(roster.length);
  });
});
