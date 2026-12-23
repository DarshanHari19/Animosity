// A bout whose stage never comes right: whatever goes wrong, the page's own controls stay, the clock starts on its own and the bout
// reaches its verdict, once. The loading is stood in for; the clock is cranked by hand; the real LazyRigStage does the giving up.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Component, type ComponentProps, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoutStage } from "./bout-stage";
import { totalMs } from "./rig/clock";
import { crank } from "./rig/crank";
import { READY_TIMEOUT_MS } from "./rig/lazy-stage";
import type { Driver } from "./rig/playhead";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

const seam = vi.hoisted(() => ({
  clock: null as null | Driver,
  mode: "never" as "never" | "reject" | "throws" | "mute",
  stage: null as null | { onReady?: () => void },
}));

vi.mock("./rig/playhead", async (original) => {
  const real = await original<typeof import("./rig/playhead")>();
  return { ...real, createPlayhead: (beats: number, options = {}) => real.createPlayhead(beats, { ...options, driver: seam.clock! }) };
});
vi.mock("./rig/preload", () => ({
  claimBout: () => {
    const never = new Promise(() => {});
    const Mute = (props: { onReady?: () => void }) => { seam.stage = props; return <div data-testid="mute-stage" />; };
    const Throws = () => { throw new Error("Fictional drawing failure"); };
    const ready = seam.mode === "reject" ? Promise.reject(new Error("Fictional network failure"))
      : seam.mode === "throws" ? Promise.resolve({ RigStage: Throws })
      : seam.mode === "mute" ? Promise.resolve({ RigStage: Mute })
      : never;
    ready.catch(() => {});
    return { ready, release: () => {} };
  },
}));

/** The route-level boundary that used to replace the whole bout. */
class Route extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() { return { error: true }; }
  render() { return this.state.error ? <p data-testid="route-error">Something went wrong</p> : this.props.children; }
}

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const sel: Selection = { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" };
const fixture = responseFixture();
const TOTAL = totalMs(fixture.beats.length);
let clock: ReturnType<typeof crank>;
const mount = (onVerdict = vi.fn()) => {
  const props: ComponentProps<typeof BoutStage> = {
    sel, red: { ...red, mass_kg: 188 }, blue: { ...blue, mass_kg: 270 }, response: fixture, error: null,
    onRetry: () => {}, reducedMotion: false, onVerdict, onChange: () => {},
  };
  render(<Route><BoutStage {...props} /></Route>);
  return onVerdict;
};
const advance = (ms: number) => act(() => clock.advance(ms));
const settle = () => act(async () => { await Promise.resolve(); });
const stageClock = () => screen.getByTestId("arena-stage").getAttribute("data-clock");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  clock = crank(); seam.clock = clock.driver; seam.stage = null; seam.mode = "never";
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const timeOut = () => act(async () => { await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS); });

describe("a stage that never arrives", () => {
  it("waits for it, with the controls and the captions there, and then plays on without it to the verdict", async () => {
    const onVerdict = mount();
    await settle();
    advance(5000);
    expect(stageClock()).toBe("waiting");
    expect(screen.getByTestId("text-beat")).toHaveTextContent("Fictional beat 1.");
    expect(screen.getByTestId("button-skip")).toBeInTheDocument();
    await timeOut();
    expect(screen.getByTestId("stage-fallback")).toHaveTextContent("Lion against Grizzly bear");
    expect(stageClock()).toBe("running");
    advance(TOTAL - 1);
    expect(onVerdict).not.toHaveBeenCalled();
    advance(1);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("lets a visitor skip while it waits, and gives no second verdict when the time runs out afterwards", async () => {
    const onVerdict = mount();
    fireEvent.click(screen.getByTestId("button-skip"));
    expect(onVerdict).toHaveBeenCalledTimes(1);
    await timeOut();
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("keeps a pause the visitor made while it waited", async () => {
    mount();
    fireEvent.click(screen.getByTestId("button-play-pause"));
    await timeOut();
    advance(4000);
    expect(screen.getByTestId("text-progress")).toHaveTextContent("Beat 1 of 5");
    fireEvent.click(screen.getByTestId("button-play-pause"));
    advance(3000);
    expect(screen.getByTestId("text-progress")).toHaveTextContent("Beat 2 of 5");
  });
});

describe("a stage that fails", () => {
  it("plays on at once when the load is rejected", async () => {
    seam.mode = "reject";
    const onVerdict = mount();
    await settle();
    expect(screen.getByTestId("stage-fallback")).toBeInTheDocument();
    expect(stageClock()).toBe("running");
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("keeps the page when the stage throws while it draws: no route error, the controls and the verdict stay", async () => {
    seam.mode = "throws";
    const onVerdict = mount();
    await settle();
    expect(screen.queryByTestId("route-error")).toBeNull();
    expect(screen.getByTestId("stage-fallback")).toBeInTheDocument();
    expect(screen.getByTestId("button-skip")).toBeInTheDocument();
    expect(screen.getByTestId("button-play-pause")).toBeInTheDocument();
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("ignores a stage that says it is ready after it was given up on", async () => {
    seam.mode = "mute";
    const onVerdict = mount();
    await settle();
    const late = seam.stage!;
    await timeOut();
    advance(1000);
    const before = screen.getByTestId("text-progress").textContent;
    act(() => late.onReady?.());
    expect(screen.getByTestId("text-progress").textContent).toBe(before);
    // The clock has run for 1000 ms since it began without the stage; a late ready that started it again would put the verdict later.
    advance(TOTAL - 1000 - 1);
    expect(onVerdict).not.toHaveBeenCalled();
    advance(1);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });
});
