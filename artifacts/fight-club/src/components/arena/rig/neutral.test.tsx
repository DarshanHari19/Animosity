// Neutral beats (no named actor) favour neither side: both close on one shared progress curve, and every pair, not only a
// mirror, is given room to be seen closing in before the blow.
import { describe, expect, it } from "vitest";
import { DESKTOP, PAIRS, PHONE } from "./acceptance";
import { BEAT_MS, PHASE_MS } from "./clock";
import { mass } from "./contact-bouts";
import { layoutScene } from "./scene";
import { frameOnce } from "./frame-once";
import { buildTimeline } from "./timeline";
import type { Move, SegmentSpec, Side, Terrain } from "./types";

const TERRAINS: Terrain[] = ["sand", "shallows", "ocean"];
const neutral = (action: Move): SegmentSpec => ({ action, actor: null });
const scenes = function* (size: typeof PHONE) {
  for (const terrain of TERRAINS) for (const [a, b] of PAIRS) {
    yield { where: `${a} v ${b} ${terrain} ${size.width}`, scene: layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain) };
  }
};

describe("neutral beats close on one shared progress curve", () => {
  for (const size of [PHONE, DESKTOP]) {
    it(`${size.width} wide: both reach 90% of their travel within 33 ms of each other, and are within 10 points of the same share all the way`, () => {
      const faults: string[] = [];
      for (const { where, scene } of scenes(size)) {
        const specs = [neutral("approach"), neutral("charge"), neutral("bite"), neutral("grapple")];
        const tl = buildTimeline(scene, specs, 4);
        specs.forEach((spec, beat) => {
          const dx = (side: Side, t: number) => frameOnce(tl, beat * BEAT_MS + t).fighters[side].dx;
          const sides = (["red", "blue"] as const).map((side) => {
            const base = dx(side, 0), travel = dx(side, PHASE_MS) - base;
            let t90 = Infinity;
            for (let t = 0; t <= PHASE_MS; t += 5) if (Math.abs(dx(side, t) - base) >= 0.9 * Math.abs(travel)) { t90 = t; break; }
            return { base, travel, t90 };
          });
          if (sides.some((s) => Math.abs(s.travel) < 1)) return;
          if (Math.abs(sides[0]!.t90 - sides[1]!.t90) > 33) faults.push(`${where} ${spec.action}: 90% at ${sides[0]!.t90} and ${sides[1]!.t90} ms`);
          let worst = 0, at = 0;
          for (let t = 0; t <= PHASE_MS; t += 25) {
            const gap = Math.abs((dx("red", t) - sides[0]!.base) / sides[0]!.travel - (dx("blue", t) - sides[1]!.base) / sides[1]!.travel);
            if (gap > worst) { worst = gap; at = t; }
          }
          if (worst > 0.1) faults.push(`${where} ${spec.action}: shares ${(worst * 100).toFixed(0)} points apart at ${at} ms`);
        });
      }
      expect([faults.length, ...faults.slice(0, 300)]).toEqual([0]);
    }, 60_000);
  }
});

describe("every pair is given room to close in before the blow, on a phone", () => {
  it("each closes at least 9 px in a neutral approach, and still lunges 20 px, after one approach or two", () => {
    const faults: string[] = [];
    for (const { where, scene } of scenes(PHONE)) for (const move of ["charge", "bite", "grapple"] as const) for (const before of [1, 2]) {
      const specs = [...Array(before).fill(neutral("approach")), neutral(move)] as SegmentSpec[];
      const tl = buildTimeline(scene, specs, 4);
      for (const side of ["red", "blue"] as const) {
        const closed = frameOnce(tl, BEAT_MS - 1).fighters[side].dx - frameOnce(tl, 0).fighters[side].dx;
        let back = Infinity;
        for (let t = 0; t <= PHASE_MS; t += 25) back = Math.min(back, frameOnce(tl, before * BEAT_MS + t).fighters[side].dx);
        const lunge = frameOnce(tl, before * BEAT_MS + PHASE_MS).fighters[side].dx - back;
        if (closed < 9) faults.push(`${where} ${side} ${before} approach(es) then ${move}: closes ${closed.toFixed(1)} px`);
        if (lunge < 20) faults.push(`${where} ${side} ${before} approach(es) then ${move}: lunges ${lunge.toFixed(1)} px`);
      }
    }
    expect([faults.length, ...faults.slice(0, 300)]).toEqual([0]);
  }, 60_000);
});

describe("a neutral blow is recoiled from by both sides alike", () => {
  for (const size of [PHONE, DESKTOP]) {
    it(`${size.width} wide: the room the two need to come clear of each other is shared equally, whichever blow it is`, () => {
      const faults: string[] = [];
      for (const { where, scene } of scenes(size)) {
        const specs = [neutral("charge"), neutral("bite"), neutral("finish")];
        const tl = buildTimeline(scene, specs, 4);
        tl.segments.forEach((segment, beat) => {
          const { red, blue } = segment.tracks;
          if (Math.abs((red.back ?? 0) - (blue.back ?? 0)) > 0.01) faults.push(`${where} ${specs[beat]!.action}: red backs off ${red.back?.toFixed(1)} px, blue ${blue.back?.toFixed(1)} px`);
        });
      }
      expect([faults.length, ...faults.slice(0, 10)]).toEqual([0]);
    }, 60_000);
  }

  it("a gorilla and a Komodo dragon that charge together come back from the clash the same distance, through the whole recoil (phone, sand)", () => {
    // The gorilla's blow on a smaller long animal asks for 16 px more clearance; that fell to the gorilla alone: it was 18.95 px back at 1500 ms, the dragon 2.95.
    const scene = layoutScene(PHONE, { species: "Gorilla", mass: mass("Gorilla") }, { species: "Komodo dragon", mass: mass("Komodo dragon") }, "sand");
    const tl = buildTimeline(scene, [neutral("charge")], 4);
    const back = (side: Side, t: number) => frameOnce(tl, PHASE_MS).fighters[side].dx - frameOnce(tl, t).fighters[side].dx;
    for (let t = 1000; t <= 2250; t += 125) expect(Math.abs(back("red", t) - back("blue", t))).toBeLessThan(1);
  });
});

describe("a neutral charge, dodge or finish kicks up dust under both sides alike", () => {
  it("each side takes off and lands in the same number of puffs, every pair and floor, on a phone", () => {
    const faults: string[] = [];
    for (const { where, scene } of scenes(PHONE)) {
      const specs = [neutral("charge"), neutral("dodge"), neutral("finish")];
      const tl = buildTimeline(scene, specs, 4);
      tl.segments.forEach((segment, beat) => {
        const count = (side: Side) => segment.dust.filter((d) => d.side === side).length;
        if (count("red") !== count("blue")) faults.push(`${where} ${specs[beat]!.action}: ${count("red")} puffs under red, ${count("blue")} under blue`);
      });
    }
    expect([faults.length, ...faults.slice(0, 10)]).toEqual([0]);
  }, 60_000);
});
