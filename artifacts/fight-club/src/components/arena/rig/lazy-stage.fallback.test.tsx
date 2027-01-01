// When the stage can't be had: every way it can go wrong (a load that rejects or never ends, a stage that never says it is ready, one
// that throws while drawing) ends in the same place, once: the stand-in shows and `onError` is called, so the bout plays on without it.
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode, useEffect, useLayoutEffect, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { soloBout } from "./bout";
import { LazyRigStage, READY_TIMEOUT_MS } from "./lazy-stage";
import { createPlayhead } from "./playhead";
import type { Loaded } from "./preload";

type StageProps = ComponentProps<typeof LazyRigStage>;
const seam = vi.hoisted(() => ({
  claims: [] as { names: string[]; terrain: string; resolve(l: unknown): void; reject(e: unknown): void; released: number }[],
  stage: null as null | StageProps,
  mode: "calm" as "calm" | "throws",
  /** Run in every commit of the stage, in its layout phase: where a stage that was kept hold of can still say something. */
  onCommit: null as null | (() => void),
}));

vi.mock("./preload", () => ({
  claimBout: (names: string[], terrain: string) => {
    const claim = { names: [...names], terrain, released: 0 } as (typeof seam.claims)[number];
    const ready = new Promise((resolve, reject) => { claim.resolve = resolve; claim.reject = reject; });
    ready.catch(() => {});
    seam.claims.push(claim);
    return { ready, release: () => { claim.released++; } };
  },
}));

function FakeStage(props: StageProps) {
  seam.stage = props;
  if (seam.mode === "throws") throw new Error("Fictional drawing failure");
  useEffect(() => { seam.stage = props; });
  useLayoutEffect(() => { seam.onCommit?.(); });
  return <div data-testid="fake-stage" />;
}
const loaded = { RigStage: FakeStage, createPlayhead } as unknown as Loaded;

const red = { name: "Lion" as const, mass_kg: 188 }, blue = { name: "Tiger" as const, mass_kg: 220 };
const bout = soloBout("bite", "red", "shallows");
const another = soloBout("charge", "blue", "shallows");
const props = (more: Partial<StageProps> = {}): StageProps => ({
  red, blue, bout, playhead: createPlayhead(1), reducedMotion: false,
  fallback: <p data-testid="fallback">setting the ring</p>, still: <p data-testid="still">the two, without a stage</p>, ...more,
});
const claim = () => seam.claims.at(-1)!;
const arrive = async () => { await act(async () => { claim().resolve(loaded); await Promise.resolve(); }); };
const ready = () => act(() => seam.stage!.onReady!());

beforeEach(() => {
  vi.useFakeTimers();
  seam.claims = []; seam.stage = null; seam.mode = "calm"; seam.onCommit = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("claiming the bout", () => {
  it("claims the two animals on the bout's floor, shows the fallback until they are all there, then the stage", async () => {
    render(<LazyRigStage {...props()} />);
    expect(claim().names).toEqual(["Lion", "Tiger"]);
    expect(claim().terrain).toBe("shallows");
    expect(screen.getByTestId("fallback")).toBeInTheDocument();
    await arrive();
    expect(screen.getByTestId("fake-stage")).toBeInTheDocument();
    expect(screen.queryByTestId("fallback")).toBeNull();
  });

  it("lets go of the claim when the pair changes, and when it unmounts", () => {
    const { rerender, unmount } = render(<LazyRigStage {...props()} />);
    const first = claim();
    rerender(<LazyRigStage {...props({ blue: { name: "Orca", mass_kg: 4860 } })} />);
    expect(first.released).toBe(1);
    expect(claim().names).toEqual(["Lion", "Orca"]);
    unmount();
    expect(claim().released).toBe(1);
  });

  it("claims again for a different floor", () => {
    const { rerender } = render(<LazyRigStage {...props()} />);
    rerender(<LazyRigStage {...props({ bout: soloBout("bite", "red", "ocean") })} />);
    expect(seam.claims.map((c) => c.terrain)).toEqual(["shallows", "ocean"]);
    expect(seam.claims[0]!.released).toBe(1);
  });

  it("does not touch the page after it unmounted if the animals arrive late", async () => {
    const { unmount } = render(<LazyRigStage {...props()} />);
    const late = claim();
    unmount();
    await act(async () => { late.resolve(loaded); await Promise.resolve(); });
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("the one way to the fallback", () => {
  it("gives up, once, when the load never ends: after the time allowed and not before", async () => {
    const onError = vi.fn();
    render(<LazyRigStage {...props({ onError })} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS - 1); });
    expect(screen.getByTestId("fallback")).toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("gives up on a stage that mounts and never says it is ready, and takes it away", async () => {
    const onError = vi.fn(), onReady = vi.fn();
    render(<LazyRigStage {...props({ onError, onReady })} />);
    await arrive();
    expect(screen.getByTestId("fake-stage")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(screen.queryByTestId("fake-stage")).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("gives up when the load fails", async () => {
    const onError = vi.fn();
    render(<LazyRigStage {...props({ onError })} />);
    await act(async () => { claim().reject(new Error("Fictional network failure")); await Promise.resolve(); });
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up when the stage throws while it draws, without taking the page with it", async () => {
    const onError = vi.fn();
    render(<LazyRigStage {...props({ onError })} />);
    seam.mode = "throws";
    await arrive();
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says nothing more once it has given up: a ready that comes late is ignored", async () => {
    const onError = vi.fn(), onReady = vi.fn();
    render(<LazyRigStage {...props({ onError, onReady })} />);
    await arrive();
    const stage = seam.stage!;
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });
    act(() => stage.onReady!());
    expect(onReady).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("says ready, once, when the stage does, and then gives up on nothing", async () => {
    const onError = vi.fn(), onReady = vi.fn();
    render(<LazyRigStage {...props({ onError, onReady })} />);
    await arrive();
    ready();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS * 3); });
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByTestId("fake-stage")).toBeInTheDocument();
  });

  it("starts the time again for a replaced bout, and forgets the old one's", async () => {
    const onError = vi.fn(), onReady = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ onError, onReady })} />);
    await arrive();
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS - 100); });
    rerender(<LazyRigStage {...props({ onError, onReady, bout: another, playhead: createPlayhead(1) })} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS - 1); });
    expect(onError).not.toHaveBeenCalled();
    ready();
    expect(onReady).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });
    expect(onError).not.toHaveBeenCalled();
  });

  it("shows the stage again for the next bout after giving up on one", async () => {
    const onError = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ onError })} />);
    await arrive();
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });
    expect(screen.getByTestId("still")).toBeInTheDocument();
    rerender(<LazyRigStage {...props({ onError, bout: another, playhead: createPlayhead(1) })} />);
    expect(screen.getByTestId("fake-stage")).toBeInTheDocument();
  });

  it("leaves no timer behind when it unmounts before the time is up", () => {
    const { unmount } = render(<LazyRigStage {...props()} />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a bout that replaced another", () => {
  it("is not made ready by the old stage's retained onReady, and still gives up when its own time is up", async () => {
    const onError = vi.fn(), onReady = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ onError, onReady })} />);
    await arrive();
    const retained = seam.stage!.onReady!;
    rerender(<LazyRigStage {...props({ onError, onReady, bout: another, playhead: createPlayhead(1) })} />);
    act(() => retained());
    expect(onReady).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("still")).toBeInTheDocument();
  });

  it("is made ready by its own stage, once, whatever the old one says before or after", async () => {
    const onReady = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ onReady })} />);
    await arrive();
    const retained = seam.stage!.onReady!;
    rerender(<LazyRigStage {...props({ onReady, bout: another, playhead: createPlayhead(1) })} />);
    act(() => seam.stage!.onReady!());
    act(() => retained());
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("does not show the stage of the old floor for the new one: the fallback shows until the new floor's load arrives", async () => {
    const { rerender } = render(<LazyRigStage {...props()} />);
    await arrive();
    expect(screen.getByTestId("fake-stage")).toBeInTheDocument();
    rerender(<LazyRigStage {...props({ bout: soloBout("bite", "red", "ocean"), playhead: createPlayhead(1) })} />);
    expect(screen.queryByTestId("fake-stage")).toBeNull();
    expect(screen.getByTestId("fallback")).toBeInTheDocument();
    await arrive();
    expect(screen.getByTestId("fake-stage")).toBeInTheDocument();
  });

  it("ignores a load for the old floor that arrives after the floor changed", async () => {
    const { rerender } = render(<LazyRigStage {...props()} />);
    const old = claim();
    rerender(<LazyRigStage {...props({ bout: soloBout("bite", "red", "ocean"), playhead: createPlayhead(1) })} />);
    await act(async () => { old.resolve(loaded); await Promise.resolve(); });
    expect(screen.queryByTestId("fake-stage")).toBeNull();
    expect(screen.getByTestId("fallback")).toBeInTheDocument();
  });
});

describe("a replacement bout, in the order React commits it", () => {
  it("is not made ready by the old stage speaking in the commit that replaced it, before the old one is cleaned up", async () => {
    const onReady = vi.fn(), onError = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ onReady, onError })} />);
    await arrive();
    const retained = seam.stage!.onReady!;
    seam.onCommit = () => { seam.onCommit = null; retained(); };
    rerender(<LazyRigStage {...props({ onReady, onError, bout: another, playhead: createPlayhead(1) })} />);
    expect(onReady, "the old stage's word is not the new one's").not.toHaveBeenCalled();
    act(() => seam.stage!.onReady!());
    expect(onReady).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS * 2); });
    expect(onError).not.toHaveBeenCalled();
  });

  it("takes no claim and sets no timer for a replacement that the cached stage fails to draw at once", async () => {
    const onError = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ onError })} />);
    await arrive();
    expect(seam.claims).toHaveLength(1);
    seam.mode = "throws";
    rerender(<LazyRigStage {...props({ onError, bout: another, playhead: createPlayhead(1) })} />);
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    // The first bout's claim is let go of; nothing was claimed for the second, so nothing is left to let go of, and nothing is timed.
    expect(seam.claims.every((c) => c.released === 1), `claims let go of: ${seam.claims.map((c) => c.released)}`).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS * 2); });
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe("work nobody is waiting for", () => {
  it("lets go of its claim when it gives up on the time, so a late load finds nobody wanting it", async () => {
    render(<LazyRigStage {...props()} />);
    const mine = claim();
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(mine.released).toBe(1);
  });

  it("lets go of its claim when the load fails, when the stage throws, and not twice on unmount", async () => {
    const failing = render(<LazyRigStage {...props()} />);
    const failed = claim();
    await act(async () => { failed.reject(new Error("Fictional network failure")); await Promise.resolve(); });
    expect(failed.released).toBe(1);
    failing.unmount();
    expect(failed.released).toBe(1);

    seam.mode = "throws";
    const crashing = render(<LazyRigStage {...props()} />);
    const crashed = claim();
    await act(async () => { crashed.resolve(loaded); await Promise.resolve(); });
    expect(crashed.released).toBe(1);
    crashing.unmount();
    expect(crashed.released).toBe(1);
  });

  it("keeps its claim while the stage is on show and ready", async () => {
    render(<LazyRigStage {...props()} />);
    await arrive();
    ready();
    expect(claim().released).toBe(0);
  });
});

describe("the time allowed", () => {
  it("is long enough for a poor connection to fetch the stage and the two animals, and short enough to be well inside one bout", () => {
    // About 35 kB gzip to fetch (stage, solver, two animals), and the first beat to solve: a second or two on a bad
    // connection, even at a tenth of the speed of a good one. Eight times that is patience; the bout itself takes 16.5 s.
    expect(READY_TIMEOUT_MS).toBeGreaterThanOrEqual(5_000);
    expect(READY_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });
});

describe("an animal with no rig yet", () => {
  // A roster batch adds animals before their rigs are authored: the stage can't be had for them, and there is nothing to wait for.
  const okapi = { name: "Fictional okapi" as never, mass_kg: 60 };

  it("shows the still at once, tells the owner once, and claims and times nothing", async () => {
    const onError = vi.fn(), onReady = vi.fn();
    render(<LazyRigStage {...props({ red: okapi, onError, onReady })} />);
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(screen.queryByTestId("fallback")).toBeNull();
    await act(async () => { await Promise.resolve(); });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(seam.claims).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS * 2); });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("does the same when it is the blue corner that has none", async () => {
    const onError = vi.fn();
    render(<LazyRigStage {...props({ blue: okapi, onError })} />);
    expect(screen.getByTestId("still")).toBeInTheDocument();
    await act(async () => { await Promise.resolve(); });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(seam.claims).toHaveLength(0);
  });

  it("gives a bout after it, between animals that have rigs, a stage of its own", async () => {
    const onError = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ red: okapi, onError })} />);
    expect(screen.getByTestId("still")).toBeInTheDocument();
    await act(async () => { await Promise.resolve(); });
    rerender(<LazyRigStage {...props({ onError })} />);
    expect(screen.getByTestId("fallback")).toBeInTheDocument();
    expect(claim().names).toEqual(["Lion", "Tiger"]);
    await arrive();
    expect(screen.getByTestId("fake-stage")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("tells the owner again for another bout of animals that have none", async () => {
    const onError = vi.fn();
    const { rerender } = render(<LazyRigStage {...props({ red: okapi, onError })} />);
    await act(async () => { await Promise.resolve(); });
    rerender(<LazyRigStage {...props({ red: okapi, bout: another, onError })} />);
    await act(async () => { await Promise.resolve(); });
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("under StrictMode (every effect run, cleaned up and run again) still tells the owner exactly once, and after the replay", async () => {
    const onError = vi.fn();
    render(<StrictMode><LazyRigStage {...props({ red: okapi, onError })} /></StrictMode>);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId("still")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(seam.claims).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS * 2); });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("does not tell the owner of a bout that was left before the notice went out", async () => {
    const onError = vi.fn();
    const view = render(<LazyRigStage {...props({ red: okapi, onError })} />);
    view.unmount();
    await act(async () => { await Promise.resolve(); });
    expect(onError).not.toHaveBeenCalled();
  });
});
