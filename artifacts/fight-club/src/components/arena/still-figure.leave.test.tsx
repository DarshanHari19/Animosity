// Leaving a page must leave nothing behind for it: a figure that is gone has no use for the picture that arrives late, so no frame
// is asked for on its behalf, and one it already asked for is given back.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import traits from "../../../../api-server/server/traits.json";
import { FighterGrid } from "./fighter-grid";
import { StillFigure } from "./still-figure";
import { forgetStills } from "./still-load";

const seam = vi.hoisted(() => ({ hold: Promise.resolve() as Promise<void>, release: () => {} }));
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  return { ...real, loadRigs: async (names: Parameters<typeof real.loadRigs>[0]) => { await seam.hold; return real.loadRigs(names); } };
});

const roster = traits as unknown as Animal[];
const lion = { name: "Lion", primary_weapon: "bite" as const };
let frames: ReturnType<typeof vi.fn<() => void>>;
const settle = () => act(async () => { for (let i = 0; i < 3; i++) await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  frames = vi.fn<() => void>();
  const ask = globalThis.requestAnimationFrame;
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => { frames(); return ask(run); });
  forgetStills();
  seam.hold = new Promise<void>((resolve) => { seam.release = resolve; });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("a figure that has gone by the time its animal arrives", () => {
  it("asks for no frame to be drawn in", async () => {
    const { unmount } = render(<StillFigure animal={lion} />);
    await settle();
    unmount();
    seam.release();
    await settle();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(frames).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks for none for a whole page of them left behind", async () => {
    const { unmount } = render(<FighterGrid list={roster} a="" b="" onPick={() => {}} />);
    await settle();
    unmount();
    seam.release();
    await settle();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(frames).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives back the frame it was waiting for when it goes between the animal's arrival and its turn", async () => {
    seam.release();
    const { unmount } = render(<StillFigure animal={lion} />);
    await settle();
    // Loaded, and waiting for its turn to come round.
    expect(frames).toHaveBeenCalled();
    expect(vi.getTimerCount(), "a frame is waiting").toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount(), "and it is let go").toBe(0);
  });
});
