// Getting a bout on screen: what is solved, when the owner may start it, and what shows if it can't come.
import { act, render, screen } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { soloBout } from "./bout";
import { LazyRigStage, loadBout } from "./lazy-stage";
import { createPlayhead } from "./playhead";
import { RigStage } from "./rig-stage";
import "./rigs";
import * as timeline from "./timeline";
import type { Bout } from "./bout";
import type { Species } from "./types";

vi.mock("./rig.css", () => ({}));
vi.mock("./timeline", async (original) => {
  const real = await original<typeof import("./timeline")>();
  return { ...real, buildTimeline: vi.fn(real.buildTimeline), preparing: vi.fn(real.preparing) };
});

const red = { name: "Lion" as Species, mass_kg: 188 }, blue = { name: "Saltwater crocodile" as Species, mass_kg: 408 };
const bout: Bout = { ...soloBout("bite", "red"), segments: [{ action: "bite", actor: "red" }, { action: "charge", actor: "blue" }] };
const built = () => vi.mocked(timeline.buildTimeline);
const onStage = () => built().mock.results.map((r) => r.value as ReturnType<typeof timeline.buildTimeline>);
const size = (width: number, height: number) => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
};
const stage = (props: Partial<Parameters<typeof RigStage>[0]> = {}) =>
  <RigStage red={red} blue={blue} bout={bout} playhead={createPlayhead(bout.segments.length)} reducedMotion={false} {...props} />;

beforeAll(() => { built().mockClear(); });
afterEach(() => { built().mockClear(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("a stage getting ready", () => {
  it("builds the bout once, for the size it measures, and never for a stand-in", () => {
    size(920, 440);
    render(stage());
    expect(built()).toHaveBeenCalledTimes(1);
    expect(built().mock.calls[0]![0].width).toBe(920);
  });

  it("solves nothing while mounting, then says so once the first frame is painted", () => {
    vi.useFakeTimers();
    size(358, 340);
    const onReady = vi.fn();
    render(stage({ onReady }));
    expect(timeline.preparedBeats(onStage()[0]!)).toBe(0);
    expect(onReady).not.toHaveBeenCalled();
    for (let i = 0; i < 2000 && !onReady.mock.calls.length; i++) act(() => { vi.advanceTimersByTime(1); });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(timeline.preparedBeats(onStage()[0]!)).toBeGreaterThanOrEqual(1);
    act(() => { vi.runAllTimers(); });
    expect(timeline.preparedBeats(onStage()[0]!)).toBe(bout.segments.length);
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});

/** Stands in for whatever is above the stage: shows what is thrown at it. */
class Catch extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() { return this.state.error ? <p data-testid="caught">{String(this.state.error)}</p> : this.props.children; }
}

describe("a stage that can't solve its bout", () => {
  it("throws what failed while it solved to whatever is above it, and never says it is ready", () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    size(358, 340);
    vi.mocked(timeline.preparing).mockImplementationOnce(function* () { throw new Error("Fictional solving failure"); } as never);
    const onReady = vi.fn();
    render(<Catch>{stage({ onReady })}</Catch>);
    expect(screen.queryByTestId("caught")).toBeNull();
    act(() => { vi.runAllTimers(); });
    expect(screen.getByTestId("caught")).toHaveTextContent("Fictional solving failure");
    expect(onReady).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a stage that is resized", () => {
  it("says it is ready once for a bout, through a resize and a rotation, and again for the next bout", () => {
    vi.useFakeTimers();
    let width = 358, height = 340, fire = () => {};
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { fire = cb; } observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
    const onReady = vi.fn();
    const playhead = createPlayhead(bout.segments.length);
    const settle = () => act(() => { vi.runAllTimers(); });
    const { rerender } = render(stage({ onReady, playhead }));
    settle();
    expect(onReady).toHaveBeenCalledTimes(1);
    act(() => { width = 920; height = 440; fire(); });
    settle();
    act(() => { width = 340; height = 358; fire(); });
    settle();
    expect(built().mock.calls.map((c) => c[0].width)).toEqual([358, 920, 340]);
    expect(onReady).toHaveBeenCalledTimes(1);
    rerender(stage({ onReady, playhead, bout: { ...bout } }));
    settle();
    expect(onReady).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe("the bout behind its boundary", () => {
  it("can be fetched ahead, clock and all", async () => {
    const loaded = await loadBout(["Lion", "Orca"]);
    expect(typeof loaded.RigStage).toBe("function");
    expect(loaded.createPlayhead(2).beats).toBe(2);
  });

  it("shows a still view and says so when it can't be fetched", async () => {
    const onError = vi.fn(), onReady = vi.fn();
    render(<LazyRigStage red={{ name: "Dodo" as Species, mass_kg: 20 }} blue={blue} bout={bout} playhead={createPlayhead(2)}
      reducedMotion={false} fallback={<p>setting the ring</p>} onReady={onReady} onError={onError} />);
    const still = await screen.findByTestId("rig-static", undefined, { timeout: 15_000 });
    expect(still.textContent).toContain("Dodo");
    expect(screen.queryByText("setting the ring")).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });
});
