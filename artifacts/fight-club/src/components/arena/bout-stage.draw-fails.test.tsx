// The stage is ready and playing, and then drawing a frame throws. The clock does not belong to the stage: the bout still gives its
// verdict, once, however the failure falls (while it plays, on the last frame, or on the click of Skip), and the controls keep working.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Beat } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
import { totalMs } from "./rig/clock";
import { crank } from "./rig/crank";
import type { Driver } from "./rig/playhead";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

const seam = vi.hoisted(() => ({ clock: null as null | Driver, explode: false }));
vi.mock("./rig/rig.css", () => ({}));
vi.mock("./rig/playhead", async (original) => {
  const real = await original<typeof import("./rig/playhead")>();
  return { ...real, createPlayhead: (beats: number, options = {}) => real.createPlayhead(beats, { ...options, driver: seam.clock! }) };
});
vi.mock("./rig/timeline", async (original) => {
  const real = await original<typeof import("./rig/timeline")>();
  const fail = () => { throw new Error("Fictional drawing failure"); };
  return {
    ...real,
    frameAt: (...args: Parameters<typeof real.frameAt>) => (seam.explode ? fail() : real.frameAt(...args)),
    heldFrame: (...args: Parameters<typeof real.heldFrame>) => (seam.explode ? fail() : real.heldFrame(...args)),
  };
});

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const lion = { ...red, mass_kg: 188 }, bear = { ...blue, mass_kg: 270 };
const sel: Selection = { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" };
const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `t ${action}`, facts_used: [] });
const beats = [beat("approach", "Lion"), beat("bite", "Lion"), beat("charge", "Grizzly bear"), beat("grapple", "Lion"), beat("finish", "Lion")];
const response = { ...responseFixture(), beats };
const TOTAL = totalMs(beats.length);
const FIRST_LOAD = { timeout: 20_000 };

let clock: ReturnType<typeof crank>;
const mount = (onVerdict = vi.fn()) => {
  const props: ComponentProps<typeof BoutStage> = {
    sel, red: lion, blue: bear, response, error: null, onRetry: () => {}, reducedMotion: false, onVerdict, onChange: () => {},
  };
  render(<BoutStage {...props} />);
  return onVerdict;
};
const advance = (ms: number) => act(() => clock.advance(ms));
const arena = () => screen.getByTestId("arena-stage");
const running = () => waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"), FIRST_LOAD);

beforeEach(() => {
  clock = crank(); seam.clock = clock.driver; seam.explode = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a drawing failure after the stage was ready", () => {
  it("while it plays: the page keeps the stand-in and the controls, and the bout reaches its verdict once", async () => {
    const onVerdict = mount();
    await running();
    advance(1000);
    seam.explode = true;
    advance(500);
    await waitFor(() => expect(screen.getByTestId("stage-fallback")).toBeInTheDocument());
    expect(screen.getByTestId("button-skip")).toBeInTheDocument();
    expect(arena()).toHaveAttribute("data-clock", "running");
    // The clock carries on: the captions follow it, and it still stops and starts on the button.
    advance(2000);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("t bite");
    fireEvent.click(screen.getByTestId("button-play-pause"));
    expect(arena()).toHaveAttribute("data-clock", "paused");
    fireEvent.click(screen.getByTestId("button-play-pause"));
    expect(arena()).toHaveAttribute("data-clock", "running");
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("on the last frame: the verdict is given once, not lost with the failed drawing", async () => {
    const onVerdict = mount();
    await running();
    advance(TOTAL - 200);
    expect(onVerdict).not.toHaveBeenCalled();
    seam.explode = true;
    advance(200);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(arena()).toHaveAttribute("data-clock", "paused");
    await waitFor(() => expect(screen.getByTestId("stage-fallback")).toBeInTheDocument());
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("on Skip while it plays: the first click is not lost, and a second adds nothing", async () => {
    const onVerdict = mount();
    await running();
    advance(1000);
    seam.explode = true;
    fireEvent.click(screen.getByTestId("button-skip"));
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(arena()).toHaveAttribute("data-clock", "paused");
    fireEvent.click(screen.getByTestId("button-skip"));
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("on a step or a replay: the controls still answer", async () => {
    mount();
    await running();
    seam.explode = true;
    fireEvent.click(screen.getByTestId("button-next"));
    expect(screen.getByTestId("text-progress")).toHaveTextContent("Beat 2 of 5");
    fireEvent.click(screen.getByTestId("button-replay"));
    expect(screen.getByTestId("text-progress")).toHaveTextContent("Beat 1 of 5");
    expect(arena()).toHaveAttribute("data-clock", "running");
  }, 30_000);
});
