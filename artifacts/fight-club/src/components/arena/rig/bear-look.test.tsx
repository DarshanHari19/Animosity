// How a bear reads at a glance, on top of the rules every beat meets (acceptance.ts, look-audit.ts): in a swipe and in a clinch
// it is a bear with its face showing, not one hiding behind its own paws. Measured on every pairing with the other eight animals
// and itself, on every floor, at both sizes.
import { describe, expect, it } from "vitest";
import { mass, SIDES, SIZES as STAGES, TERRAINS } from "./contact-bouts";
import { HOLD_AT } from "./look-audit";
import { PHASE_MS } from "./clock";
import { eyePolygons, FACE_VISIBLE, limbPolygons, paintedShare } from "./look";
import { SETTLED } from "./acceptance";
import { RIGS, SPECIES } from "./rigs";
import { anchorPoint, fighterMatrices, layoutScene, signedDistance, toStage, type Fighter, type Scene } from "./scene";
import { apply } from "./pose";
import { buildTimeline, frameAt } from "./timeline";
import type { SegmentSpec, Side, Species } from "./types";

const BEARS: readonly Species[] = SPECIES.filter((s) => RIGS[s].family === "bear");
/** What can be painted over a bear's face from its own body: the near forelimb, drawn over the head. */
const PAWS = ["nf1", "nf2", "nf3"];
/** A blow is seen from just before the paw lands to just after the hit-stop. */
const SWIPE = [PHASE_MS - 150, PHASE_MS + 250] as const;
/** How far below level the muzzle may point at contact, and how far above: head up and back, muzzle forward. */
const MUZZLE = { down: 15, up: 55 } as const;

type Look = { face: number; eye: number };
/** How much of `side`'s own face and eye its own near forelimb paints over, 0 to 1. */
function ownCover(scene: Scene, side: Side, f: Fighter): Look {
  const rig = RIGS[scene[side].species];
  const paws = limbPolygons(scene, side, f, PAWS);
  return {
    face: paintedShare(limbPolygons(scene, side, f, rig.regions.face!), paws, 2, 0),
    eye: paintedShare(eyePolygons(scene, side, f), paws, 1, 0),
  };
}

/** Degrees the muzzle points below level, facing forward (negative: up). The head's hinge to the muzzle. */
function muzzleDown(scene: Scene, side: Side, f: Fighter): number {
  const rig = RIGS[scene[side].species], p = scene[side];
  const m = fighterMatrices(scene, side, f);
  const hinge = rig.joints.find((j) => j.id === "head")!.pivot;
  const [hx, hy] = toStage(p, apply(m.head!, hinge), f.dx, f.dy);
  const [fx, fy] = anchorPoint(scene, side, f, "face", m);
  return (Math.atan2(fy - hy, (fx - hx) * p.dir) * 180) / Math.PI;
}

/** The bear is red, and the other is blue; `by` is who acts. */
function* bouts(spec: (action: Side) => SegmentSpec[], by: Side = "red") {
  for (const size of ["phone", "desktop"] as const) for (const terrain of TERRAINS) for (const bear of BEARS) for (const other of SPECIES) {
    const scene = layoutScene(STAGES[size === "phone" ? 0 : 1]!, { species: bear, mass: mass(bear) }, { species: other, mass: mass(other) }, terrain);
    yield { where: `${bear} v ${other} ${terrain} ${size}`, scene, tl: buildTimeline(scene, spec(by), 4) };
  }
}

/** The least gap between two faces, and between two heads with their necks, in a lock-up, as a share of the stage's width: the lion's limits (lockup-heads.test.tsx). */
const FACES_APART = 0.06, NECKS_APART = 0.005;

const first = (list: string[]) => [list.length, ...list.slice(0, 12)];

describe("a bear", { timeout: 300_000 }, () => {
  it("swipes with its face in view: its own paw covers under 20% of its face and none of its eye, from just before contact to after the hit-stop", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of bouts((bear) => [{ action: "charge", actor: bear }])) {
      for (let wall = SWIPE[0]; wall <= SWIPE[1]; wall += 25) {
        const seen = ownCover(scene, "red", frameAt(tl, wall).fighters.red);
        if (seen.face > 1 - FACE_VISIBLE || seen.eye > 0) faults.push(`${where} @${wall}: its own paw covers ${Math.round(seen.face * 100)}% of its face, ${Math.round(seen.eye * 100)}% of its eye`);
      }
    }
    expect(first(faults)).toEqual([0]);
  });

  it("swipes with its muzzle forward and level or raised at contact, not tucked toward the floor", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of bouts((bear) => [{ action: "charge", actor: bear }])) {
      for (const wall of [PHASE_MS, PHASE_MS + 40, PHASE_MS + 100]) {
        const down = muzzleDown(scene, "red", frameAt(tl, wall).fighters.red);
        if (down > MUZZLE.down || down < -MUZZLE.up) faults.push(`${where} @${wall}: the muzzle points ${down.toFixed(0)} degrees below level`);
      }
    }
    expect(first(faults)).toEqual([0]);
  });

  it("clinches with its face in view: its own paws cover under 20% of its face and none of its eye while the hold is settled", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of bouts((bear) => [{ action: "grapple", actor: bear }])) {
      for (let wall = SETTLED[0]; wall <= SETTLED[1]; wall += 50) {
        const seen = ownCover(scene, "red", frameAt(tl, wall).fighters.red);
        if (seen.face > 1 - FACE_VISIBLE || seen.eye > 0) faults.push(`${where} @${wall}: its own paw covers ${Math.round(seen.face * 100)}% of its face, ${Math.round(seen.eye * 100)}% of its eye`);
      }
    }
    expect(first(faults)).toEqual([0]);
  });

  it("keeps its face in view when it is the one held, while the hold is settled", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of bouts((who) => [{ action: "grapple", actor: who }], "blue")) {
      for (let wall = SETTLED[0]; wall <= SETTLED[1]; wall += 50) {
        const seen = ownCover(scene, "red", frameAt(tl, wall).fighters.red);
        if (seen.face > 1 - FACE_VISIBLE || seen.eye > 0) faults.push(`${where} held @${wall}: its own paw covers ${Math.round(seen.face * 100)}% of its face, ${Math.round(seen.eye * 100)}% of its eye`);
      }
    }
    expect(first(faults)).toEqual([0]);
  });

  it("clinches with its face in view in a lock-up too", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of bouts(() => [{ action: "grapple", actor: null }])) {
      for (let wall = SETTLED[0]; wall <= SETTLED[1]; wall += 100) for (const side of SIDES) {
        if (!BEARS.includes(scene[side].species)) continue;
        const seen = ownCover(scene, side, frameAt(tl, wall).fighters[side]);
        if (seen.face > 1 - FACE_VISIBLE || seen.eye > 0) faults.push(`${where} ${side} @${wall}: its own paw covers ${Math.round(seen.face * 100)}% of its face, ${Math.round(seen.eye * 100)}% of its eye`);
      }
    }
    expect(first(faults)).toEqual([0]);
  });

  // lockup-heads.test.tsx says this of the paw-gripping quad body type; a bear is its own body type, so it is said of it here.
  it("keeps the faces of two bears in a lock-up apart, with the stage showing between them, as two lions' are", () => {
    const faults: string[] = [];
    const gap = (a: [number, number][][], b: [number, number][][]) => Math.min(...a.flat().map((p) => signedDistance(p, b)), ...b.flat().map((p) => signedDistance(p, a)));
    for (const { where, scene, tl } of bouts(() => [{ action: "grapple", actor: null }])) {
      if (!BEARS.includes(scene.blue.species)) continue;
      for (const at of HOLD_AT) {
        const f = frameAt(tl, at);
        const of = (limbs: (species: Species) => readonly string[]) =>
          SIDES.map((side) => limbPolygons(scene, side, f.fighters[side], limbs(scene[side].species))) as [[number, number][][], [number, number][][]];
        const [faceR, faceB] = of((sp) => RIGS[sp].regions.face!), [maneR, maneB] = of((sp) => [...RIGS[sp].regions.face!, ...(RIGS[sp].regions.neck ?? [])]);
        const [faces, manes] = [gap(faceR, faceB) / scene.width, gap(maneR, maneB) / scene.width];
        if (faces < FACES_APART) faults.push(`${where} at ${at} ms: the faces are ${(faces * 100).toFixed(1)}% of the stage apart`);
        if (manes < NECKS_APART) faults.push(`${where} at ${at} ms: the heads and necks are ${(manes * 100).toFixed(1)}% of the stage apart`);
      }
    }
    expect(first(faults)).toEqual([0]);
  });
});
