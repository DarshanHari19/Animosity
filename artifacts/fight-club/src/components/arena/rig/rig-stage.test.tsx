import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { getClip } from "./clips";
import { jointMatrices, samplePose } from "./pose";
import { RigFigure } from "./rig-figure";
import { RigStage } from "./rig-stage";
import { RIGS } from "./rigs";
import { soloSegments } from "./timeline";

vi.mock("./rig.css", () => ({}));

const props = { red: "Lion", blue: "Saltwater crocodile", segments: soloSegments("bite", "red"), seed: 3, playing: true } as const;
const jaw = () => screen.getByTestId("rig-stage").querySelector('[data-side="red"] [data-joint="jaw"]')!.getAttribute("transform")!;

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

// Real framer-motion: a mocked `animate` is how both lifecycle crashes got through.
describe("RigStage", () => {
  const sleep = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

  it("plays the timeline from the start and repaints from it", async () => {
    const seen: number[] = [];
    render(<RigStage {...props} reducedMotion={false} onProgress={(ms) => seen.push(ms)} />);
    const before = jaw();
    await sleep(250);
    expect(seen[0]).toBe(0);
    expect(seen.at(-1)).toBeGreaterThan(150);
    expect(seen.at(-1)).toBeLessThan(600);
    expect(jaw()).not.toBe(before);
  });

  it("stops the animation when it unmounts", async () => {
    const onProgress = vi.fn();
    const { unmount } = render(<RigStage {...props} reducedMotion={false} onProgress={onProgress} />);
    await sleep(60);
    unmount();
    const calls = onProgress.mock.calls.length;
    await sleep(60);
    expect(onProgress.mock.calls.length).toBe(calls);
  });

  it("never animates under reduced motion and holds the contact pose", async () => {
    render(<RigStage {...props} reducedMotion />);
    const held = jaw();
    await sleep(120);
    expect(jaw()).toBe(held);
    expect(screen.getByTestId("rig-stage").getAttribute("data-motion")).toBe("reduced");
    expect(screen.getByTestId("rig-scene").getAttribute("transform")).toBe("translate(0 0)");
    const burst = screen.getByTestId("rig-stage").querySelector('[data-fx="burst"]')!;
    expect(burst.getAttribute("points")).not.toBe("");
    expect(held).toContain("matrix(");
  });
});
