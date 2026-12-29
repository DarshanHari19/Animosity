// A bout with an animal that has no rig yet (a roster batch before its rigs are authored): the arena shows the two names and the banner
// in the stage's place, at once, the clock runs from the first moment, the captions follow it, and the verdict is given once. Nothing
// crashes, nothing waits for a stage that can't come, and nothing is fetched for the animal that has no rig.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Beat } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
import { totalMs } from "./rig/clock";
import { crank } from "./rig/crank";
import type { Driver } from "./rig/playhead";
import * as registry from "./rig/rigs/registry";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

const seam = vi.hoisted(() => ({ clock: null as null | Driver }));
vi.mock("./rig/rig.css", () => ({}));
vi.mock("./rig/playhead", async (original) => {
  const real = await original<typeof import("./rig/playhead")>();
  return { ...real, createPlayhead: (beats: number, options = {}) => real.createPlayhead(beats, { ...options, driver: seam.clock! }) };
});
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  return { ...real, loadRigs: vi.fn(real.loadRigs) };
});

const [first, second] = animals as [typeof animals[number], typeof animals[number]];
const lion = { ...first, mass_kg: 188 };
const okapi = { ...second, name: "Fictional okapi", mass_kg: 60 };
const sel: Selection = { a: "Lion", b: "Fictional okapi", environment: "land", mode: "forced_fight" };
const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `t ${action}`, facts_used: [] });
const beats = [beat("approach", "Lion"), beat("bite", "Fictional okapi"), beat("charge", "Lion"), beat("finish", "Lion")];
const response = { ...responseFixture(), beats };
const TOTAL = totalMs(beats.length);

let clock: ReturnType<typeof crank>;
const props = (more: Partial<ComponentProps<typeof BoutStage>> = {}): ComponentProps<typeof BoutStage> => ({
  sel, red: lion, blue: okapi, response, error: null, onRetry: () => {}, reducedMotion: false, onVerdict: () => {}, onChange: () => {}, ...more,
});
const advance = (ms: number) => act(() => clock.advance(ms));
const arena = () => screen.getByTestId("arena-stage");

beforeEach(() => {
  clock = crank(); seam.clock = clock.driver;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a bout with an animal that has no rig yet", () => {
  it("shows the two names at once, and starts the clock without waiting for a stage", async () => {
    render(<BoutStage {...props()} />);
    await waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"));
    expect(screen.getByTestId("stage-fallback")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Lion and Fictional okapi/ })).toBeInTheDocument();
    expect(screen.queryByTestId("stage-loading")).toBeNull();
    expect(screen.queryByTestId("rig-stage")).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("plays on the clock to the verdict, which is given once; the controls keep working", async () => {
    const onVerdict = vi.fn();
    render(<BoutStage {...props({ onVerdict })} />);
    await waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"));
    advance(1000);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("t approach");
    advance(2000);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("t bite");
    expect(screen.getByTestId("stage-banner")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-play-pause"));
    expect(arena()).toHaveAttribute("data-clock", "paused");
    fireEvent.click(screen.getByTestId("button-play-pause"));
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("stage-status")).toHaveTextContent("The verdict is in");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("fetches nothing for it, while the fight is scored and after", async () => {
    const view = render(<BoutStage {...props({ response: null })} />);
    expect(screen.getByTestId("stage-loading")).toBeInTheDocument();
    view.rerender(<BoutStage {...props()} />);
    await waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"));
    expect(vi.mocked(registry.loadRigs).mock.calls.flatMap(([names]) => [...names])).not.toContain("Fictional okapi");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("is the same when the animal with no rig is in the red corner", async () => {
    render(<BoutStage {...props({ red: okapi, blue: lion, sel: { ...sel, a: "Fictional okapi", b: "Lion" } })} />);
    await waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"));
    expect(screen.getByTestId("stage-fallback")).toBeInTheDocument();
  });
});

describe("a bout with an animal that has no rig yet, under StrictMode", () => {
  // StrictMode runs every effect, cleans it up and runs it again. The notice that there is no stage must survive that: one `onError`, so the clock
  // starts once and is still running after the replay (the cleanup of the arena pauses it), and the verdict comes.
  it("with the response there at mount: the clock runs, and the verdict is given once", async () => {
    const onVerdict = vi.fn();
    render(<StrictMode><BoutStage {...props({ onVerdict })} /></StrictMode>);
    await waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"));
    advance(1000);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("t approach");
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("with the response arriving after mount", async () => {
    const onVerdict = vi.fn();
    const view = render(<StrictMode><BoutStage {...props({ response: null, onVerdict })} /></StrictMode>);
    view.rerender(<StrictMode><BoutStage {...props({ onVerdict })} /></StrictMode>);
    await waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"));
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });
});
