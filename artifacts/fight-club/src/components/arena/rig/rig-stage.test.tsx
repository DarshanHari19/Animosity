import { render, screen } from "@testing-library/react";
import { animate } from "framer-motion";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getClip } from "./clips";
import { jointMatrices, samplePose } from "./pose";
import { RigFigure } from "./rig-figure";
import { RigStage } from "./rig-stage";
import { RIGS } from "./rigs";
import { soloSegments } from "./timeline";

const controls = { stop: vi.fn(), pause: vi.fn(), play: vi.fn(), time: 0, speed: 1 };
vi.mock("framer-motion", () => ({ animate: vi.fn(() => controls) }));
vi.mock("./rig.css", () => ({}));

const props = { red: "Lion", blue: "Saltwater crocodile", segments: soloSegments("bite", "red"), seed: 3, playing: true } as const;
const jaw = () => screen.getByTestId("rig-stage").querySelector('[data-side="red"] [data-joint="jaw"]')!.getAttribute("transform")!;

beforeEach(() => vi.mocked(animate).mockClear());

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
  it("drives the whole timeline with one Motion animation and repaints from it", () => {
    render(<RigStage {...props} reducedMotion={false} />);
    expect(animate).toHaveBeenCalledTimes(1);
    const [from, to, options] = vi.mocked(animate).mock.calls[0] as unknown as [number, number, {
      duration: number; ease: string; onUpdate: (ms: number) => void;
    }];
    expect(from).toBe(0);
    expect(options.duration).toBeCloseTo(to / 1000);
    expect(options.ease).toBe("linear");
    const before = jaw();
    options.onUpdate(300);
    expect(jaw()).not.toBe(before);
  });

  it("stops the animation when it unmounts", () => {
    const { unmount } = render(<RigStage {...props} reducedMotion={false} />);
    controls.stop.mockClear();
    unmount();
    expect(controls.stop).toHaveBeenCalled();
  });

  it("never animates under reduced motion and holds the contact pose", () => {
    render(<RigStage {...props} reducedMotion />);
    expect(animate).not.toHaveBeenCalled();
    const held = jaw();
    expect(screen.getByTestId("rig-stage").getAttribute("data-motion")).toBe("reduced");
    expect(screen.getByTestId("rig-scene").getAttribute("transform")).toBe("translate(0 0)");
    const burst = screen.getByTestId("rig-stage").querySelector('[data-fx="burst"]')!;
    expect(burst.getAttribute("points")).not.toBe("");
    expect(held).toContain("matrix(");
  });
});
