// Contact between the frames anyone thought to check. The geometry here is what the stage paints, sampled
// on a grid that no part of the solver shares.
import { describe, expect, it } from "vitest";
import traits from "../../../../../api-server/server/traits.json";
import { BEAT_MS, PHASE_MS } from "./clock";
import { RIGS, SPECIES } from "./rigs";
import { anchorPoint, fighterPolygons, layoutScene, signedDistance, type Scene } from "./scene";
import { buildTimeline, FULL_BOUT, frameAt, soloSegments, type Frame } from "./timeline";
import type { SegmentSpec, Side, Species, Terrain } from "./types";

const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
const SIZES = [{ width: 358, height: 340 }, { width: 920, height: 440 }];
const TERRAINS: Terrain[] = ["sand", "shallows", "ocean"];
const PAIRS = SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as const));
const SIDES = ["red", "blue"] as const;
const other = (s: Side): Side => (s === "red" ? "blue" : "red");

/** Deliberately unlike any step inside the solver, and offset from the beat's own marks. */
const STEP = 7, OFFSET = 2.5;
const LET_GO = BEAT_MS - PHASE_MS;

type Bout = { where: string; scene: Scene; specs: SegmentSpec[]; beat: number; actor: Side };

/** One move on its own, and the same move in the middle of a whole bout, for every pairing and floor. */
function* bouts(action: "grapple" | "dodge"): Generator<Bout> {
  for (const size of SIZES) for (const [a, b] of PAIRS) for (const terrain of TERRAINS) {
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
function worst() {
  const found = new Map<string, { by: number; text: string }>();
  return {
    note(where: string, by: number, text: string) {
      if (by > 0 && by > (found.get(where)?.by ?? 0)) found.set(where, { by, text });
    },
    list: () => [...found].map(([where, { text }]) => `${where}: ${text}`),
  };
}

const heightOf = (points: [number, number][]) => Math.max(...points.map((p) => p[1])) - Math.min(...points.map((p) => p[1]));

/** How far into `body` the deepest corner of `shape` reaches, in pixels. */
function into(shape: [number, number][][], body: [number, number][][]): number {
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

describe("contact between frames", { timeout: 180_000 }, () => {
  it("keeps every gripping anchor on the target from the blow until it lets go", () => {
    const faults = worst();
    for (const { where, scene, specs, beat, actor } of bouts("grapple")) {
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

  it("never lets an attack touch the dodger", () => {
    const faults = worst();
    for (const { where, scene, specs, beat, actor } of bouts("dodge")) {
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

  it("clears the elephant's dodge of the lion at the instant that slipped through", () => {
    const scene = layoutScene({ width: 920, height: 440 }, { species: "African bush elephant", mass: mass("African bush elephant") }, { species: "Lion", mass: mass("Lion") });
    const tl = buildTimeline(scene, soloSegments("dodge", "red"), 4);
    for (let wall = 900; wall <= 1000; wall += 1) {
      const f = frameAt(tl, wall);
      const gap = signedDistance(anchorPoint(scene, "blue", f.fighters.blue, "jaw"), fighterPolygons(scene, "red", f.fighters.red));
      expect(gap, `at ${wall}`).toBeGreaterThanOrEqual(2);
    }
  });

  it("moves every anchor smoothly from one frame to the next", () => {
    const faults = worst();
    const points = (scene: Scene, f: Frame, side: Side) =>
      Object.keys(RIGS[scene[side].species].anchors).map((name) => [name, anchorPoint(scene, side, f.fighters[side], name)] as const);
    for (const size of SIZES) for (const [a, b] of PAIRS) for (const terrain of ["sand", "shallows"] as const) {
      const scene = layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
      const tl = buildTimeline(scene, FULL_BOUT, 4);
      // The dodge, the grapple and the finish: where poses are solved, not just sampled from a clip.
      let last: Record<Side, ReturnType<typeof points>> | null = null;
      for (let t = 3 * BEAT_MS; t <= 6 * BEAT_MS; t += 5) {
        const f = frameAt(tl, t);
        const now = { red: points(scene, f, "red"), blue: points(scene, f, "blue") };
        if (last) for (const side of SIDES) now[side].forEach(([name, [x, y]], i) => {
          const [, [px, py]] = last![side][i]!;
          const moved = Math.hypot(x - px, y - py);
          faults.note(`${a} v ${b} ${terrain} ${size.width} ${side}`, moved - size.width * 0.05, `${name} jumped ${moved.toFixed(0)}px at ${t}`);
        });
        last = now;
      }
    }
    expect(faults.list()).toEqual([]);
  });
});
