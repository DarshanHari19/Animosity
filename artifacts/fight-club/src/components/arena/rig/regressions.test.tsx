// Named reproductions from review. Each reads what the stage would paint, travel and lift included.
import { describe, expect, it } from "vitest";
import traits from "../../../../../api-server/server/traits.json";
import { apply } from "./pose";
import { RIGS } from "./rigs";
import { fighterMatrices, fighterPolygons, layoutScene, signedDistance, toStage, type Fighter, type Scene } from "./scene";
import { BEAT_MS, PHASE_MS } from "./clock";
import { buildTimeline, frameAt } from "./timeline";
import type { Side, Species } from "./types";

const SIZES = [{ width: 358, height: 340 }, { width: 920, height: 440 }];
const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
const scene = (size: (typeof SIZES)[number], red: Species, blue: Species, terrain: "sand" | "ocean") =>
  layoutScene(size, { species: red, mass: mass(red) }, { species: blue, mass: mass(blue) }, terrain);

/** How far the lowest foot is below the ground the pose stands it on; negative is above it. */
function footError(s: Scene, side: Side, fighter: Fighter): number {
  const p = s[side];
  const m = fighterMatrices(s, side, fighter);
  let low = -Infinity;
  for (const part of RIGS[p.species].parts) {
    if (!/^[nf][fh]\d$/.test(part.joint)) continue;
    for (const shape of part.shapes) {
      if (shape.detail) continue;
      shape.pts.forEach((pt, i) => {
        low = Math.max(low, toStage(p, apply(m[shape.bind?.[i] ?? part.joint]!, pt), fighter.dx, fighter.dy)[1]);
      });
    }
  }
  return low - (s.groundY - Math.max(0, fighter.pose.root.lift) * p.scale);
}

describe("an elephant grappling a lion on land", () => {
  it("keeps both animals' feet on the ground, neither sunk nor floating", () => {
    for (const size of SIZES) {
      const s = scene(size, "African bush elephant", "Lion", "sand");
      const tl = buildTimeline(s, [{ action: "grapple", actor: "red" }], 4);
      let worst = 0;
      for (let t = 0; t < BEAT_MS; t += 25) {
        const frame = frameAt(tl, t);
        for (const side of ["red", "blue"] as const) worst = Math.max(worst, Math.abs(footError(s, side, frame.fighters[side])));
      }
      expect(worst, `${size.width} wide`).toBeLessThanOrEqual(2);
    }
  });
});

describe("a dodge straight after the other's approach, in deep water", () => {
  it("leaves the attacker room to lunge and never drives one body into the other", () => {
    for (const size of SIZES) {
      const s = scene(size, "African bush elephant", "Saltwater crocodile", "ocean");
      const tl = buildTimeline(s, [{ action: "approach", actor: "blue" }, { action: "dodge", actor: "red" }], 4);
      let back = Infinity, deepest = Infinity;
      for (let t = 0; t <= PHASE_MS; t += 25) back = Math.min(back, frameAt(tl, BEAT_MS + t).fighters.blue.dx);
      for (let t = 0; t < BEAT_MS; t += 11) {
        const frame = frameAt(tl, BEAT_MS + t);
        const body = fighterPolygons(s, "blue", frame.fighters.blue);
        for (const point of fighterPolygons(s, "red", frame.fighters.red).flat()) deepest = Math.min(deepest, signedDistance(point, body));
      }
      expect(deepest, `${size.width} wide, clearance`).toBeGreaterThan(0);
      expect(frameAt(tl, BEAT_MS + PHASE_MS).fighters.blue.dx - back, `${size.width} wide, travel`).toBeGreaterThanOrEqual(24);
    }
  });
});
