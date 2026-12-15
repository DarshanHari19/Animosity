// Contact between the frames anyone thought to check: grips on the desktop stage.
import { describe, expect, it } from "vitest";
import { BEAT_MS, PHASE_MS } from "./clock";
import { bouts, heightOf, LET_GO, OFFSET, other, SIZES, STEP, worst } from "./contact-bouts";
import { RIGS } from "./rigs";
import { anchorPoint, fighterPolygons, signedDistance } from "./scene";
import { buildTimeline, frameAt } from "./timeline";

const size = SIZES[1]!;

describe("contact between frames", { timeout: 180_000 }, () => {
  it("keeps every gripping anchor on the target from the blow until it lets go", () => {
    const faults = worst();
    for (const { where, scene, specs, beat, actor } of bouts("grapple", size)) {
      const tl = buildTimeline(scene, specs, 4);
      const victim = other(actor);
      const strikes = RIGS[scene[actor].species].contacts.grapple.strike;
      for (let wall = PHASE_MS + OFFSET; wall < LET_GO; wall += STEP) {
        const f = frameAt(tl, beat * BEAT_MS + wall);
        const body = fighterPolygons(scene, victim, f.fighters[victim]);
        const buried = Math.max(8, heightOf(body.flat()) * 0.1);
        for (const name of strikes) {
          const gap = signedDistance(anchorPoint(scene, actor, f.fighters[actor], name), body);
          faults.note(where, Math.max(gap - 6, -buried - gap), `${name} ${gap.toFixed(1)}px at ${wall}`);
        }
      }
    }
    expect(faults.list()).toEqual([]);
  });
});
