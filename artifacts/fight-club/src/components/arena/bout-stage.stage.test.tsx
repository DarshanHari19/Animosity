// BoutStage with the real rig stage behind the lazy boundary. The clock is cranked by hand, so what a moment looks like
// is exact; everything the stage needs (the two animals, the solver, the first frame) really is fetched and solved.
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

const seam = vi.hoisted(() => ({ clock: null as null | Driver }));
vi.mock("./rig/rig.css", () => ({}));
vi.mock("./rig/playhead", async (original) => {
  const real = await original<typeof import("./rig/playhead")>();
  return { ...real, createPlayhead: (beats: number, options = {}) => real.createPlayhead(beats, { ...options, driver: seam.clock! }) };
});

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const lion = { ...red, mass_kg: 188 }, bear = { ...blue, mass_kg: 270 };
const sel: Selection = { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" };
const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `t ${action}`, facts_used: [] });
const beats = [beat("approach", "Lion"), beat("bite", "Lion"), beat("charge", "Grizzly bear"), beat("grapple", "Lion"), beat("finish", "Lion")];
const response = { ...responseFixture(), beats };
const FIRST_LOAD = { timeout: 20_000 };

let clock: ReturnType<typeof crank>;
const mount = (more: Partial<ComponentProps<typeof BoutStage>> = {}) => render(<BoutStage sel={sel} red={lion} blue={bear} response={response} error={null}
  onRetry={() => {}} reducedMotion={false} onVerdict={() => {}} onChange={() => {}} {...more} />);
const advance = (ms: number) => act(() => clock.advance(ms));
const arena = () => screen.getByTestId("arena-stage");
const drawn = () => screen.getByTestId("rig-scene").innerHTML;
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const running = () => waitFor(() => expect(arena()).toHaveAttribute("data-clock", "running"), FIRST_LOAD);

beforeEach(() => { clock = crank(); seam.clock = clock.driver; });
afterEach(cleanup);

describe("the real stage", () => {
  it("replaces the fallback once fetched and starts the clock when its first frame is painted", async () => {
    mount();
    expect(screen.getByTestId("stage-loading")).toBeInTheDocument();
    expect(await screen.findByTestId("rig-stage", undefined, FIRST_LOAD)).toBeInTheDocument();
    expect(screen.queryByTestId("stage-loading")).toBeNull();
    await running();
    expect(arena()).toHaveAttribute("data-floor", "sand");
    expect(arena()).toHaveAttribute("data-phase", "approach");
    advance(800);
    expect(arena()).toHaveAttribute("data-phase", "contact");
    expect(screen.getByTestId("rig-banner")).toHaveTextContent("LION CLOSES IN");
    expect(screen.queryByTestId("stage-fallback")).toBeNull();
  }, 30_000);

  it("paints the stage on the floor the bout is on", async () => {
    mount({ sel: { ...sel, environment: "shallow_water" } });
    await screen.findByTestId("rig-stage", undefined, FIRST_LOAD);
    expect(arena()).toHaveAttribute("data-floor", "shallows");
    expect(screen.getByTestId("rig-water")).toBeInTheDocument();
  }, 30_000);

  it("names the last action and says the verdict is in during the hold, then gives it", async () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    await running();
    advance(5 * 3000 + 100);
    const hold = screen.getByTestId("text-verdict-hold");
    expect(hold).toHaveTextContent("The verdict is in");
    expect(screen.getByTestId("rig-banner")).toContainElement(hold);
    expect(screen.getByTestId("rig-banner")).toHaveTextContent("LION FINISHES IT");
    expect(arena()).toHaveAttribute("data-phase", "hold");
    expect(onVerdict).not.toHaveBeenCalled();
    advance(1400);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("pauses the picture with the buttons and resumes from the same moment", async () => {
    mount();
    await running();
    advance(1000);
    click("button-play-pause");
    expect(arena()).toHaveAttribute("data-clock", "paused");
    const held = drawn();
    advance(4000);
    expect(drawn()).toBe(held);
    click("button-play-pause");
    advance(300);
    expect(drawn()).not.toBe(held);
  }, 30_000);
});

describe("when the stage can't load", () => {
  // An animal the rigs don't have yet: its chunk can't be fetched, as if the network had failed.
  const dodo = { ...lion, name: "Dodo" };

  it("shows both names and the action, runs the clock itself, and reaches the verdict", async () => {
    const onVerdict = vi.fn();
    mount({ red: dodo, onVerdict, response: { ...response, beats: beats.map((b) => (b.animal === "Lion" ? { ...b, animal: "Dodo" } : b)) } });
    expect(await screen.findByTestId("stage-fallback", undefined, FIRST_LOAD)).toHaveTextContent("Dodo against Grizzly bear");
    expect(screen.queryByTestId("rig-stage")).toBeNull();
    await running();
    expect(screen.getByTestId("text-action-banner")).toHaveTextContent("DODO CLOSES IN");
    advance(3000);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("t bite");
    advance(4 * 3000 + 100);
    expect(screen.getByTestId("text-verdict-hold")).toHaveTextContent("The verdict is in");
    expect(onVerdict).not.toHaveBeenCalled();
    advance(1400);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  }, 30_000);
});

describe("reduced motion", () => {
  it("shows one held pose for each moment of a beat, and the captions still advance", async () => {
    mount({ reducedMotion: true });
    await running();
    expect(screen.getByTestId("rig-stage")).toHaveAttribute("data-motion", "reduced");
    // Beat 2 is a bite: a wind-up, the contact, the recoil, the settle. Every moment has its pose and holds it for 750 ms.
    advance(3000 + 100);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("t bite");
    const poses: string[] = [];
    for (const phase of ["approach", "contact", "recoil", "settle"]) {
      expect(arena()).toHaveAttribute("data-phase", phase);
      poses.push(drawn());
      advance(300);
      expect(drawn(), `held through the ${phase}`).toBe(poses.at(-1));
      advance(450);
    }
    expect(new Set(poses).size).toBeGreaterThanOrEqual(3);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("t charge");
  }, 30_000);
});

describe("a mirror match", () => {
  it("shows the turn without a corner color on the real stage too", async () => {
    mount({ sel: { ...sel, b: red.name }, blue: lion });
    await running();
    click("button-play-pause");
    for (let i = 0; i < 3; i++) click("button-next");
    expect(screen.getByTestId("turn-indicator")).toHaveAttribute("data-side", "none");
    expect(screen.getByTestId("rig-stage")).toHaveAttribute("data-action", "grapple");
  }, 30_000);
});

describe("totals", () => {
  it("is a 3 s beat and a 1.5 s hold", () => {
    expect(totalMs(5)).toBe(16500);
  });
});
