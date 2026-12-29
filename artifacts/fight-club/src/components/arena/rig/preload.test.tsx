// Getting a bout ready: one load and one piece of measuring for every page that asks, handed back when nobody wants it,
// and everything a first layout will ask for measured before the stage is mounted. Each test starts from cold modules.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Species } from "./types";

vi.mock("./pose", async (original) => {
  const real = await original<typeof import("./pose")>();
  return { ...real, samplePose: vi.fn(real.samplePose) };
});

// The fault the failing tests inject: the fetch of the animals fails. (An animal with no rig yet is not a failure: see preload.no-rig.test.tsx.)
vi.mock("./rigs/registry", async (original) => {
  const real = await original<typeof import("./rigs/registry")>();
  return { ...real, loadRigs: vi.fn(real.loadRigs) };
});
/** The next `times` fetches of animals fail, the ones after them work. Needs the modules `cold()` just loaded. */
async function failNext(times: number) {
  const { loadRigs } = await import("./rigs/registry");
  for (let n = 0; n < times; n++) vi.mocked(loadRigs).mockRejectedValueOnce(new Error("Fictional network failure"));
}

async function cold() {
  vi.resetModules();
  const preload = await import("./preload");
  const scene = await import("./scene");
  const pose = await import("./pose");
  vi.mocked(pose.samplePose).mockClear();
  const sampled = () => vi.mocked(pose.samplePose).mock.calls.length;
  const layout = (red: Species, blue: Species, terrain: "sand" | "shallows" | "ocean") => {
    const before = sampled();
    scene.layoutScene({ width: 358, height: 340 }, { species: red, mass: 100 }, { species: blue, mass: 200 }, terrain);
    return sampled() - before;
  };
  return { ...preload, sampled, layout };
}

/** Lets every import already asked for arrive, and the promises behind them run, without running any timer. */
const settle = async () => {
  for (let round = 0; round < 3; round++) {
    await vi.dynamicImportSettled();
    for (let tick = 0; tick < 50; tick++) await Promise.resolve();
  }
};
/** "done" or "pending" for a promise, as it stands once the promises behind it have run. */
const pending = async (promise: Promise<unknown>) => {
  let state = "pending";
  promise.then(() => { state = "done"; }, () => { state = "done"; });
  for (let tick = 0; tick < 50; tick++) await Promise.resolve();
  return state;
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("one load for every page that asks", () => {
  it("gives the same load to each, and measures once: three claims cost what one does", async () => {
    const one = await cold();
    const only = one.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    await vi.runAllTimersAsync();
    await only.ready;
    const single = one.sampled();
    expect(single).toBeGreaterThan(0);

    const many = await cold();
    const claims = [1, 2, 3].map(() => many.claimBout(["Lion", "Tiger"], "sand"));
    expect(claims[1]!.ready).toBe(claims[0]!.ready);
    expect(claims[2]!.ready).toBe(claims[0]!.ready);
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    await claims[0]!.ready;
    expect(many.sampled()).toBe(single);
    claims.forEach((c) => c.release());
  });

  it("shares what is already done with a claim that joins part-way, as the arena does when the bell is rung at once", async () => {
    const alone = await cold();
    const only = alone.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    await vi.runAllTimersAsync();
    await only.ready;
    const single = alone.sampled();

    const joined = await cold();
    let tick = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (tick += 4));
    const vs = joined.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    await vi.advanceTimersToNextTimerAsync();
    const partway = joined.sampled();
    expect(partway).toBeGreaterThan(0);
    expect(partway).toBeLessThan(single);
    // The VS screen is left and the arena's claim made in the same moment: the work goes on from where it was, once.
    const arena = joined.claimBout(["Lion", "Tiger"], "sand");
    vs.release();
    expect(arena.ready).toBe(vs.ready);
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    await arena.ready;
    expect(joined.sampled()).toBe(single);
    vi.restoreAllMocks();
  });

  it("is not ready until the measuring is done, so a stage mounted on it samples nothing", async () => {
    const bout = await cold();
    const claim = bout.claimBout(["Hippopotamus", "Grizzly bear"], "sand");
    await settle();
    expect(await pending(claim.ready)).toBe("pending");
    await vi.runAllTimersAsync();
    expect(await pending(claim.ready)).toBe("done");
    const found = bout.sampled();
    expect(bout.layout("Hippopotamus", "Grizzly bear", "sand")).toBe(0);
    expect(bout.sampled()).toBe(found);
  });

  it.each(["shallows", "ocean"] as const)("measures what a layout in %s asks for too, for animals that wade or swim there", async (terrain) => {
    const bout = await cold();
    const claim = bout.claimBout(["Hippopotamus", "Grizzly bear"], terrain);
    await settle();
    await vi.runAllTimersAsync();
    await claim.ready;
    expect(bout.layout("Hippopotamus", "Grizzly bear", terrain)).toBe(0);
    expect(bout.layout("Grizzly bear", "Hippopotamus", terrain)).toBe(0);
  });

  it("does not measure the water for a bout on sand", async () => {
    const bout = await cold();
    const sand = bout.claimBout(["Hippopotamus", "Grizzly bear"], "sand");
    await settle();
    await vi.runAllTimersAsync();
    await sand.ready;
    const dry = bout.sampled();
    const ocean = bout.claimBout(["Hippopotamus", "Grizzly bear"], "ocean");
    await settle();
    await vi.runAllTimersAsync();
    await ocean.ready;
    expect(bout.sampled()).toBeGreaterThan(dry);
  });
});

describe("work nobody needs", () => {
  it("is not started for a claim released before the animals arrive, and leaves no timer", async () => {
    const bout = await cold();
    const claim = bout.claimBout(["Lion", "Tiger"], "sand");
    claim.release();
    await settle();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(bout.sampled()).toBe(0);
  });

  it("stops when the last claim is released mid-way, and the next claim carries on from there to the same answer", async () => {
    const bout = await cold();
    let tick = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (tick += 4));
    const first = bout.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersToNextTimerAsync();
    expect(vi.getTimerCount()).toBe(1);
    const midway = bout.sampled();
    expect(midway).toBeGreaterThan(0);
    first.release();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(bout.sampled()).toBe(midway);
    const second = bout.claimBout(["Lion", "Tiger"], "sand");
    expect(second.ready).toBe(first.ready);
    await vi.runAllTimersAsync();
    await second.ready;
    expect(bout.layout("Lion", "Tiger", "sand")).toBe(0);
    vi.restoreAllMocks();
  });

  it("keeps working for the others when one of several claims is released", async () => {
    const bout = await cold();
    const a = bout.claimBout(["Lion", "Tiger"], "sand"), b = bout.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    a.release();
    a.release();
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    expect(await pending(b.ready)).toBe("done");
  });

  it("keeps the finished measuring: a later claim is ready with no work and no timer", async () => {
    const bout = await cold();
    const first = bout.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    await vi.runAllTimersAsync();
    await first.ready;
    first.release();
    const found = bout.sampled();
    const later = bout.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    expect(vi.getTimerCount()).toBe(0);
    expect(await pending(later.ready)).toBe("done");
    expect(bout.sampled()).toBe(found);
  });
});

describe("a load that fails", () => {
  it("fails every claim that shared it, with the one failure, and doesn't leave an unhandled rejection", async () => {
    const bout = await cold();
    await failNext(1);
    const claims = [1, 2, 3].map(() => bout.claimBout(["Lion", "Tiger"], "sand"));
    const seen = vi.fn();
    await Promise.all(claims.map((c) => c.ready.catch(seen)));
    expect(seen).toHaveBeenCalledTimes(3);
    expect(new Set(seen.mock.calls.map(([e]) => e)).size).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("allows a new attempt for the next claim only, not for the ones that already failed", async () => {
    const bout = await cold();
    await failNext(2);
    const first = bout.claimBout(["Lion", "Tiger"], "sand");
    await first.ready.catch(() => {});
    const second = bout.claimBout(["Lion", "Tiger"], "sand");
    expect(second.ready).not.toBe(first.ready);
    await second.ready.catch(() => {});
    const alive = bout.claimBout(["Lion", "Tiger"], "sand");
    await settle();
    await vi.runAllTimersAsync();
    await expect(alive.ready).resolves.toBeTruthy();
  });
});

describe("claims on an attempt that failed", () => {
  it("are let go of in any order, and more than once, without harm; the next claim starts afresh and does its work", async () => {
    const bout = await cold();
    await failNext(2);
    const claims = [1, 2].map(() => bout.claimBout(["Lion", "Tiger"], "sand"));
    await Promise.all(claims.map((c) => c.ready.catch(() => {})));
    claims[1]!.release(); claims[0]!.release(); claims[0]!.release(); claims[1]!.release();
    expect(vi.getTimerCount()).toBe(0);
    const again = bout.claimBout(["Lion", "Tiger"], "sand");
    expect(again.ready).not.toBe(claims[0]!.ready);
    await again.ready.catch(() => {});
    again.release();

    // A different pair is not touched by any of it: it is held, measured and let go of as usual.
    const fine = bout.claimBout(["Lion", "Orca"], "sand");
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    await expect(fine.ready).resolves.toBeTruthy();
    expect(bout.sampled()).toBeGreaterThan(0);
    fine.release();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("loadBout", () => {
  it("is one claim that lets go when it is done, and resolves with the stage and the clock", async () => {
    const bout = await cold();
    const loading = bout.loadBout(["Lion", "Tiger"]);
    await settle();
    await vi.runAllTimersAsync();
    const loaded = await loading;
    expect(typeof loaded.RigStage).toBe("function");
    expect(typeof loaded.createPlayhead).toBe("function");
    expect(vi.getTimerCount()).toBe(0);
  });
});
