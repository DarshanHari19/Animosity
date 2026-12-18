// Real framer-motion on purpose: mocked tests missed both lifecycle crashes.
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
