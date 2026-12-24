// BoutStage as the live owner of the rig stage: when the clock starts, what happens if the stage can't load, and who
// calls onVerdict. The stage itself is a stand-in here (it reports ready or failed when the test says so) and the clock is
// cranked by hand; bout-stage.stage.test.tsx runs the real stage.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Beat, FightResponse } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
import { totalMs } from "./rig/clock";
import { crank } from "./rig/crank";
import type { Driver, Playhead } from "./rig/playhead";
import type { LazyRigStage } from "./rig/lazy-stage";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

type StageProps = ComponentProps<typeof LazyRigStage>;
const seam = vi.hoisted(() => ({
  clock: null as null | Driver,
  stage: null as null | (StageProps & { fail(): void }),
  loads: [] as { names: string[]; terrain: string; released: number }[],
}));

vi.mock("./rig/playhead", async (original) => {
  const real = await original<typeof import("./rig/playhead")>();
  return { ...real, createPlayhead: (beats: number, options = {}) => real.createPlayhead(beats, { ...options, driver: seam.clock! }) };
});
vi.mock("./rig/lazy-stage", () => ({
  claimBout: (names: string[], terrain: string) => {
    const claim = { names: [...names], terrain, released: 0 };
    seam.loads.push(claim);
    return { ready: Promise.resolve({}), release: () => { claim.released++; } };
  },
  LazyRigStage: function Stand(props: StageProps) {
    const [failed, setFailed] = useState(false);
    seam.stage = { ...props, fail: () => { setFailed(true); props.onError?.(); } };
    return <div data-testid="stand-in">{failed ? props.still : props.fallback}</div>;
  },
}));

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const sel: Selection = { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" };
const lion = { ...red, mass_kg: 188 }, bear = { ...blue, mass_kg: 270 };
const fixture = responseFixture();
const TOTAL = totalMs(fixture.beats.length);

let clock: ReturnType<typeof crank>;
const props = (more: Partial<ComponentProps<typeof BoutStage>> = {}): ComponentProps<typeof BoutStage> => ({
  sel, red: lion, blue: bear, response: fixture, error: null, onRetry: () => {}, reducedMotion: false, onVerdict: () => {}, onChange: () => {}, ...more,
});
const mount = (more: Partial<ComponentProps<typeof BoutStage>> = {}) => render(<BoutStage {...props(more)} />);
const advance = (ms: number) => act(() => clock.advance(ms));
const ready = () => act(() => seam.stage!.onReady!());
const playhead = (): Playhead => seam.stage!.playhead;
const progress = () => screen.getByTestId("text-progress").textContent;
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `Fictional ${action}.`, facts_used: [] });

beforeEach(() => { clock = crank(); seam.clock = clock.driver; seam.stage = null; seam.loads = []; });
afterEach(cleanup);

describe("what the stage is given", () => {
  it("asks for the two animals and the stage at once, on the bout's floor, without waiting for the fight", () => {
    mount({ response: null, sel: { ...sel, environment: "deep_water" } });
    expect(seam.loads).toEqual([{ names: ["Lion", "Grizzly bear"], terrain: "ocean", released: 0 }]);
  });

  it("lets go of what it asked for when the pair or the floor changes, and when it leaves", () => {
    const { rerender, unmount } = mount({ response: null });
    expect(seam.loads.map((c) => c.released)).toEqual([0]);
    rerender(<BoutStage {...props({ response: null, sel: { ...sel, environment: "deep_water" } })} />);
    expect(seam.loads.map((c) => [c.terrain, c.released])).toEqual([["sand", 1], ["ocean", 0]]);
    unmount();
    expect(seam.loads.map((c) => c.released)).toEqual([1, 1]);
  });

  it("hands the stage the two fighters, the narrated bout and the clock the buttons drive", () => {
    mount({ reducedMotion: true });
    const stage = seam.stage!;
    expect(stage.red).toEqual({ name: "Lion", mass_kg: 188 });
    expect(stage.blue).toEqual({ name: "Grizzly bear", mass_kg: 270 });
    expect(stage.reducedMotion).toBe(true);
    expect(stage.bout.segments.map((s) => s.action)).toEqual(["approach", "charge", "dodge", "grapple", "finish"]);
    expect(stage.bout.segments.map((s) => s.actor)).toEqual(["red", "blue", "red", "blue", "red"]);
    expect(stage.bout.terrain).toBe("sand");
    click("button-next");
    expect(stage.playhead.read().beat).toBe(1);
    expect(progress()).toBe("Beat 2 of 5");
  });

  it("mounts no stage until there is a bout to show, and none for a failed or gated fight", () => {
    const { rerender } = mount({ response: null });
    expect(seam.stage).toBeNull();
    expect(screen.getByTestId("arena-stage")).toBeInTheDocument();
    rerender(<BoutStage {...props({ response: null, error: "Boom" })} />);
    expect(seam.stage).toBeNull();
    expect(screen.getByTestId("status-fight-error")).toBeInTheDocument();
    rerender(<BoutStage {...props({ response: responseFixture({ kind: "indeterminate" }) })} />);
    expect(seam.stage).toBeNull();
    expect(screen.getByTestId("button-see-verdict")).toBeInTheDocument();
    rerender(<BoutStage {...props()} />);
    expect(seam.stage).not.toBeNull();
    expect(playhead().beats).toBe(5);
  });

  it("shows a stand-in that names the two while the stage is on its way, or the fight is pending or has failed", () => {
    const { rerender } = mount();
    expect(screen.getByTestId("stage-loading")).toHaveTextContent("Lion against Grizzly bear");
    expect(screen.getByTestId("stage-loading")).toHaveAttribute("aria-busy", "true");
    rerender(<BoutStage {...props({ response: null })} />);
    expect(screen.getByTestId("stage-loading")).toHaveTextContent("Lion against Grizzly bear");
    expect(screen.getByTestId("stage-loading")).toHaveAttribute("aria-busy", "true");
    rerender(<BoutStage {...props({ response: null, error: "Boom" })} />);
    expect(screen.getByTestId("stage-loading")).toHaveTextContent("Lion against Grizzly bear");
    expect(screen.getByTestId("stage-loading")).not.toHaveAttribute("aria-busy");
  });
});

describe("what a screen reader gets", () => {
  const status = () => screen.getByTestId("stage-status");
  const label = "Lion and Grizzly bear on the Open Savannah floor";

  it("has one status region for the whole bout, empty until the hold, and the same element when it says the verdict is in", () => {
    mount();
    const region = status();
    expect(region).toHaveAttribute("role", "status");
    expect(region).toBeEmptyDOMElement();
    expect(region.closest('[role="img"]')).toBeNull();
    ready();
    advance(5 * 3000 + 100);
    expect(status()).toBe(region);
    expect(region).toHaveTextContent("The verdict is in");
    click("button-play-pause");
    click("button-replay");
    expect(status()).toBe(region);
    expect(region).toBeEmptyDOMElement();
  });

  it("announces the hold once: the banner's own words are for the eye, not a second status", () => {
    mount();
    act(() => seam.stage!.fail());
    advance(5 * 3000 + 100);
    const banner = screen.getByTestId("text-verdict-hold");
    expect(banner).toHaveTextContent("The verdict is in");
    expect(banner).toHaveAttribute("aria-hidden", "true");
    expect(banner).not.toHaveAttribute("role");
  });

  it("keeps the stand-in's banner and status out of the picture it describes, and names the floor in it", () => {
    mount();
    act(() => seam.stage!.fail());
    const still = screen.getByTestId("stage-fallback");
    expect(still).not.toHaveAttribute("role");
    const picture = screen.getByRole("img", { name: label });
    expect(still).toContainElement(picture);
    expect(picture).not.toContainElement(screen.getByTestId("stage-banner"));
    expect(screen.getByTestId("stage-banner").closest('[role="img"]')).toBeNull();
    advance(5 * 3000 + 100);
    expect(screen.getByTestId("text-verdict-hold").closest('[role="img"]')).toBeNull();
    expect(status().closest('[role="img"]')).toBeNull();
    expect(status()).toHaveTextContent("The verdict is in");
  });

  it("passes the stage the label to give its picture, with the floor in it", () => {
    mount({ sel: { ...sel, environment: "deep_water" } });
    expect(seam.stage!.label).toBe("Lion and Grizzly bear on the Open Ocean floor");
  });
});

describe("starting the clock", () => {
  it("does not run before the stage says it is ready, then runs from the moment it does", () => {
    mount();
    advance(5000);
    expect(progress()).toBe("Beat 1 of 5");
    expect(playhead().read()).toMatchObject({ ms: 0, playing: false });
    expect(screen.getByTestId("arena-stage")).toHaveAttribute("data-clock", "waiting");
    ready();
    expect(screen.getByTestId("arena-stage")).toHaveAttribute("data-clock", "running");
    advance(2999);
    expect(progress()).toBe("Beat 1 of 5");
    advance(1);
    expect(progress()).toBe("Beat 2 of 5");
  });

  it("offers Pause while it waits, and a pause before the first frame keeps it paused", () => {
    mount();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    click("button-play-pause");
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    ready();
    advance(5000);
    expect(progress()).toBe("Beat 1 of 5");
    expect(playhead().read().playing).toBe(false);
    click("button-play-pause");
    advance(3000);
    expect(progress()).toBe("Beat 2 of 5");
  });

  it("holds Replay back until the stage is ready too", () => {
    mount();
    click("button-replay");
    advance(1000);
    expect(playhead().read()).toMatchObject({ ms: 0, playing: false });
    ready();
    advance(1000);
    expect(playhead().read().ms).toBe(1000);
  });

  it("says ready only once for the bout: a later report doesn't restart it", () => {
    mount();
    ready();
    advance(1000);
    ready();
    expect(playhead().read().ms).toBe(1000);
  });

  it("steps before the first frame without starting", () => {
    mount();
    click("button-next");
    click("button-next");
    expect(progress()).toBe("Beat 3 of 5");
    advance(1000);
    expect(playhead().read().playing).toBe(false);
  });
});

describe("a stage that can't load", () => {
  it("carries the bout on with its captions, narration and verdict", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    act(() => seam.stage!.fail());
    expect(screen.getByTestId("stage-fallback")).toHaveTextContent("Lion against Grizzly bear");
    expect(screen.getByTestId("text-action-banner")).toHaveTextContent("LION CLOSES IN");
    expect(screen.getByTestId("text-beat")).toHaveTextContent("Fictional beat 1.");
    advance(3000);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("Fictional beat 2.");
    expect(screen.getByTestId("text-action-banner")).toHaveTextContent("GRIZZLY BEAR CHARGES");
    advance(4 * 3000 + 100);
    expect(screen.getByTestId("text-verdict-hold")).toHaveTextContent("The verdict is in");
    expect(screen.getByTestId("text-action-banner")).toHaveTextContent("LION FINISHES IT");
    expect(onVerdict).not.toHaveBeenCalled();
    advance(1500);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("starts the clock on its own, since no ready will come, and still honours a pause", () => {
    mount();
    click("button-play-pause");
    act(() => seam.stage!.fail());
    advance(4000);
    expect(progress()).toBe("Beat 1 of 5");
    click("button-play-pause");
    advance(3000);
    expect(progress()).toBe("Beat 2 of 5");
  });

  it("still lets the visitor pause, step, replay and skip", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    act(() => seam.stage!.fail());
    click("button-play-pause");
    click("button-next");
    expect(screen.getByTestId("text-beat")).toHaveTextContent("Fictional beat 2.");
    click("button-replay");
    expect(screen.getByTestId("text-beat")).toHaveTextContent("Fictional beat 1.");
    click("button-skip");
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });
});

describe("the verdict's owner", () => {
  const toHold = () => { ready(); advance(15500); };

  it("gives the verdict once, when the hold ends", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    ready();
    advance(TOTAL - 1);
    expect(onVerdict).not.toHaveBeenCalled();
    advance(1);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    advance(5000);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("calls the latest onVerdict it was given, not the one from when the bout started", () => {
    const first = vi.fn(), second = vi.fn();
    const { rerender } = mount({ onVerdict: first });
    ready();
    advance(4000);
    rerender(<BoutStage {...props({ onVerdict: second })} />);
    advance(TOTAL);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("skips straight to the verdict once, and stops the clock behind it", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    ready();
    advance(2000);
    click("button-skip");
    expect(onVerdict).toHaveBeenCalledTimes(1);
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(clock.running).toBe(0);
  });

  it("skips during the hold too", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    toHold();
    click("button-skip");
    advance(5000);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("offers See the verdict when paused on the last beat, and gives it by hand", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    ready();
    click("button-play-pause");
    expect(screen.queryByTestId("button-see-verdict")).toBeNull();
    for (let i = 0; i < 4; i++) click("button-next");
    expect(screen.getByRole("button", { name: "See the verdict" })).toBeInTheDocument();
    advance(TOTAL);
    expect(onVerdict).not.toHaveBeenCalled();
    click("button-see-verdict");
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("offers it during a paused hold, and the paused hold gives no verdict of its own", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    toHold();
    click("button-play-pause");
    advance(5000);
    expect(onVerdict).not.toHaveBeenCalled();
    click("button-see-verdict");
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("cancels the verdict when the bout is replayed during the hold", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    toHold();
    click("button-replay");
    advance(1500);
    expect(onVerdict).not.toHaveBeenCalled();
    expect(progress()).toBe("Beat 1 of 5");
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("gives no verdict and leaves no frame pending after it unmounts mid-bout", () => {
    const onVerdict = vi.fn();
    const view = mount({ onVerdict });
    ready();
    advance(4000);
    expect(clock.running).toBe(1);
    view.unmount();
    expect(clock.running).toBe(0);
    advance(TOTAL);
    expect(onVerdict).not.toHaveBeenCalled();
  });

  it("gives the manual verdict when there is nothing to watch", () => {
    const onVerdict = vi.fn();
    mount({ response: { ...fixture, beats: [], narration_status: "unavailable", narration_reason: "LLM_PROVIDER_FAILURE" }, onVerdict });
    expect(screen.getByTestId("text-narration-unavailable")).toBeInTheDocument();
    click("button-see-verdict");
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(clock.running).toBe(0);
  });

  it("starts a new bout's clock, and not the old one's verdict, when the response changes", () => {
    const onVerdict = vi.fn();
    const { rerender } = mount({ onVerdict });
    ready();
    advance(2000);
    const next = { ...fixture, beats: fixture.beats.slice(0, 2) };
    rerender(<BoutStage {...props({ response: next, onVerdict })} />);
    expect(playhead().beats).toBe(2);
    expect(playhead().read()).toMatchObject({ ms: 0, playing: false });
    ready();
    advance(totalMs(2));
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });
});

describe("one verdict for each bout, however the callbacks arrive", () => {
  it("gives no second verdict when the stage reports ready after a skip, with the page still mounted", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    click("button-skip");
    expect(onVerdict).toHaveBeenCalledTimes(1);
    ready();
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    expect(playhead().read().playing).toBe(false);
    expect(clock.running).toBe(0);
  });

  it("gives none after the verdict was given by hand, whatever the stage says next", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    ready();
    click("button-play-pause");
    for (let i = 0; i < 4; i++) click("button-next");
    click("button-see-verdict");
    ready();
    act(() => seam.stage!.fail());
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
  });

  it("ignores a superseded stage's ready: the old clock does not start and the new callback is not called", () => {
    const first = vi.fn(), second = vi.fn();
    const { rerender } = mount({ onVerdict: first });
    const old = seam.stage!;
    const oldHead = old.playhead;
    rerender(<BoutStage {...props({ response: { ...fixture, beats: fixture.beats.slice(0, 2) }, onVerdict: second })} />);
    expect(playhead()).not.toBe(oldHead);
    act(() => old.onReady!());
    advance(TOTAL);
    expect(oldHead.read().playing).toBe(false);
    expect(oldHead.read().ms).toBe(0);
    expect(playhead().read()).toMatchObject({ ms: 0, playing: false });
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    ready();
    advance(totalMs(2));
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("gives a superseded clock no voice even if something starts it", () => {
    const first = vi.fn(), second = vi.fn();
    const { rerender } = mount({ onVerdict: first });
    const oldHead = playhead();
    ready();
    rerender(<BoutStage {...props({ response: { ...fixture, beats: fixture.beats.slice(0, 2) }, onVerdict: second })} />);
    act(() => oldHead.play());
    advance(TOTAL);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });

  it("lets a real replay earn a verdict again, and the old callback is not asked twice for one run", () => {
    const onVerdict = vi.fn();
    mount({ onVerdict });
    ready();
    advance(TOTAL);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    click("button-replay");
    advance(TOTAL - 1);
    expect(onVerdict).toHaveBeenCalledTimes(1);
    advance(1);
    expect(onVerdict).toHaveBeenCalledTimes(2);
  });

  it("gives a new bout its own verdict after the last one was skipped", () => {
    const onVerdict = vi.fn();
    const { rerender } = mount({ onVerdict });
    click("button-skip");
    rerender(<BoutStage {...props({ response: { ...fixture, beats: fixture.beats.slice(0, 2) }, onVerdict })} />);
    ready();
    advance(totalMs(2));
    expect(onVerdict).toHaveBeenCalledTimes(2);
  });
});

describe("transport and captions", () => {
  it("steps to a paused contact moment, and to a beat's start when playing", () => {
    mount();
    ready();
    click("button-next");
    expect(playhead().read()).toMatchObject({ beat: 1, phase: "approach", playing: true });
    click("button-play-pause");
    click("button-next");
    expect(playhead().read()).toMatchObject({ beat: 2, phase: "contact", playing: false });
    expect(screen.getByTestId("arena-stage")).toHaveAttribute("data-phase", "contact");
    click("button-prev");
    expect(progress()).toBe("Beat 2 of 5");
    expect(screen.getByRole("button", { name: "Next moment" })).toBeEnabled();
  });

  it("keeps the turn label, narration, facts and ring call in step with the beat", () => {
    mount();
    ready();
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent("Lion's turn");
    expect(screen.getByTestId("text-beat")).toHaveTextContent("Fictional beat 1.");
    advance(3000);
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent("Grizzly bear's turn");
    expect(screen.getByTestId("text-beat-actor")).toHaveTextContent("Grizzly bear");
    click("button-toggle-facts");
    expect(screen.getByTestId("list-facts")).toHaveTextContent("Fixture factor");
    expect(screen.getByTestId("call-banner")).toBeInTheDocument();
  });

  it("advances the captions under reduced motion too", () => {
    mount({ reducedMotion: true });
    ready();
    advance(3000);
    expect(screen.getByTestId("text-beat")).toHaveTextContent("Fictional beat 2.");
    expect(seam.stage!.reducedMotion).toBe(true);
  });
});

describe("a mirror match", () => {
  const twins = [beat("approach", "Lion"), beat("charge", "Lion"), beat("grapple", "Lion"), beat("finish", null)];
  const mirror = (more: Partial<FightResponse> = {}) => mount({
    sel: { ...sel, b: red.name }, blue: lion, response: { ...fixture, beats: twins, ...more },
  });

  it("names the species without a corner colour, in the turn label and the narration", () => {
    mirror();
    ready();
    const turn = screen.getByTestId("turn-indicator");
    expect(turn).toHaveTextContent("Lion's turn");
    expect(turn).toHaveAttribute("data-side", "none");
    expect(turn).toHaveClass("turn-none");
    expect(turn.querySelector(".red, .blue")).toBeNull();
    const actor = screen.getByTestId("text-beat-actor");
    expect(actor).toHaveTextContent("Lion");
    expect(actor).not.toHaveClass("red");
    expect(actor).not.toHaveClass("blue");
  });

  it("gives the stage a bout in which neither side acts", () => {
    mirror();
    expect(seam.stage!.bout.segments.every((s) => s.actor === null)).toBe(true);
  });

  it("keeps the corner colours for two different animals", () => {
    mount();
    ready();
    expect(screen.getByTestId("turn-indicator")).toHaveAttribute("data-side", "red");
    expect(screen.getByTestId("text-beat-actor")).toHaveClass("red");
  });
});

describe("totals", () => {
  it("plays 5 beats of 3 s and a 1.5 s hold", () => {
    expect(TOTAL).toBe(16500);
  });
});
