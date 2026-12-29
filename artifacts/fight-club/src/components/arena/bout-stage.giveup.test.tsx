// A stage that was given up on must not leave work running for a picture that will never show: with the real preload and the real lazy
// stage, a load that arrives after the time allowed finds nobody holding it and measures nothing.
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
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
const response = responseFixture();
// What has been measured for an animal stays measured for the page's life, so each test fights its own two animals, on the ocean (where
// every animal floats and is measured twice over): none of them has been seen by an earlier test.
const PAIRS = [["Lion", "Grizzly bear"], ["Tiger", "Polar bear"], ["Orca", "Great white shark"], ["Gorilla", "Rhinoceros"], ["Hippopotamus", "Komodo dragon"]] as const;
let next = 0;

const mount = (more: Partial<ComponentProps<typeof BoutStage>> = {}) => {
  const [a, b] = PAIRS[next++]!;
  const sel: Selection = { a, b, environment: "deep_water", mode: "forced_fight" };
  const beats = response.beats.map((beat) => ({ ...beat, animal: beat.animal === red.name ? a : beat.animal === blue.name ? b : beat.animal }));
  const onVerdict = vi.fn();
  render(<BoutStage sel={sel} red={{ ...red, name: a, mass_kg: 188 }} blue={{ ...blue, name: b, mass_kg: 270 }} response={{ ...response, beats }} error={null}
    onRetry={() => {}} reducedMotion={false} onVerdict={onVerdict} onChange={() => {}} {...more} />);
  return onVerdict;
};
const flush = async () => {
  for (let round = 0; round < 10; round++) {
    await vi.dynamicImportSettled();
    await new Promise((resolve) => setImmediate(resolve));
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
    await act(flush);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(vi.mocked(samplePose).mock.calls.length).toBeGreaterThan(0);
  });
});

describe("a bout that will never show the stage", () => {
  const quiet = async () => {
    await flush();
    seam.open();
    await act(flush);
    expect(vi.getTimerCount(), "no measuring is waiting to run").toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(vi.mocked(samplePose)).not.toHaveBeenCalled();
  };

  it("measures nothing for a response whose narration failed, when the animals arrive afterwards", async () => {
    mount({ response: { ...response, beats: [], narration_status: "unavailable", narration_reason: "NARRATION_FAILED" } });
    expect(screen.getByTestId("text-narration-unavailable")).toBeInTheDocument();
    await quiet();
  });

  it("measures nothing for a request that failed, when the animals arrive afterwards", async () => {
    mount({ response: null, error: "Network down" });
    expect(screen.getByTestId("status-fight-error")).toBeInTheDocument();
    await quiet();
  });

  it("does measure while the fight is still being scored (the preload is the point of holding the claim)", async () => {
    mount({ response: null });
    await flush();
    seam.open();
    await act(flush);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(vi.mocked(samplePose).mock.calls.length).toBeGreaterThan(0);
  });
});

// The two tests above mount straight into a state that never shows the stage, so they never see the claim being held and then let go.
// This is the transition that matters: a fight is being scored (the claim is held, the animals' load is still on its way), and then it
// comes back with no story, or fails. The claim must go with it, so the load that lands afterwards finds nobody holding it.
// Measured reach persists for the page's life, so each test has a pair none of the tests before it has measured, in the way it will
// be measured: the first on two animals nobody has seen; the second on swimmers in the shallows, where they float, and an animal's
// float is measured once for each kind of floor (every other test floats them in deep water).
describe("a fight that stops being scored while its animals are still arriving", () => {
  const LATE = [
    { a: "African bush elephant", b: "Saltwater crocodile", environment: "deep_water" },
    { a: "Orca", b: "Great white shark", environment: "shallow_water" },
  ] as const;
  let late = 0;

  // The bout on screen, rendered again with whatever came back; the same component, so its effects see the change and not a new mount.
  const scored = () => {
    const { a, b, environment } = LATE[late++]!;
    const sel: Selection = { a, b, environment, mode: "forced_fight" };
    const beats = response.beats.map((beat) => ({ ...beat, animal: beat.animal === red.name ? a : beat.animal === blue.name ? b : beat.animal }));
    const props = (over: Partial<ComponentProps<typeof BoutStage>>): ComponentProps<typeof BoutStage> => ({
      sel, red: { ...red, name: a, mass_kg: 188 }, blue: { ...blue, name: b, mass_kg: 270 }, response: { ...response, beats }, error: null,
      onRetry: () => {}, reducedMotion: false, onVerdict: vi.fn(), onChange: () => {}, ...over,
    });
    const view = render(<BoutStage {...props({ response: null })} />);
    return { again: (over: Partial<ComponentProps<typeof BoutStage>>) => view.rerender(<BoutStage {...props(over)} />) };
  };
  const quiet = async () => {
    seam.open();
    await act(flush);
    expect(vi.getTimerCount(), "no measuring is waiting to run").toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(vi.mocked(samplePose)).not.toHaveBeenCalled();
  };

  it("measures nothing once the narration has failed, when the animals arrive afterwards", async () => {
    const view = scored();
    await flush();
    view.again({ response: { ...response, beats: [], narration_status: "unavailable", narration_reason: "NARRATION_FAILED" } });
    expect(screen.getByTestId("text-narration-unavailable")).toBeInTheDocument();
    await quiet();
  });

  it("measures nothing once the request has failed, when the animals arrive afterwards", async () => {
    const view = scored();
    await flush();
    view.again({ response: null, error: "Network down" });
    expect(screen.getByTestId("status-fight-error")).toBeInTheDocument();
    await quiet();
  });
});
