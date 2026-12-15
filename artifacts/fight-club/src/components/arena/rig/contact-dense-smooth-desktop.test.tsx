// Contact between the frames anyone thought to check: movement on the desktop stage.
import { describe, expect, it } from "vitest";
import { mass, PAIRS, SIDES, SIZES, TERRAINS, worst } from "./contact-bouts";
import { RIGS } from "./rigs";
import { anchorPoint, fighterMatrices, layoutScene, type Scene } from "./scene";
import { buildTimeline, FULL_BOUT, frameAt, type Frame } from "./timeline";
import type { Side } from "./types";

const size = SIZES[1]!;

describe("contact between frames", { timeout: 180_000 }, () => {
  it("moves every anchor smoothly from one frame to the next", () => {
    const faults = worst();
    const points = (scene: Scene, f: Frame, side: Side) => {
      const m = fighterMatrices(scene, side, f.fighters[side]);
      return Object.keys(RIGS[scene[side].species].anchors).map((name) => [name, anchorPoint(scene, side, f.fighters[side], name, m)] as const);
    };
    for (const [a, b] of PAIRS) for (const terrain of TERRAINS) {
      const scene = layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
      const tl = buildTimeline(scene, FULL_BOUT, 4);
      let last: Record<Side, ReturnType<typeof points>> | null = null;
      for (let t = 0; t <= tl.total; t += 5) {
        const f = frameAt(tl, t);
        const now = { red: points(scene, f, "red"), blue: points(scene, f, "blue") };
        if (last) for (const side of SIDES) now[side].forEach(([name, [x, y]], i) => {
          const [, [px, py]] = last![side][i]!;
          const moved = Math.hypot(x - px, y - py);
          faults.note(`${a} v ${b} ${terrain} ${size.width} ${side}`, moved - size.width * 0.05, `${name} jumped ${moved.toFixed(0)}px at ${t}`);
        });
        last = now;
      }
    }
    expect(faults.list()).toEqual([]);
  });
});
