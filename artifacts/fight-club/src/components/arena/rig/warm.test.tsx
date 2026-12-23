// What the first stage on a page would otherwise find out for itself, done ahead while the VS screen shows.
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadBout } from "./lazy-stage";
import { samplePose } from "./pose";
import { layoutScene, warm } from "./scene";
import { loadRigs } from "./rigs/registry";

vi.mock("./pose", async (original) => {
  const real = await original<typeof import("./pose")>();
  return { ...real, samplePose: vi.fn(real.samplePose) };
});

const sampled = () => vi.mocked(samplePose).mock.calls.length;
const size = { width: 358, height: 340 };
afterEach(() => vi.useRealTimers());

describe("warming a pair of animals", () => {
  it("finds each one's reach a clip at a time, so that the first layout samples nothing", async () => {
    await loadRigs(["Orca", "Gorilla"]);
    const warming = warm(["Orca", "Gorilla"]);
    let slices = 0;
    while (!warming.next().done) slices++;
    // One step for each clip of each animal, not one lump.
    expect(slices).toBeGreaterThan(10);
    const found = sampled();
    expect(found).toBeGreaterThan(0);
    layoutScene(size, { species: "Orca", mass: 4860 }, { species: "Gorilla", mass: 160 }, "sand");
    expect(sampled()).toBe(found);
  });

  it("is a no-op for an animal already warmed", async () => {
    await loadRigs(["Orca"]);
    const before = sampled();
    expect(warm(["Orca"]).next().done).toBe(true);
    expect(sampled()).toBe(before);
  });
});

describe("loadBout", () => {
  it("starts warming once the animals are in, and doesn't make the stage wait for it", async () => {
    vi.useFakeTimers();
    vi.mocked(samplePose).mockClear();
    const loaded = await loadBout(["Lion", "Tiger"]);
    expect(typeof loaded.RigStage).toBe("function");
    // The fetch is done and nothing has been sampled yet: the warming is behind a timer.
    expect(sampled()).toBe(0);
    await vi.runAllTimersAsync();
    expect(sampled()).toBeGreaterThan(0);
    const found = sampled();
    layoutScene(size, { species: "Lion", mass: 188 }, { species: "Tiger", mass: 220 }, "sand");
    expect(sampled()).toBe(found);
  });

  it("does it behind one timer at a time, so that the page can paint in between", async () => {
    vi.useFakeTimers();
    await loadBout(["Orca", "Gorilla"]);
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    expect(vi.getTimerCount()).toBe(0);
  });
});
