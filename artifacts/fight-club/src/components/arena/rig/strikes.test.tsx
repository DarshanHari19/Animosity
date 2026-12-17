// Authored blows: which anchor of the struck each body type's strike is aimed at, and who is painted in front.
// Placement is closed form: the pitch that brings the striking anchor to the target's height, then the travel
// that puts it on the target's surface. Nothing is searched.
import { describe, expect, it } from "vitest";
import { mass } from "./contact-bouts";
import { getClip } from "./clips";
import { RIGS, SPECIES } from "./rigs";
import { anchorPoint, fighterPolygons, layoutScene, signedDistance } from "./scene";
import { blowFor, BLOW_MOVES, placeStrike } from "./strikes";
import { samplePose } from "./pose";
import type { Body } from "./types";

const BODIES: Body[] = ["quad", "long", "heavy", "swimmer", "upright", "bear", "lowhead"];
const SIZES = [{ width: 358, height: 340 }, { width: 920, height: 440 }];

describe("authored blows", () => {
  it("name, for every body type against every other and every move, an anchor that every rig of that body has", () => {
    for (const attacker of BODIES) for (const victim of BODIES) for (const move of BLOW_MOVES) {
      // Also as it falls for a victim much smaller and much larger than the striker.
      for (const ratio of [1, 0.3, 3]) {
        const blow = blowFor(attacker, victim, move, ratio);
        expect(["striker", "struck"], `${attacker}>${victim} ${move}`).toContain(blow.front);
        for (const species of SPECIES.filter((s) => RIGS[s].body === victim)) {
          expect(RIGS[species].anchors[blow.at], `${attacker}>${victim} ${move} (x${ratio}) aims at ${blow.at} of ${species}`).toBeDefined();
        }
      }
    }
  });
});

describe("placing a blow", () => {
  it("puts the striking anchor on the struck's surface, at its target's height, for every pair and move", () => {
    const faults: string[] = [];
    for (const size of SIZES) for (const a of SPECIES) for (const b of SPECIES) {
      const scene = layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) });
      for (const move of BLOW_MOVES) {
        const clip = getClip(a, move);
        const attacker = { pose: samplePose(clip, clip.contact.t), dx: 0, aim: 0 };
        const victim = { pose: samplePose(getClip(b, "hit"), 0), dx: 0, aim: 0 };
        const pair = RIGS[a].contacts[move];
        const blow = blowFor(RIGS[a].body, RIGS[b].body, move, (scene.blue.extent[1] * scene.blue.scale) / (scene.red.extent[1] * scene.red.scale));
        const seat = placeStrike(scene, "red", attacker, victim, pair, blow);
        const placed = { ...attacker, dx: seat.dx, aim: seat.aim, aimWith: pair.aim };
        const gap = signedDistance(anchorPoint(scene, "red", placed, pair.strike[0]!), fighterPolygons(scene, "blue", victim));
        if (gap > 6 || gap < -12) faults.push(`${a} v ${b} ${move} ${size.width}: ${gap.toFixed(1)}px from the surface`);
      }
    }
    expect(faults).toEqual([]);
  });
});
