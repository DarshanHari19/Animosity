// The camera never loses a fighter on the desktop stage.
import { describe, expect, it } from "vitest";
import { BEAT_MS } from "./clock";
import { SPECIES } from "./rigs";
import { fighterPolygons, layoutScene } from "./scene";
import { buildTimeline, FULL_BOUT, frameAt } from "./timeline";
import type { Species } from "./types";

const MASS: Record<Species, number> = { Lion: 188, "Saltwater crocodile": 408, "African bush elephant": 6000, Orca: 4860 };
const WIDE = { width: 920, height: 440 };
const PAIRS: [Species, Species][] = SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as [Species, Species]));

describe("framing", () => {
  it("keeps every fighter, outline and star inside the stage through a whole bout, on every floor", () => {
    const faults = new Map<string, number>();
    const fault = (key: string, by: number) => { if (by > 0) faults.set(key, Math.max(faults.get(key) ?? 0, Math.round(by))); };
    for (const size of [WIDE]) for (const [a, b] of PAIRS) for (const terrain of ["sand", "shallows", "ocean"] as const) {
      const placed = layoutScene(size, { species: a, mass: MASS[a] }, { species: b, mass: MASS[b] }, terrain);
      for (const actor of ["red", "blue"] as const) {
        const tl = buildTimeline(placed, FULL_BOUT.map((s) => ({ ...s, actor })), 4);
        for (let t = 0; t <= tl.total; t += 250) {
          const f = frameAt(tl, t);
          const where = `${a} v ${b} ${terrain} ${size.width} beat ${Math.floor(t / BEAT_MS)} actor ${actor}`;
          for (const side of ["red", "blue"] as const) {
            for (const [x, y] of fighterPolygons(tl.scene, side, f.fighters[side]).flat()) {
              fault(`${where}: ${side} side`, Math.max(1.5 - x, x - (size.width - 1.5)));
              fault(`${where}: ${side} top`, -y);
            }
          }
          for (const star of f.fx.stars) fault(`${where}: star`, Math.max(star.r - star.x, star.x + star.r - size.width));
        }
      }
    }
    expect([...faults]).toEqual([]);
  }, 60_000);
});
