// A grapple ends as a push apart, not a jump: however big the animals and the stage, the two bodies never part by more
// than a set share of the stage's width in 80 ms.
import { describe, expect, it } from "vitest";
import { mass, PAIRS } from "./contact-bouts";
import { SIZES, TERRAINS } from "./look-audit";
import { RIGS } from "./rigs";
import { anchorPoint, layoutScene } from "./scene";
import { BEAT_MS, PHASE_MS } from "./clock";
import { frameOnce } from "./frame-once";
import { buildTimeline } from "./timeline";

const SETTLE_MS = BEAT_MS - PHASE_MS;

/**
 * The most the two bodies' centres may part in 80 ms, as a share of the stage's width: for two of the paw-gripping quad body type (a lion's
 * lock-up ended in 15 to 20% before), and for the rest (the gorilla afloat, whose whole stance unwinds as it lets go, is the fastest).
 */
export const PARTING = { quad: 0.13, other: 0.18 };
const WINDOW = 80;

describe("the end of a grapple", { timeout: 300_000 }, () => {
  it(`parts the two bodies by at most ${PARTING.quad * 100}% (${PARTING.other * 100}% for the rest) of the stage in ${WINDOW} ms`, () => {
    const faults: string[] = [];
    for (const size of ["phone", "desktop"] as const) for (const terrain of TERRAINS) for (const [a, b] of PAIRS) {
      const scene = layoutScene(SIZES[size], { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
      for (const actor of [null, "red", "blue"] as const) {
        const tl = buildTimeline(scene, [{ action: "grapple", actor }], 4);
        const apart = (t: number) => {
          const f = frameOnce(tl, t);
          return Math.abs(anchorPoint(scene, "blue", f.fighters.blue, "swim")[0] - anchorPoint(scene, "red", f.fighters.red, "swim")[0]);
        };
        let worst = 0, at = 0;
        for (let t = SETTLE_MS - 50; t + WINDOW < BEAT_MS; t += 10) {
          const d = apart(t + WINDOW) - apart(t);
          if (d > worst) { worst = d; at = t; }
        }
        const limit = PARTING[RIGS[a].body === "quad" && RIGS[b].body === "quad" ? "quad" : "other"];
        if (worst > limit * scene.width) faults.push(`${a} v ${b} ${terrain} ${size} ${actor ?? "lock-up"}: ${(worst / scene.width * 100).toFixed(1)}% in ${WINDOW} ms at ${at}`);
      }
    }
    expect([faults.length, ...faults.slice(0, 8)]).toEqual([0]);
  });
});
