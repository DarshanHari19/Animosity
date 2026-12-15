// Contact between the frames anyone thought to check: grips in a mirror match.
import { describe, expect, it } from "vitest";
import { BEAT_MS, PHASE_MS } from "./clock";
import { heightOf, LET_GO, mass, OFFSET, other, SIDES, SIZES, STEP, TERRAINS, worst } from "./contact-bouts";
import { RIGS, SPECIES } from "./rigs";
import { anchorPoint, fighterPolygons, layoutScene, signedDistance } from "./scene";
import { buildTimeline, frameAt } from "./timeline";

describe("contact between frames", { timeout: 180_000 }, () => {
  it("keeps both animals of a mirror match holding each other", () => {
    const faults = worst();
    for (const size of SIZES) for (const species of SPECIES) for (const terrain of TERRAINS) {
      const scene = layoutScene(size, { species, mass: mass(species) }, { species, mass: mass(species) }, terrain);
      const tl = buildTimeline(scene, [{ action: "grapple", actor: null }], 4);
      for (let wall = PHASE_MS + OFFSET; wall < LET_GO; wall += STEP) {
        const f = frameAt(tl, wall);
        for (const side of SIDES) {
          const body = fighterPolygons(scene, other(side), f.fighters[other(side)]);
          const buried = Math.max(8, heightOf(body.flat()) * 0.1);
          for (const name of RIGS[species].contacts.grapple.strike) {
            const gap = signedDistance(anchorPoint(scene, side, f.fighters[side], name), body);
            faults.note(`${species} mirror ${terrain} ${size.width} ${side}`, Math.max(gap - 6, -buried - gap), `${name} ${gap.toFixed(1)}px at ${wall}`);
          }
        }
      }
    }
    expect(faults.list()).toEqual([]);
  });
});
