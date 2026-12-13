import { describe, expect, it } from "vitest";
import { getClip } from "./clips";
import { GROUND } from "./pose";
import { SPECIES } from "./rigs";
import { fighterPolygons, layoutScene, segmentDistance, toStage, weaponPoint } from "./scene";
import { animTime, buildTimeline, FULL_BOUT, frameAt, reducedFrame, soloSegments } from "./timeline";
import type { Side, Species } from "./types";

const MASS: Record<Species, number> = { Lion: 188, "Saltwater crocodile": 408, "African bush elephant": 6000 };
const PHONE = { width: 358, height: 340 };
const WIDE = { width: 920, height: 440 };
const scene = (red: Species, blue: Species, size = PHONE) =>
  layoutScene(size, { species: red, mass: MASS[red] }, { species: blue, mass: MASS[blue] });
const PAIRS: [Species, Species][] = SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as [Species, Species]));
const other = (s: Side): Side => (s === "red" ? "blue" : "red");

describe("layoutScene", () => {
  it("mirrors the blue corner and stands both on the same ground line", () => {
    const s = scene("Lion", "Lion");
    const [rx, ry] = toStage(s.red, [200, GROUND]);
    const [bx, by] = toStage(s.blue, [200, GROUND]);
    expect(rx + bx).toBeCloseTo(PHONE.width);
    expect(ry).toBeCloseTo(by);
    expect(s.red.dir).toBe(1);
    expect(s.blue.dir).toBe(-1);
  });

  it("keeps the cube-root mass scale between drawn animals", () => {
    const s = scene("Lion", "African bush elephant");
    const size = (p: typeof s.red) => Math.sqrt(p.extent[0] * p.extent[1]) * p.scale;
    expect(size(s.red) / size(s.blue)).toBeCloseTo(Math.cbrt(188 / 6000), 2);
  });

  it("keeps every figure inside the stage at rest", () => {
    for (const size of [PHONE, WIDE]) for (const [a, b] of PAIRS) {
      const tl = buildTimeline(scene(a, b, size), soloSegments("charge", "red"), 1);
      const f = frameAt(tl, 0);
      for (const side of ["red", "blue"] as const) {
        for (const [x, y] of fighterPolygons(tl.scene, side, f.fighters[side]).flat()) {
          expect(x).toBeGreaterThanOrEqual(-4);
          expect(x).toBeLessThanOrEqual(size.width + 4);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(size.height);
        }
      }
    }
  });
});

describe("contact", () => {
  it("touches the target for every pair, both actors, every hit action, phone and desktop", () => {
    const misses: string[] = [];
    for (const size of [PHONE, WIDE]) for (const [a, b] of PAIRS) for (const actor of ["red", "blue"] as const) {
      for (const action of ["charge", "bite", "grapple", "finish"] as const) {
        const tl = buildTimeline(scene(a, b, size), soloSegments(action, actor), 7);
        const seg = tl.segments[0]!;
        const f = frameAt(tl, seg.start + seg.contact);
        const tip = weaponPoint(tl.scene, actor, f.fighters[actor]);
        const gap = segmentDistance(tip, fighterPolygons(tl.scene, other(actor), f.fighters[other(actor)]));
        if (gap > 4) misses.push(`${a} v ${b} ${actor} ${action} ${size.width}: ${gap.toFixed(1)}px`);
        expect(f.fx.burst, `${a} ${b} ${action}`).not.toBeNull();
      }
    }
    expect(misses).toEqual([]);
  });

  it("puts the burst on the striking point", () => {
    const tl = buildTimeline(scene("African bush elephant", "Lion"), soloSegments("charge", "red"), 3);
    const seg = tl.segments[0]!;
    const f = frameAt(tl, seg.start + seg.contact);
    const tip = weaponPoint(tl.scene, "red", f.fighters.red);
    expect(Math.hypot(f.fx.burst!.x - tip[0], f.fx.burst!.y - tip[1])).toBeLessThan(6);
  });

  it("is a miss when dodged: no burst, and the dodger is airborne as the attack arrives", () => {
    const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), soloSegments("dodge", "red"), 3);
    const seg = tl.segments[0]!;
    for (let t = 0; t <= seg.length; t += 25) expect(frameAt(tl, t).fx.burst).toBeNull();
    const attack = frameAt(tl, seg.start + seg.tracks.blue.offset + getClip("Saltwater crocodile", "charge").contact.t);
    expect(attack.fighters.red.pose.root.lift).toBeGreaterThan(10);
  });
});

describe("clock and hit-stop", () => {
  it("freezes animation time for the hit-stop and then resumes", () => {
    expect(animTime(100, 500, 60)).toBe(100);
    expect(animTime(500, 500, 60)).toBe(500);
    expect(animTime(540, 500, 60)).toBe(500);
    expect(animTime(600, 500, 60)).toBe(540);
  });

  it("gives hit segments a seeded 45 to 75 ms hit-stop and misses none", () => {
    for (let seed = 1; seed < 60; seed++) {
      const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), FULL_BOUT, seed);
      for (const seg of tl.segments) {
        if (["charge", "bite", "grapple", "finish"].includes(seg.action)) {
          expect(seg.hitStop).toBeGreaterThanOrEqual(45);
          expect(seg.hitStop).toBeLessThanOrEqual(75);
        } else expect(seg.hitStop).toBe(0);
      }
    }
  });

  it("holds both fighters still through the hit-stop", () => {
    const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), soloSegments("bite", "red"), 2);
    const seg = tl.segments[0]!;
    const a = frameAt(tl, seg.start + seg.contact);
    const b = frameAt(tl, seg.start + seg.contact + seg.hitStop - 1);
    expect(b.fighters).toEqual(a.fighters);
  });

  it("is deterministic and clamps to the ends", () => {
    const tl = buildTimeline(scene("Lion", "African bush elephant"), FULL_BOUT, 9);
    const again = buildTimeline(scene("Lion", "African bush elephant"), FULL_BOUT, 9);
    for (let t = 0; t <= tl.total; t += 97) expect(frameAt(again, t)).toEqual(frameAt(tl, t));
    expect(frameAt(tl, -50)).toEqual(frameAt(tl, 0));
    expect(frameAt(tl, tl.total + 999)).toEqual(frameAt(tl, tl.total));
  });
});

describe("full bout", () => {
  it("chains approach, charge, bite, dodge, grapple and finish", () => {
    expect(FULL_BOUT.map((s) => s.action)).toEqual(["approach", "charge", "bite", "dodge", "grapple", "finish"]);
  });

  it("does not teleport a fighter between segments", () => {
    for (const [a, b] of PAIRS) {
      const tl = buildTimeline(scene(a, b), FULL_BOUT, 4);
      for (let i = 1; i < tl.segments.length; i++) {
        const before = frameAt(tl, tl.segments[i]!.start - 1);
        const after = frameAt(tl, tl.segments[i]!.start);
        for (const side of ["red", "blue"] as const) {
          expect(Math.abs(after.fighters[side].dx - before.fighters[side].dx), `${a} ${b} seg ${i} ${side}`).toBeLessThan(1);
        }
      }
    }
  });

  it("ends with the target knocked down and dazed, at rest on the ground and on stage", () => {
    for (const [a, b] of PAIRS) {
      const tl = buildTimeline(scene(a, b), FULL_BOUT, 4);
      const end = frameAt(tl, tl.total);
      const actor = FULL_BOUT.at(-1)!.actor;
      const down = end.fighters[other(actor)];
      expect(down.pose.eyes).toBe("dazed");
      const pts = fighterPolygons(tl.scene, other(actor), down).flat();
      expect(Math.max(...pts.map((p) => p[1]))).toBeCloseTo(tl.scene.groundY, 0);
      for (const [x] of pts) {
        expect(x, `${a} ${b}`).toBeGreaterThanOrEqual(-6);
        expect(x, `${a} ${b}`).toBeLessThanOrEqual(PHONE.width + 6);
      }
    }
  });
});

describe("reduced motion", () => {
  const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), FULL_BOUT, 4);

  it("holds the contact pose of each hit with a static mark and no shake, dust or dashes", () => {
    const bite = tl.segments.findIndex((s) => s.action === "bite");
    const f = reducedFrame(tl, bite);
    const live = frameAt(tl, tl.segments[bite]!.start + tl.segments[bite]!.contact);
    expect(f.fighters).toEqual(live.fighters);
    expect(f.fx.shake).toEqual({ x: 0, y: 0 });
    expect(f.fx.dust).toEqual([]);
    expect(f.fx.dashes).toEqual([]);
    expect(f.fx.burst).not.toBeNull();
  });

  it("holds the end pose for the finish", () => {
    const f = reducedFrame(tl, tl.segments.length - 1);
    expect(f.fighters).toEqual(frameAt(tl, tl.total).fighters);
    expect(f.fx.shake).toEqual({ x: 0, y: 0 });
  });
});
