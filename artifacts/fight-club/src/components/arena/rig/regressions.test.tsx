// Named reproductions from review. Each reads what the stage would paint, travel and lift included.
import { describe, expect, it } from "vitest";
import traits from "../../../../../api-server/server/traits.json";
import { narrated } from "./acceptance";
import { buildBout } from "./bout";
import { labFight } from "./lab-bout";
import { ACTIONS, getClip } from "./clips";
import { apply, neutralPose, posedPolygons, samplePose } from "./pose";
import { OUTLINE } from "./rig-art";
import { RIGS } from "./rigs";
import { fighterMatrices, fighterPolygons, layoutScene, signedDistance, toStage, type Fighter, type Scene } from "./scene";
import { BEAT_MS, PHASE_MS } from "./clock";
import { lookAt } from "./look-audit";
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
      expect(frameAt(tl, BEAT_MS + PHASE_MS).fighters.blue.dx - back, `${size.width} wide, travel`).toBeGreaterThanOrEqual(20);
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
  // Was: never paints the crocodile into the tusk. Bodies may overlap in a hold now; what has to stay readable is
  // each face and eye, the grip and the frame (look.ts), at the two instants the tusk was caught on.
  it("keeps both faces and the grip in view, and both animals on the stage", () => {
    const size = SIZES[1]!;
    const s = scene(size, "African bush elephant", "Saltwater crocodile", "shallows");
    const tl = buildTimeline(s, [{ action: "grapple", actor: "red" }], 4);
    const found: string[] = [];
    for (const t of [750, 1076]) {
      const w = lookAt(s, "red", t, tl);
      if (w.face > 0 || w.eye > 0 || w.grip > 0 || w.gap > 0 || w.frame > 0) found.push(`${t}ms: ${JSON.stringify(w)}`);
    }
    expect(found).toEqual([]);
  });
});

describe("elephant against elephant, as the lab narrates it", () => {
  it("gives both at least 20 px of charge after neutral approaches, on every floor", () => {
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
          if (travel < 20) short.push(`${environment}, ${before} approach(es), ${side}: ${travel.toFixed(2)}px`);
        }
      }
    }
    expect(short).toEqual([]);
  });
});

describe("the narrated bouts the audit plays", () => {
  it("covers every bout the lab adapter narrates, mirrors included", () => {
    const all = (["sand", "shallows", "ocean"] as const).flatMap((terrain) => narrated(terrain));
    // 12 species, 3 floors and 2 modes make 864 bouts; the unnarrated ones are the pairs with no verdict to act (186: the 122 there were
    // with 9 species, and 64 more with a rhinoceros, a hippopotamus or a Komodo dragon in them). Of the 64: on sand and on shallows, in
    // "realistic" mode, an orca or a shark cannot meet any of the three (3 x 2 x 2 = 12) nor can a gorilla meet a rhinoceros (2), on each
    // floor (2 x 14 = 28); in deep water, "realistic", the rhinoceros meets nobody (23: with each of the 12, either way round, once
    // for itself) and a lion or a gorilla meets neither the hippopotamus nor the Komodo dragon (2 x 2 x 2 = 8), 31; and in deep water,
    // "forced_fight", a rhinoceros against a lion, a gorilla or itself (5). 28 + 31 + 5 = 64.
    // So 864 - 186 = 678 narrated. Of those 56 are mirrors (the 40 there were, and each of the three against its own kind on every floor
    // in both modes but the rhinoceros in deep water: 3 x 3 x 2 - 2 = 16), so 678 - 56 = 622 are not.
    // (Was 9 species and 364 narrated bouts, 324 unmirrored; the three added three rows and three columns of pairs. Before that 7 species and
    // 204 narrated, 176 unmirrored; the two bears added two rows and two columns. Before that 6 species, 138 narrated and 116 unmirrored.)
    expect(all.length).toBe(678);
    expect(all.filter((bout) => bout.red !== bout.blue).length).toBe(622);
    expect(all.every((bout) => bout.specs.length === 6)).toBe(true);
  });
});

describe("a lion and an orca on land, as the lab narrates it", () => {
  // Was: the lion's muzzle and mane clear of the orca all through the hold. Bodies may overlap in a hold now; the
  // faces, the eyes and the grip are what are read (look.ts).
  it("keeps both faces, both eyes and the grip in view all through the hold", () => {
    const [red, blue] = ["Lion", "Orca"] as const;
    const fight = labFight(red, blue, "land", "forced_fight");
    const bout = buildBout({ beats: fight.beats, outcome: fight.result.outcome, mode: "forced_fight", environment: "land", red, blue });
    const beat = bout.segments.findIndex((s) => s.action === "grapple");
    expect(beat).toBe(4);
    const s = scene(SIZES[1]!, red, blue, bout.terrain);
    const tl = buildTimeline(s, bout.segments, 4);
    const named = bout.segments[beat]!.actor;
    const worst = { face: -1, eye: -1, grip: -1, gap: -Infinity, frame: 0 };
    for (let wall = 750; wall <= 2250; wall += 25) for (const holder of named ? [named] : (["red", "blue"] as const)) {
      const w = lookAt(s, holder, beat * BEAT_MS + wall, tl);
      for (const k of Object.keys(worst) as (keyof typeof worst)[]) worst[k] = Math.max(worst[k], w[k]);
    }
    expect(Object.values(worst).every((v) => v <= 0), JSON.stringify(worst)).toBe(true);
  });
});

describe("mirrored pairs, as the lab narrates them, on a phone", () => {
  const names = ["Lion", "Saltwater crocodile", "African bush elephant", "Orca"] as const;
  it("shows each close the distance by at least 9 px in the approach, and still leaves 20 px for the charge", () => {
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
        if (closed < 9 || (attack.action === "charge" && charge < 20)) short.push(`${name}, ${environment}, ${side}: approach ${closed.toFixed(1)}px, ${attack.action} ${charge.toFixed(1)}px`);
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
