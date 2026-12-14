// Real framer-motion on purpose: the mocked tests missed both lifecycle crashes.
import { act, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { RigStage, type RigStageHandle } from "./rig-stage";
import { SPECIES } from "./rigs";
import { soloSegments } from "./timeline";

const segments = soloSegments("bite", "red");
const base = { red: "Lion", blue: "Saltwater crocodile", segments, seed: 3, reducedMotion: false } as const;
const sleep = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const rigOf = (side: string) => screen.getByTestId("rig-stage").querySelector(`[data-side="${side}"] [data-rig]`)!.getAttribute("data-rig");

describe("switching species", () => {
  it("survives every transition on either side and draws the new rig", () => {
    const { rerender } = render(<RigStage {...base} playing={false} />);
    for (const from of SPECIES) for (const to of SPECIES) {
      for (const side of ["red", "blue"] as const) {
        rerender(<RigStage {...base} playing={false} {...{ [side]: from }} />);
        rerender(<RigStage {...base} playing={false} {...{ [side]: to }} />);
        expect(rigOf(side), `${side} ${from} -> ${to}`).toBe(to);
      }
    }
  });
});

describe("playback cleanup", () => {
  it("keeps a scrub made while playing", async () => {
    const seek = createRef<RigStageHandle>();
    const seen: number[] = [];
    const props = { ...base, seekRef: seek, onProgress: (ms: number) => seen.push(ms) };
    const { rerender } = render(<RigStage {...props} playing />);
    await sleep(80);
    act(() => seek.current!.seek(800));
    rerender(<RigStage {...props} playing={false} />);
    await sleep(80);
    expect(seen.at(-1)).toBe(800);
  });

  it("does not touch a detached stage when unmounted mid-playback", async () => {
    const errors = vi.fn();
    window.addEventListener("error", errors);
    const progress = vi.fn();
    const { unmount } = render(<RigStage {...base} playing onProgress={progress} />);
    await sleep(80);
    expect(progress.mock.calls.length).toBeGreaterThan(1);
    unmount();
    const after = progress.mock.calls.length;
    await sleep(80);
    window.removeEventListener("error", errors);
    expect(progress.mock.calls.length).toBe(after);
    expect(errors).not.toHaveBeenCalled();
  });
});
