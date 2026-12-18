// What the dense contact tests share. The geometry here is what the stage paints, sampled on a grid that no
// part of the solver does.
import traits from "../../../../../api-server/server/traits.json";
import { BEAT_MS, PHASE_MS } from "./clock";
import { selectPairs } from "./pair-select";
import { SPECIES } from "./rigs";
import { layoutScene, signedDistance, type Scene } from "./scene";
import { FULL_BOUT, soloSegments } from "./timeline";
import type { SegmentSpec, Side, Species, Terrain } from "./types";

export const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
export const SIZES = [{ width: 358, height: 340 }, { width: 920, height: 440 }];
export const TERRAINS: Terrain[] = ["sand", "shallows", "ocean"];
export const PAIRS = SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as const));
export const SIDES = ["red", "blue"] as const;
export const other = (s: Side): Side => (s === "red" ? "blue" : "red");

/** Deliberately unlike any step inside the solver, and offset from the beat's own marks. */
export const STEP = 7, OFFSET = 2.5;
export const LET_GO = BEAT_MS - PHASE_MS;

export type Bout = { where: string; scene: Scene; specs: SegmentSpec[]; beat: number; actor: Side };

/** One move on its own, and the same move in the middle of a whole bout, for every pairing and floor. */
export function* bouts(action: "grapple" | "dodge", size: (typeof SIZES)[number]): Generator<Bout> {
  for (const [a, b] of selectPairs(PAIRS)) for (const terrain of TERRAINS) {
    const scene = layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
    for (const actor of SIDES) {
      const where = `${a} v ${b} ${terrain} ${size.width} ${actor} ${action}`;
      yield { where, scene, specs: soloSegments(action, actor), beat: 0, actor };
      const specs = FULL_BOUT.map((s) => (s.action === action ? { ...s, actor } : s));
      yield { where: `${where} chained`, scene, specs, beat: specs.findIndex((s) => s.action === action), actor };
    }
  }
}

/** The worst fault per bout, so a failure reads as a list of broken moves and not a wall of instants. */
export function worst() {
  const found = new Map<string, { by: number; text: string }>();
  return {
    note(where: string, by: number, text: string) {
      if (by > 0 && by > (found.get(where)?.by ?? 0)) found.set(where, { by, text });
    },
    list: () => [...found].map(([where, { text }]) => `${where}: ${text}`),
  };
}

export const heightOf = (points: [number, number][]) => Math.max(...points.map((p) => p[1])) - Math.min(...points.map((p) => p[1]));

/** How far into `body` the deepest corner of `shape` reaches, in pixels. */
export function into(shape: [number, number][][], body: [number, number][][]): number {
  const all = body.flat();
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let deepest = 0;
  for (const [x, y] of shape.flat()) {
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    deepest = Math.max(deepest, -signedDistance([x, y], body));
  }
  return deepest;
}
