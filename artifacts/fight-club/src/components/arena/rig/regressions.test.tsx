// Named reproductions from review. Each reads what the stage would paint, travel and lift included.
import { describe, expect, it } from "vitest";
import traits from "../../../../../api-server/server/traits.json";
import { narrated } from "./acceptance";
import { buildBout } from "./bout";
import { meeting } from "./ink";
import { labFight } from "./lab-bout";
import { ACTIONS, getClip } from "./clips";
import { apply, neutralPose, owners, posedPolygons, samplePose } from "./pose";
import { OUTLINE } from "./rig-art";
import { RIGS } from "./rigs";
import { fighterMatrices, fighterPolygons, layoutScene, signedDistance, toStage, type Fighter, type Scene } from "./scene";
import { BEAT_MS, PHASE_MS } from "./clock";
import { buildTimeline, frameAt } from "./timeline";
import type { Side, Species, Terrain } from "./types";

const SIZES = [{ width: 358, height: 340 }, { width: 920, height: 440 }];
const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
const scene = (size: (typeof SIZES)[number], red: Species, blue: Species, terrain: Terrain) =>
  layoutScene(size, { species: red, mass: mass(red) }, { species: blue, mass: mass(blue) }, terrain);

/** How far the lowest foot's ink, outline included, is below the ground the pose stands it on; negative is above it. */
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
  return low + OUTLINE / 2 - (s.groundY - Math.max(0, fighter.pose.root.lift) * p.scale);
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

/** The lowest painted point of each leg, from its hip down, in stage pixels. */
function soles(s: Scene, side: Side, fighter: Fighter): Record<string, number> {
  const p = s[side];
  const m = fighterMatrices(s, side, fighter);
  const out: Record<string, number> = {};
  for (const part of RIGS[p.species].parts) {
    const leg = /^([nf][fh])\d$/.exec(part.joint)?.[1];
    if (!leg) continue;
    for (const shape of part.shapes) {
      if (shape.detail) continue;
      shape.pts.forEach((pt, i) => {
        out[leg] = Math.max(out[leg] ?? -Infinity, toStage(p, apply(m[shape.bind?.[i] ?? part.joint]!, pt), fighter.dx, fighter.dy)[1]);
      });
    }
  }
  return out;
}

describe("each planted foot of an elephant grappling a lion", () => {
  it("has its own sole on the ground, not only the lowest of the four", () => {
    const off: string[] = [];
    for (const size of SIZES) {
      const s = scene(size, "African bush elephant", "Lion", "sand");
      const tl = buildTimeline(s, [{ action: "grapple", actor: "red" }], 4);
      for (const [leg, y] of Object.entries(soles(s, "red", frameAt(tl, 1076).fighters.red))) {
        // What the eye sees: the sole with its outline, which reaches OUTLINE/2 past the geometry. A planted
        // foot's ink rests on the floor line, not below it and not above it.
        const inked = y + OUTLINE / 2 - s.groundY;
        if (Math.abs(inked) > 0.5) off.push(`${size.width} ${leg}: ink ${inked.toFixed(2)}px below the floor line (${(y - s.groundY).toFixed(2)}px for the sole)`);
      }
    }
    expect(off).toEqual([]);
  });
});

describe("an elephant grappling a crocodile in the shallows", () => {
  it("never paints the crocodile into the tusk, which takes no part in the hold", () => {
    const size = SIZES[1]!;
    const s = scene(size, "African bush elephant", "Saltwater crocodile", "shallows");
    const tl = buildTimeline(s, [{ action: "grapple", actor: "red" }], 4);
    const found: string[] = [];
    for (const t of [750, 1076]) {
      const f = frameAt(tl, t);
      const m = fighterMatrices(s, "red", f.fighters.red);
      const tusk = RIGS["African bush elephant"].parts.filter((part) => part.joint === "head")
        .flatMap((part) => part.shapes.filter((shape) => !shape.detail && shape.fill === "cream")
          .map((shape) => shape.pts.map((pt) => toStage(s.red, apply(m.head!, pt), f.fighters.red.dx, f.fighters.red.dy))));
      expect(tusk).toHaveLength(1);
      const croc = fighterPolygons(s, "blue", f.fighters.blue);
      const depth = Math.max(0, ...croc.flat().map((v) => -signedDistance(v, tusk)));
      if (meeting(tusk, croc)) found.push(`${t}ms: ink meets, ${depth.toFixed(2)}px deep`);
    }
    expect(found).toEqual([]);
  });
});

describe("elephant against elephant, as the lab narrates it", () => {
  it("gives both at least 24 px of charge after neutral approaches, on every floor", () => {
    const size = SIZES[0]!;
    const short: string[] = [];
    for (const environment of ["land", "shallow_water", "deep_water"] as const) {
      const name = "African bush elephant";
      const fight = labFight(name, name, environment, "forced_fight");
      const bout = buildBout({ beats: fight.beats, outcome: fight.result.outcome, mode: "forced_fight", environment, red: name, blue: name });
      const [approach, charge] = bout.segments;
      expect([approach!.action, approach!.actor, charge!.action, charge!.actor]).toEqual(["approach", null, "charge", null]);
      for (const before of [1, 2]) {
        const s = scene(size, name, name, bout.terrain);
        const tl = buildTimeline(s, [...Array(before).fill(approach!), charge!], 4);
        for (const side of ["red", "blue"] as const) {
          let back = Infinity;
          for (let t = 0; t <= PHASE_MS; t++) back = Math.min(back, frameAt(tl, before * BEAT_MS + t).fighters[side].dx);
          const travel = frameAt(tl, before * BEAT_MS + PHASE_MS).fighters[side].dx - back;
          if (travel < 24) short.push(`${environment}, ${before} approach(es), ${side}: ${travel.toFixed(2)}px`);
        }
      }
    }
    expect(short).toEqual([]);
  });
});

describe("the narrated bouts the audit plays", () => {
  it("covers every bout the lab adapter narrates, mirrors included", () => {
    const all = (["sand", "shallows", "ocean"] as const).flatMap((terrain) => narrated(terrain));
    // 4 species, 3 floors and 2 modes make 96 bouts; the unnarrated ones are the pairs with no verdict to act.
    expect(all.length).toBe(72);
    expect(all.filter((bout) => bout.red !== bout.blue).length).toBe(54);
    expect(all.every((bout) => bout.specs.length === 6)).toBe(true);
  });
});

describe("a lion and an orca on land, as the lab narrates it", () => {
  it("keeps the lion's muzzle and mane clear of the orca all through the hold", () => {
    const [red, blue] = ["Lion", "Orca"] as const;
    const fight = labFight(red, blue, "land", "forced_fight");
    const bout = buildBout({ beats: fight.beats, outcome: fight.result.outcome, mode: "forced_fight", environment: "land", red, blue });
    const beat = bout.segments.findIndex((s) => s.action === "grapple");
    expect(beat).toBe(4);
    const s = scene(SIZES[1]!, red, blue, bout.terrain);
    const tl = buildTimeline(s, bout.segments, 4);
    const deepest = { mane: 0, head: 0 };
    for (let wall = 750; wall <= 2250; wall += 25) {
      const f = frameAt(tl, beat * BEAT_MS + wall);
      const lion = fighterPolygons(s, "red", f.fighters.red), names = owners(RIGS[red], f.fighters.red.pose.eyes);
      const orca = fighterPolygons(s, "blue", f.fighters.blue);
      for (const [part, limbs] of [["mane", ["neck"]], ["head", ["head", "jaw"]]] as const) {
        const mine = lion.filter((_, i) => limbs.includes(names[i]! as never));
        const into = Math.max(0, ...mine.flat().map((v) => -signedDistance(v, orca)), ...orca.flat().map((v) => Math.max(...mine.map((poly) => -signedDistance(v, [poly])))));
        deepest[part] = Math.max(deepest[part], into);
      }
    }
    expect(deepest, "px of overlap between the orca and the lion's mane and head").toEqual({ mane: 0, head: 0 });
  });
});

describe("mirrored pairs, as the lab narrates them, on a phone", () => {
  const names = ["Lion", "Saltwater crocodile", "African bush elephant", "Orca"] as const;
  it("shows each close the distance by at least 12 px in the approach, and still leaves 24 px for the charge", () => {
    const size = SIZES[0]!;
    const short: string[] = [];
    for (const name of names) for (const environment of ["land", "shallow_water", "deep_water"] as const) {
      const fight = labFight(name, name, environment, "forced_fight");
      const bout = buildBout({ beats: fight.beats, outcome: fight.result.outcome, mode: "forced_fight", environment, red: name, blue: name });
      const [approach, attack] = bout.segments;
      if (approach?.action !== "approach" || attack?.actor !== null) continue;
      const s = scene(size, name, name, bout.terrain);
      const tl = buildTimeline(s, [approach, attack], 4);
      for (const side of ["red", "blue"] as const) {
        const closed = frameAt(tl, BEAT_MS - 1).fighters[side].dx - frameAt(tl, 0).fighters[side].dx;
        let back = Infinity;
        for (let t = 0; t <= PHASE_MS; t++) back = Math.min(back, frameAt(tl, BEAT_MS + t).fighters[side].dx);
        const charge = frameAt(tl, BEAT_MS + PHASE_MS).fighters[side].dx - back;
        if (closed < 12 || (attack.action === "charge" && charge < 24)) short.push(`${name}, ${environment}, ${side}: approach ${closed.toFixed(1)}px, ${attack.action} ${charge.toFixed(1)}px`);
      }
    }
    expect(short).toEqual([]);
  });
});

describe("a crocodile or an orca turning over, as the lab narrates it", () => {
  /** The vertical extent of what the figure paints, in pixels. */
  const heightOf = (s: Scene, side: Side, f: Fighter) => {
    const ys = fighterPolygons(s, side, f).flat().map((v) => v[1]);
    return Math.max(...ys) - Math.min(...ys);
  };
  it("never shrinks to less than 35% of its height through a death roll or a fall", () => {
    const [croc, orca, lion] = ["Saltwater crocodile", "Orca", "Lion"] as const;
    const pairs = [[croc, lion], [lion, croc], [croc, croc], [orca, orca], [lion, orca], [orca, lion]] as const;
    const thin: string[] = [];
    let turned = 0;
    for (const size of SIZES) for (const bout of narrated("sand", pairs)) {
      const s = scene(size, bout.red, bout.blue, "sand");
      const tl = buildTimeline(s, bout.specs, 4);
      const normal = { red: heightOf(s, "red", frameAt(tl, 0).fighters.red), blue: heightOf(s, "blue", frameAt(tl, 0).fighters.blue) };
      bout.specs.forEach((spec, beat) => {
        const falls = spec.action === "finish" || spec.action === "knockdown";
        for (const side of ["red", "blue"] as const) {
          const species = side === "red" ? bout.red : bout.blue;
          if (species === lion) continue;
          const rolls = spec.action === "grapple" && species === croc && (spec.actor === null || spec.actor === side);
          const falling = falls && spec.actor !== null && spec.actor !== side;
          if (!rolls && !falling) continue;
          turned++;
          let least = Infinity;
          for (let wall = 0; wall < BEAT_MS; wall += 5) least = Math.min(least, heightOf(s, side, frameAt(tl, beat * BEAT_MS + wall).fighters[side]));
          if (least < normal[side] * 0.35) thin.push(`${size.width} wide, ${bout.red} v ${bout.blue} ${bout.mode} #${beat} ${spec.action} ${side}: ${(least / normal[side] * 100).toFixed(0)}% of its height`);
        }
      });
    }
    expect(turned, "turnovers looked at").toBeGreaterThan(0);
    expect(thin).toEqual([]);
  });

  it("keeps every clip of every animal at 35% of its standing height or more, flips included", () => {
    const low: string[] = [];
    for (const species of Object.keys(RIGS) as Species[]) {
      const rig = RIGS[species];
      const span = (pose: ReturnType<typeof neutralPose>) => {
        const ys = posedPolygons(rig, pose).flat().map((v) => v[1]);
        return Math.max(...ys) - Math.min(...ys);
      };
      const standing = span(neutralPose());
      for (const action of ACTIONS) for (const role of ["actor", "target"] as const) {
        const clip = getClip(species, action, role);
        let least = Infinity;
        for (let t = 0; t <= clip.duration; t += 5) least = Math.min(least, span(samplePose(clip, t)));
        if (least < standing * 0.35) low.push(`${species} ${action} (${role}): ${(least / standing * 100).toFixed(0)}% of its height`);
      }
    }
    expect(low).toEqual([]);
  });
});
