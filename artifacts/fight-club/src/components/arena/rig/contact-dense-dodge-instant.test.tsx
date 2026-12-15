// Contact between the frames anyone thought to check: one dodge that once slipped through.
import { describe, expect, it } from "vitest";
import { mass } from "./contact-bouts";
import "./rigs";
import { anchorPoint, fighterPolygons, layoutScene, signedDistance } from "./scene";
import { buildTimeline, frameAt, soloSegments } from "./timeline";

describe("contact between frames", { timeout: 180_000 }, () => {
  it("clears the elephant's dodge of the lion at the instant that slipped through", () => {
    const scene = layoutScene({ width: 920, height: 440 }, { species: "African bush elephant", mass: mass("African bush elephant") }, { species: "Lion", mass: mass("Lion") });
    const tl = buildTimeline(scene, soloSegments("dodge", "red"), 4);
    for (let wall = 900; wall <= 1000; wall += 1) {
      const f = frameAt(tl, wall);
      const gap = signedDistance(anchorPoint(scene, "blue", f.fighters.blue, "jaw"), fighterPolygons(scene, "red", f.fighters.red));
      expect(gap, `at ${wall}`).toBeGreaterThanOrEqual(2);
    }
  });
});
