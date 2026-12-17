// The real requestAnimationFrame clock on purpose (no injected driver): mocked tests missed both lifecycle crashes.
import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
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

/** Counts the animation frames asked for and not yet run or cancelled, over the real jsdom ones. */
function trackFrames() {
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
  return pending;
}

describe("the browser's frames", () => {
  const pending = trackFrames();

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

describe("an owner that cleans up on unmount", () => {
  const pending = trackFrames();

  /** The lab's pattern: it starts the playhead and pauses it when it goes. */
  function Owner({ head }: { head: ReturnType<typeof createPlayhead> }) {
    useEffect(() => {
      head.seek(1000);
      head.play();
      return () => head.pause();
    }, [head]);
    return <RigStage red={fighter("Lion")} blue={fighter("Saltwater crocodile")} bout={bout} playhead={head} reducedMotion={false} />;
  }

  it("leaves no frame pending and delivers no verdict after it unmounts", async () => {
    const onDone = vi.fn();
    const head = createPlayhead(1, { onDone });
    const { unmount } = render(<Owner head={head} />);
    await sleep(60);
    expect(pending.size).toBe(1);
    unmount();
    expect(pending.size).toBe(0);
    const at = head.read();
    expect(at.playing).toBe(false);
    await sleep(120);
    expect(head.read()).toEqual(at);
    expect(onDone).not.toHaveBeenCalled();
    expect(pending.size).toBe(0);
  });

  it("lets a bout that has reached its end finish first, once", async () => {
    const onDone = vi.fn();
    const head = createPlayhead(1, { onDone });
    head.seek(totalMs(1) - 40);
    const { unmount } = render(<RigStage red={fighter("Lion")} blue={fighter("Saltwater crocodile")} bout={bout} playhead={head} reducedMotion={false} />);
    act(() => head.play());
    await sleep(300);
    unmount();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(pending.size).toBe(0);
  });
});

describe("the browser driver in a tab that goes to the background", () => {
  const frames: Array<() => void> = [];
  let time = 0;
  let visibility: DocumentVisibilityState = "visible";
  const setVisibility = (next: DocumentVisibilityState) => {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  /** One display frame: `gap` ms after the last, running whatever was queued. */
  const frame = (gap: number) => {
    time += gap;
    const run = frames.splice(0);
    for (const cb of run) cb();
  };

  beforeEach(() => {
    time = 1000;
    visibility = "visible";
    frames.length = 0;
    vi.spyOn(performance, "now").mockImplementation(() => time);
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => { frames.push(() => cb(time)); return frames.length; });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => { frames.length = 0; });
  });

  it("counts a long frame in full while the tab is in front", () => {
    const head = createPlayhead(3);
    head.play();
    for (let i = 0; i < 10; i++) frame(400);
    expect(head.read().ms).toBe(4000);
    head.pause();
  });

  it("counts nothing for the time it spent hidden", () => {
    const head = createPlayhead(3);
    head.play();
    frame(16);
    frame(16);
    setVisibility("hidden");
    time += 120_000;
    setVisibility("visible");
    frame(16);
    expect(head.read().ms).toBe(48);
    expect(head.read().playing).toBe(true);
    frame(16);
    expect(head.read().ms).toBe(64);
    head.pause();
  });

  it("does not count a frame that arrives while hidden", () => {
    const head = createPlayhead(3);
    head.play();
    frame(16);
    setVisibility("hidden");
    frame(500);
    expect(head.read().ms).toBe(16);
    setVisibility("visible");
    frame(16);
    expect(head.read().ms).toBe(32);
    head.pause();
  });

  it("stops listening when the playhead stops", () => {
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const count = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === "visibilitychange").length;
    const head = createPlayhead(3);
    head.play();
    expect(count(add)).toBe(1);
    head.pause();
    expect(count(remove)).toBe(1);
    head.play();
    head.seek(500);
    head.restart();
    head.pause();
    expect(count(remove)).toBe(count(add));
  });
});
