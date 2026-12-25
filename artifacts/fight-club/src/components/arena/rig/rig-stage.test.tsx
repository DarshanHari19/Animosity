import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BEAT_MS, PHASE_MS, totalMs } from "./clock";
import { crank } from "./crank";
import { buildBout, soloBout } from "./bout";
import { getClip } from "./clips";
import { jointMatrices, samplePose } from "./pose";
import { createPlayhead } from "./playhead";
import { RigFigure } from "./rig-figure";
import { RigStage } from "./rig-stage";
import { RIGS } from "./rigs";
import type { Species } from "./types";

vi.mock("./rig.css", () => ({}));

const fighter = (name: Species, mass_kg: number) => ({ name, mass_kg });
const props = {
  red: fighter("Lion", 188), blue: fighter("Saltwater crocodile", 408), bout: soloBout("bite", "red"),
} as const;
const jaw = () => screen.getByTestId("rig-stage").querySelector('[data-side="red"] [data-joint="jaw"]')!.getAttribute("transform")!;
const drawn = () => screen.getByTestId("rig-scene").innerHTML;
const figure = (side: string) => screen.getByTestId("rig-stage").querySelector(`[data-side="${side}"]`)!.getAttribute("transform")!;
const scaleOf = (side: string) => Math.abs(Number(figure(side).slice(7).split(" ")[0]));

afterEach(() => vi.unstubAllGlobals());

describe("RigFigure", () => {
  it("draws every joint of the rig at the given pose", () => {
    const pose = samplePose(getClip("Lion", "bite"), 300);
    const { container } = render(<RigFigure species="Lion" pose={pose} />);
    const m = jointMatrices(RIGS.Lion, pose).jaw!;
    const written = container.querySelector('[data-joint="jaw"]')!.getAttribute("transform");
    expect(written).toBe(`matrix(${m.map((v) => Math.round(v * 1000) / 1000).join(" ")})`);
    expect(screen.getByRole("img", { name: "Lion" })).toBeTruthy();
  });

  it("swaps to the dazed eyes when the pose says so", () => {
    const { container } = render(<RigFigure species="Lion" pose={samplePose(getClip("Lion", "knockdown"), 1400)} />);
    for (const el of container.querySelectorAll('[data-eyes="open"]')) expect(el.getAttribute("display")).toBe("none");
    for (const el of container.querySelectorAll('[data-eyes="dazed"]')) expect(el.getAttribute("display")).toBeNull();
  });
});

describe("RigStage", () => {
  const mount = (extra: Partial<Parameters<typeof RigStage>[0]> = {}) => {
    const clock = crank();
    const onDone = vi.fn();
    const playhead = createPlayhead(1, { driver: clock.driver, onDone });
    const ui = (more: Partial<Parameters<typeof RigStage>[0]> = {}) =>
      <RigStage {...props} playhead={playhead} reducedMotion={false} {...extra} {...more} />;
    const view = render(ui());
    return { ...view, ui, clock, playhead, onDone };
  };
  const advance = (clock: ReturnType<typeof crank>, ms: number) => act(() => clock.advance(ms));

  it("paints whatever the playhead says, playing or scrubbed", () => {
    const { clock, playhead } = mount();
    const before = jaw();
    act(() => playhead.play());
    advance(clock, 500);
    expect(jaw()).not.toBe(before);
    act(() => { playhead.pause(); playhead.seek(0); });
    expect(jaw()).toBe(before);
  });

  it("sizes the animals from the masses it is given", () => {
    const { rerender, ui } = mount();
    const before = scaleOf("red") / scaleOf("blue");
    rerender(ui({ red: fighter("Lion", 4000) }));
    expect(scaleOf("red") / scaleOf("blue")).toBeGreaterThan(before * 1.5);
  });

  it("keeps the playhead across a resize and a rotation", () => {
    let fire = () => {};
    let width = 358, height = 340;
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { fire = cb; } observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
    const { clock, playhead } = mount();
    act(() => playhead.play());
    advance(clock, 900);
    const at = playhead.read().ms;
    const phone = figure("red");
    act(() => { width = 920; height = 440; fire(); });
    expect(playhead.read()).toMatchObject({ ms: at, playing: true });
    expect(figure("red")).not.toBe(phone);
    advance(clock, 200);
    expect(playhead.read().ms).toBeGreaterThan(at);
    vi.restoreAllMocks();
  });

  it("keeps the playhead when reduced motion is switched, and holds a still per moment", () => {
    const { clock, playhead, rerender, ui } = mount();
    act(() => playhead.play());
    advance(clock, 800);
    const at = playhead.read().ms;
    rerender(ui({ reducedMotion: true }));
    expect(playhead.read().ms).toBe(at);
    expect(screen.getByTestId("rig-stage").getAttribute("data-motion")).toBe("reduced");
    expect(screen.getByTestId("rig-scene").getAttribute("transform")).toBe("translate(0 0)");
    expect(screen.getByTestId("rig-stage").querySelector('[data-fx="burst"]')!.getAttribute("points")).not.toBe("");
    const held = drawn();
    advance(clock, 1200);
    expect(drawn()).toBe(held);
    rerender(ui({ reducedMotion: false }));
    expect(playhead.read().ms).toBeGreaterThan(1900);
  });

  it("still finishes the bout under reduced motion", () => {
    const { clock, playhead, onDone } = mount({ reducedMotion: true });
    act(() => playhead.play());
    advance(clock, totalMs(1) + 100);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("says the verdict is in during the hold, on the banner that keeps naming the last action", () => {
    const { playhead } = mount();
    const banner = () => screen.getByTestId("rig-banner");
    act(() => playhead.seek(BEAT_MS - 100));
    expect(screen.queryByTestId("text-verdict-hold")).toBeNull();
    act(() => playhead.seek(BEAT_MS + 100));
    expect(screen.getByTestId("text-verdict-hold").textContent).toBe("The verdict is in");
    expect(banner().contains(screen.getByTestId("text-verdict-hold"))).toBe(true);
    expect(banner().textContent).toContain("LION BITES");
    act(() => playhead.seek(0));
    expect(screen.queryByTestId("text-verdict-hold")).toBeNull();
    expect(banner().textContent).toContain("LION BITES");
  });

  it("marks a figure from the contact of the beat that hit it, using the live rule", () => {
    const clock = crank();
    const playhead = createPlayhead(2, { driver: clock.driver });
    const hit = { action: "bite", animal: "Lion", text: "x", facts_used: [] as string[] } as const;
    const bout = buildBout({
      beats: [hit, { ...hit, action: "retreat" }], outcome: { kind: "even" }, mode: "forced_fight", environment: "land",
      red: "Lion", blue: "Saltwater crocodile",
    });
    render(<RigStage {...props} bout={bout} playhead={playhead} reducedMotion={false} />);
    const shown = (side: string) => screen.getByTestId("rig-stage").querySelectorAll(`[data-side="${side}"] [data-mark]:not([display])`).length;
    act(() => playhead.seek(100));
    expect([shown("red"), shown("blue")]).toEqual([0, 0]);
    act(() => playhead.seek(PHASE_MS));
    expect([shown("red"), shown("blue")]).toEqual([0, 1]);
    act(() => playhead.seek(BEAT_MS + 100));
    expect(shown("blue")).toBe(1);
  });

  describe("per-tick cost", () => {
    it("writes nothing to the drawing when the moment hasn't changed", () => {
      const { playhead } = mount();
      act(() => playhead.seek(500));
      const writes = vi.spyOn(Element.prototype, "setAttribute");
      act(() => playhead.seek(500));
      expect(writes.mock.calls).toEqual([]);
      writes.mockRestore();
    });

    it("moves joints with few writes and never searches the drawing again", () => {
      const { clock, playhead } = mount();
      act(() => playhead.play());
      advance(clock, 300);
      const writes = vi.spyOn(Element.prototype, "setAttribute");
      const searches = [vi.spyOn(Element.prototype, "querySelector"), vi.spyOn(Element.prototype, "querySelectorAll")];
      let most = 0, moved = 0;
      for (let tick = 0; tick < 100; tick++) {
        writes.mockClear();
        advance(clock, 16);
        const transforms = writes.mock.calls.filter(([name]) => name === "transform").length;
        most = Math.max(most, transforms);
        moved += transforms;
      }
      // One group per joint per pass, give or take the fill runs: not one per painted shape (which was ~190).
      expect(most).toBeLessThan(110);
      expect(moved).toBeGreaterThan(0);
      for (const search of searches) expect(search).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });
  });
});
