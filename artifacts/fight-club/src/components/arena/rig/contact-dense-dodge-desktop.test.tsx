// Contact between the frames anyone thought to check: dodges on the desktop stage.
import { describe, expect, it } from "vitest";
import { BEAT_MS } from "./clock";
import { bouts, into, OFFSET, other, SIZES, STEP, worst } from "./contact-bouts";
import { RIGS } from "./rigs";
import { anchorPoint, fighterPolygons, fighterShapes, signedDistance } from "./scene";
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
        const need = 4;
        for (const name of strikes) {
          const gap = signedDistance(anchorPoint(scene, attacker, f.fighters[attacker], name), body);
          faults.note(where, need - gap, `${name} ${gap.toFixed(1)}px at ${wall}`);
        }
        // Torsos only: trunks, ears, heads and limbs reach where they like, and the faces are read by the acceptance audit.
        const torso = (side: typeof actor) => {
          const s = fighterShapes(scene, side, f.fighters[side]);
          return s.polys.filter((_, i) => s.of!.owners[i] === "body");
        };
        const [mine, theirs] = [torso(actor), torso(attacker)];
        const deep = Math.max(into(theirs, mine), into(mine, theirs));
        faults.note(`${where} silhouette`, deep - (size.width < 500 ? 8 : 16), `silhouettes overlap ${deep.toFixed(1)}px at ${wall}`);
      }
    }
    expect(faults.list()).toEqual([]);
  });
});
