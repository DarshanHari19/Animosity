// The real requestAnimationFrame clock on purpose (no injected driver): mocked tests missed both lifecycle crashes.
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { soloBout } from "./bout";
import { totalMs } from "./clock";
import { createPlayhead } from "./playhead";
import { RigStage } from "./rig-stage";
import { SPECIES } from "./rigs";
import type { Species } from "./types";

const fighter = (name: Species) => ({ name, mass_kg: 200 });
const bout = soloBout("bite", "red");
const sleep = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const rigOf = (side: string) => screen.getByTestId("rig-stage").querySelector(`[data-side="${side}"] [data-rig]`)!.getAttribute("data-rig");

describe("switching species", () => {
  it("survives every transition on either side and draws the new rig", () => {
    const head = createPlayhead(1);
    const stage = (red: Species, blue: Species) =>
      <RigStage red={fighter(red)} blue={fighter(blue)} bout={bout} playhead={head} reducedMotion={false} />;
    const { rerender } = render(stage("Lion", "Lion"));
    for (const from of SPECIES) for (const to of SPECIES) {
      for (const side of ["red", "blue"] as const) {
        const pair = (s: Species) => (side === "red" ? stage(s, "Lion") : stage("Lion", s));
        rerender(pair(from));
        rerender(pair(to));
        act(() => head.seek(800));
        expect(rigOf(side), `${side} ${from} -> ${to}`).toBe(to);
      }
    }
    // Every ordered pair of the six animals, on both sides.
  }, 30_000);
});

describe("playback cleanup", () => {
  const stage = (head: ReturnType<typeof createPlayhead>) =>
    <RigStage red={fighter("Lion")} blue={fighter("Saltwater crocodile")} bout={bout} playhead={head} reducedMotion={false} />;
  const drawn = () => screen.getByTestId("rig-scene").innerHTML;

  it("shows a scrub made while playing, and pausing holds it", async () => {
    const head = createPlayhead(1);
    render(stage(head));
    act(() => head.play());
    await sleep(80);
    act(() => { head.seek(800); head.pause(); });
    const held = drawn();
    await sleep(80);
    expect(head.read().ms).toBe(800);
    expect(drawn()).toBe(held);
  });

  it("does not touch a detached stage when unmounted mid-playback", async () => {
    const errors = vi.fn();
    window.addEventListener("error", errors);
    const head = createPlayhead(1);
    const { unmount } = render(stage(head));
    act(() => head.play());
    await sleep(80);
    unmount();
    await sleep(80);
    window.removeEventListener("error", errors);
    expect(head.read().ms).toBeGreaterThan(100);
    expect(head.read().ms).toBeLessThan(totalMs(1));
    expect(errors).not.toHaveBeenCalled();
    head.pause();
  });
});

describe("the browser's frames", () => {
  const pending = new Set<number>();
  const natural = { raf: window.requestAnimationFrame, caf: window.cancelAnimationFrame };

  beforeEach(() => {
    window.requestAnimationFrame = (cb) => {
      const id = natural.raf.call(window, (t) => { pending.delete(id); cb(t); });
      pending.add(id);
      return id;
    };
    window.cancelAnimationFrame = (id) => { pending.delete(id); natural.caf.call(window, id); };
  });
  afterEach(() => {
    window.requestAnimationFrame = natural.raf;
    window.cancelAnimationFrame = natural.caf;
    pending.clear();
  });

  it("advances on real frames and leaves no frame pending after a pause, a seek or a restart", async () => {
    const head = createPlayhead(1);
    head.play();
    await sleep(120);
    expect(head.read().ms).toBeGreaterThan(20);
    expect(head.read().ms).toBeLessThan(totalMs(1));
    expect(pending.size).toBe(1);
    head.pause();
    expect(pending.size).toBe(0);
    const at = head.read().ms;
    await sleep(60);
    expect(head.read().ms).toBe(at);
    head.play();
    head.seek(400);
    head.setSpeed(2);
    head.restart();
    expect(pending.size).toBe(1);
    head.pause();
    expect(pending.size).toBe(0);
  });

  it("completes on real frames, once, and asks for no more", async () => {
    const onDone = vi.fn();
    const head = createPlayhead(1, { onDone });
    head.seek(totalMs(1) - 80);
    head.play();
    await sleep(400);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(head.read()).toMatchObject({ ms: totalMs(1), done: true, playing: false });
    expect(pending.size).toBe(0);
  });
});
