import { describe, expect, it } from "vitest";
import { BEAT_MS, HOLD_MS, PHASE_MS, totalMs } from "./clock";
import { getClip } from "./clips";
import { GROUND, samplePose, shapePoints } from "./pose";
import { RIGS, SPECIES } from "./rigs";
import { anchorPoint, fighterMatrices, fighterPolygons, layoutScene, toStage } from "./scene";
import { buildTimeline, clipTime, CONTACT_MS, FULL_BOUT, frameAt, heldFrame, soloSegments } from "./timeline";
import type { Side, Species } from "./types";

const MASS: Record<Species, number> = { Lion: 188, "Saltwater crocodile": 408, "African bush elephant": 6000, Orca: 4860 };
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
  it("puts the burst on the striking point", () => {
    const tl = buildTimeline(scene("African bush elephant", "Lion"), soloSegments("charge", "red"), 3);
    const seg = tl.segments[0]!;
    const f = frameAt(tl, seg.start + CONTACT_MS);
    const tip = anchorPoint(tl.scene, "red", f.fighters.red, "tusk");
    expect(Math.hypot(f.fx.burst!.x - tip[0], f.fx.burst!.y - tip[1])).toBeLessThan(6);
  });

  it("is a miss when dodged: no burst, and the dodger is airborne as the attack arrives", () => {
    const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), soloSegments("dodge", "red"), 3);
    const seg = tl.segments[0]!;
    for (let t = 0; t <= BEAT_MS; t += 25) expect(frameAt(tl, t).fx.burst).toBeNull();
    const attack = frameAt(tl, seg.start + CONTACT_MS);
    expect(attack.fighters.red.pose.root.lift).toBeGreaterThan(10);
  });
});

describe("clock and hit-stop", () => {
  it("gives every beat one live-bout slot, with contact at the start of the contact phase", () => {
    const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), FULL_BOUT, 2);
    expect(tl.segments.map((s) => s.start)).toEqual(FULL_BOUT.map((_, i) => i * BEAT_MS));
    expect(tl.total).toBe(totalMs(FULL_BOUT.length));
    expect(CONTACT_MS).toBe(PHASE_MS);
  });

  it("is idle with no beats", () => {
    const tl = buildTimeline(scene("Lion", "Lion"), [], 2);
    expect(tl.total).toBe(0);
    const f = frameAt(tl, 500);
    expect(f.fighters.red.pose).toEqual(f.fighters.blue.pose);
    expect(f.fx.burst).toBeNull();
    expect(heldFrame(tl, 500)).toEqual(f);
  });

  it("fits every clip inside the phases: contact at 750 ms, hit-stop, then home by the end of the beat", () => {
    for (const species of SPECIES) for (const action of ["charge", "bite", "grapple", "finish", "approach", "retreat"] as const) {
      const clip = getClip(species, action);
      const at = (wall: number) => clipTime(clip, wall, 60);
      const label = `${species} ${action}`;
      expect(at(0), label).toBe(0);
      expect(at(CONTACT_MS), label).toBeCloseTo(clip.contact.t);
      expect(at(CONTACT_MS + 59), label).toBeCloseTo(clip.contact.t);
      expect(at(BEAT_MS), label).toBeCloseTo(clip.duration);
      expect(at(4 * PHASE_MS - PHASE_MS), label).toBeLessThanOrEqual(clip.recover);
      for (let wall = 1; wall <= BEAT_MS; wall += 7) expect(at(wall), `${label} ${wall}`).toBeGreaterThanOrEqual(at(wall - 1));
      expect(clip.recover, label).toBeGreaterThanOrEqual(clip.contact.t);
      expect(clip.recover, label).toBeLessThanOrEqual(clip.duration);
    }
  });

  it("holds the last beat through the verdict hold", () => {
    const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), FULL_BOUT, 2);
    expect(frameAt(tl, tl.total - HOLD_MS)).toEqual(frameAt(tl, tl.total));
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
    const a = frameAt(tl, seg.start + CONTACT_MS);
    const b = frameAt(tl, seg.start + CONTACT_MS + seg.hitStop - 1);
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
      const actor = FULL_BOUT.at(-1)!.actor!;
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

describe("framing", () => {
  it("keeps every fighter, outline and star inside the stage through a whole bout, on every floor", () => {
    const faults = new Map<string, number>();
    const fault = (key: string, by: number) => { if (by > 0) faults.set(key, Math.max(faults.get(key) ?? 0, Math.round(by))); };
    for (const size of [PHONE, WIDE]) for (const [a, b] of PAIRS) for (const terrain of ["sand", "shallows", "ocean"] as const) {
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

describe("a grapple nobody is shown winning", () => {
  it("death rolls only for a crocodile that is the known attacker", () => {
    const rolled = (actor: Side | null) => {
      const tl = buildTimeline(scene("Saltwater crocodile", "Saltwater crocodile"), [{ action: "grapple", actor }], 4);
      const turned = { red: false, blue: false };
      for (let t = 0; t <= BEAT_MS; t += 10) {
        for (const side of ["red", "blue"] as const) turned[side] ||= frameAt(tl, t).fighters[side].pose.root.sy < 0;
      }
      return turned;
    };
    expect(rolled("red")).toEqual({ red: true, blue: false });
    expect(rolled(null)).toEqual({ red: false, blue: false });
  });
});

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

describe("held poses under reduced motion", () => {
  const tl = buildTimeline(scene("Lion", "Saltwater crocodile"), FULL_BOUT, 4);
  const bite = tl.segments.findIndex((s) => s.action === "bite");
  const start = tl.segments[bite]!.start;
  const still = (f: ReturnType<typeof heldFrame>) => {
    expect(f.fx.shake).toEqual({ x: 0, y: 0 });
    expect(f.fx.dust).toEqual([]);
    expect(f.fx.dashes).toEqual([]);
  };

  it("samples one held pose per moment from the same clock", () => {
    const approach = heldFrame(tl, start + 10);
    expect(heldFrame(tl, start + PHASE_MS - 1)).toEqual(approach);
    expect(approach.fighters).toEqual(frameAt(tl, start).fighters);
    expect(approach.fx.burst).toBeNull();

    const contact = heldFrame(tl, start + PHASE_MS);
    expect(heldFrame(tl, start + 3 * PHASE_MS - 1)).toEqual(contact);
    expect(contact.fighters).toEqual(frameAt(tl, start + CONTACT_MS).fighters);
    expect(contact.fx.burst).not.toBeNull();

    const settle = heldFrame(tl, start + 3 * PHASE_MS);
    expect(settle.fighters).toEqual(frameAt(tl, start + BEAT_MS - 1).fighters);
    [approach, contact, settle].forEach(still);
  });

  it("shows the fallen loser from the finish's recoil to the verdict", () => {
    const finish = tl.segments.at(-1)!.start;
    const down = heldFrame(tl, finish + 2 * PHASE_MS);
    expect(down.fighters).toEqual(frameAt(tl, tl.total).fighters);
    expect(down.fx.stars.length).toBeGreaterThan(0);
    expect(heldFrame(tl, tl.total)).toEqual(down);
    still(down);
  });
});
