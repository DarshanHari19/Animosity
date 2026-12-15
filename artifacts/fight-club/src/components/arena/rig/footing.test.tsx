// Feet stay on the sand.
import { describe, expect, it } from "vitest";
import { BEAT_MS } from "./clock";
import { shapePoints } from "./pose";
import { RIGS, SPECIES } from "./rigs";
import { fighterMatrices, layoutScene, toStage } from "./scene";
import { buildTimeline, FULL_BOUT, frameAt } from "./timeline";
import type { Species } from "./types";

const MASS: Record<Species, number> = { Lion: 188, "Saltwater crocodile": 408, "African bush elephant": 6000, Orca: 4860 };
const PHONE = { width: 358, height: 340 };
const WIDE = { width: 920, height: 440 };
const scene = (red: Species, blue: Species, size = PHONE) =>
  layoutScene(size, { species: red, mass: MASS[red] }, { species: blue, mass: MASS[blue] });
const PAIRS: [Species, Species][] = SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as [Species, Species]));

describe("footing", () => {
  it("keeps a foot on the sand whenever a standing fighter isn't leaping or thrown, even while it stoops to strike", () => {
    const faults = new Map<string, number>();
    for (const [a, b] of PAIRS) for (const actor of ["red", "blue"] as const) {
      const tl = buildTimeline(scene(a, b, WIDE), FULL_BOUT.map((s) => ({ ...s, actor })), 4);
      for (let t = 0; t <= tl.total; t += 250) {
        const beat = Math.min(FULL_BOUT.length - 1, Math.floor(t / BEAT_MS));
        const f = frameAt(tl, t);
        for (const side of ["red", "blue"] as const) {
          const fighter = f.fighters[side];
          const thrown = FULL_BOUT[beat]!.action === "finish" && side !== actor;
          if (thrown || fighter.pose.root.lift > 0) continue;
          const placement = tl.scene[side];
          const rig = RIGS[placement.species];
          const legs = rig.parts.filter((part) => /^[nf][fh]\d$/.test(part.joint));
          if (!legs.length) continue;
          const m = fighterMatrices(tl.scene, side, fighter);
          const lowest = Math.max(...legs.flatMap((part) => part.shapes.filter((shape) => !shape.detail)
            .flatMap((shape) => shapePoints(shape, part.joint, m).map((pt) => toStage(placement, pt)[1]))));
          const gap = tl.scene.groundY - lowest;
          if (gap > 8) {
            const key = `${a} v ${b} beat ${beat} actor ${actor}: ${side}`;
            faults.set(key, Math.max(faults.get(key) ?? 0, Math.round(gap)));
          }
        }
      }
    }
    expect([...faults]).toEqual([]);
  }, 60_000);
});
