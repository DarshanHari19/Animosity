// Contact between the frames anyone thought to check: dodges on the desktop stage.
import { describe, expect, it } from "vitest";
import { BEAT_MS, PHASE_MS } from "./clock";
import { bouts, into, OFFSET, other, SIZES, STEP, worst } from "./contact-bouts";
import { RIGS } from "./rigs";
import { anchorPoint, fighterPolygons, signedDistance } from "./scene";
import { buildTimeline, frameAt } from "./timeline";

const size = SIZES[1]!;

describe("contact between frames", { timeout: 180_000 }, () => {
  it("never lets an attack touch the dodger", () => {
    const faults = worst();
    for (const { where, scene, specs, beat, actor } of bouts("dodge", size)) {
      const tl = buildTimeline(scene, specs, 4);
      const attacker = other(actor);
      const strikes = RIGS[scene[attacker].species].contacts.charge.strike;
      for (let wall = OFFSET; wall < BEAT_MS; wall += STEP) {
        const f = frameAt(tl, beat * BEAT_MS + wall);
        const body = fighterPolygons(scene, actor, f.fighters[actor]);
        const need = Math.abs(wall - PHASE_MS) <= 100 ? 8 : 2;
        for (const name of strikes) {
          const gap = signedDistance(anchorPoint(scene, attacker, f.fighters[attacker], name), body);
          faults.note(where, need - gap, `${name} ${gap.toFixed(1)}px at ${wall}`);
        }
        const theirs = fighterPolygons(scene, attacker, f.fighters[attacker]);
        const deep = Math.max(into(theirs, body), into(body, theirs));
        faults.note(`${where} silhouette`, deep - 0.5, `silhouettes overlap ${deep.toFixed(1)}px at ${wall}`);
      }
    }
    expect(faults.list()).toEqual([]);
  });
});
