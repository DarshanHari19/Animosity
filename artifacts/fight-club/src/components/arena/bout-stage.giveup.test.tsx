// A stage that was given up on must not leave work running for a picture that will never show: with the real preload and the real lazy
// stage, a load that arrives after the time allowed finds nobody holding it and measures nothing.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoutStage } from "./bout-stage";
import { READY_TIMEOUT_MS } from "./rig/lazy-stage";
import { samplePose } from "./rig/pose";
import { crank } from "./rig/crank";
import type { Driver } from "./rig/playhead";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

const seam = vi.hoisted(() => ({ clock: null as null | Driver, open: () => {}, gate: Promise.resolve() }));
vi.mock("./rig/rig.css", () => ({}));
vi.mock("./rig/playhead", async (original) => {
  const real = await original<typeof import("./rig/playhead")>();
  return { ...real, createPlayhead: (beats: number, options = {}) => real.createPlayhead(beats, { ...options, driver: seam.clock! }) };
});
vi.mock("./rig/pose", async (original) => {
  const real = await original<typeof import("./rig/pose")>();
  return { ...real, samplePose: vi.fn(real.samplePose) };
});
// The animals' load is held until the test lets it through: a connection that is slow, not broken.
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  return { ...real, loadRigs: async (names: Parameters<typeof real.loadRigs>[0]) => { await seam.gate; return real.loadRigs(names); } };
});

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const sel: Selection = { a: red.name, b: blue.name, environment: "deep_water", mode: "forced_fight" };
const response = responseFixture();

const mount = (onVerdict = vi.fn()) => {
  render(<BoutStage sel={sel} red={{ ...red, mass_kg: 188 }} blue={{ ...blue, mass_kg: 270 }} response={response} error={null}
    onRetry={() => {}} reducedMotion={false} onVerdict={onVerdict} onChange={() => {}} />);
  return onVerdict;
};
const flush = async () => {
  for (let round = 0; round < 3; round++) {
    await vi.dynamicImportSettled();
    for (let tick = 0; tick < 50; tick++) await Promise.resolve();
  }
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  seam.clock = crank().driver;
  seam.gate = new Promise<void>((resolve) => { seam.open = resolve; });
  vi.mocked(samplePose).mockClear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("a load that arrives after the stage was given up on", () => {
  it("is held by nobody and measures nothing", async () => {
    mount();
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });
    expect(screen.getByTestId("stage-fallback")).toBeInTheDocument();
    seam.open();
    await act(flush);
    expect(vi.getTimerCount(), "no measuring is waiting to run").toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(vi.mocked(samplePose)).not.toHaveBeenCalled();
    expect(screen.getByTestId("stage-fallback")).toBeInTheDocument();
  });

  it("is measured as usual when the stage has not been given up on (the same load, in time)", async () => {
    mount();
    await flush();
    seam.open();
    await act(async () => { await flush(); await vi.advanceTimersByTimeAsync(2000); });
    expect(vi.mocked(samplePose).mock.calls.length).toBeGreaterThan(0);
  });
});
