// Two animals of one paw-gripping body type in a lock-up are two animals: forepaws together at arm's length, heads apart, the
// stage showing between them. Tiger, grizzly and polar bear share the lion's cell, so this holds for every pair of them.
import { describe, expect, it } from "vitest";
import { mass, SIDES } from "./contact-bouts";
import { HOLD_AT, SIZES, TERRAINS } from "./look-audit";
import { limbPolygons } from "./look";
import { RIGS, SPECIES } from "./rigs";
import { layoutScene, signedDistance } from "./scene";
import { buildTimeline, frameAt } from "./timeline";
import type { Body, Species } from "./types";

/** The bodies that lock up with their paws or hands; the others lock with jaws or trunks, which are heads. */
const PAWED: readonly Body[] = ["quad"];
/** The least gap between the two faces (face and jaw), and between the two heads with their necks (a mane), as a share of the stage's width. */
export const FACES_APART = 0.06, MANES_APART = 0.005;

/** The least distance between two sets of outlines, from the points of each to the other, in px. */
const gap = (a: [number, number][][], b: [number, number][][]) =>
  Math.min(...a.flat().map((p) => signedDistance(p, b)), ...b.flat().map((p) => signedDistance(p, a)));

/** What reads as the head: the face and jaw, and the neck, where a mane is. */
const head = (species: Species) => RIGS[species].regions.face!;
const withNeck = (species: Species) => [...RIGS[species].regions.face!, ...(RIGS[species].regions.neck ?? [])];

describe("a lock-up of two of one paw-gripping body type", { timeout: 300_000 }, () => {
  it("keeps the two faces and the two manes apart, with the stage showing between them", () => {
    const faults: string[] = [];
    for (const size of ["phone", "desktop"] as const) for (const terrain of TERRAINS) {
      for (const a of SPECIES) for (const b of SPECIES) {
        if (RIGS[a].body !== RIGS[b].body || !PAWED.includes(RIGS[a].body)) continue;
        const scene = layoutScene(SIZES[size], { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
        const tl = buildTimeline(scene, [{ action: "grapple", actor: null }], 4);
        for (const at of HOLD_AT) {
          const f = frameAt(tl, at);
          const of = (limbs: (species: Species) => readonly string[]) =>
            SIDES.map((side) => limbPolygons(scene, side, f.fighters[side], limbs(scene[side].species))) as [[number, number][][], [number, number][][]];
          const [faceR, faceB] = of(head), [maneR, maneB] = of(withNeck);
          const [faces, manes] = [gap(faceR, faceB) / scene.width, gap(maneR, maneB) / scene.width];
          if (faces < FACES_APART) faults.push(`${a} v ${b} ${terrain} ${size} at ${at} ms: the faces are ${(faces * 100).toFixed(1)}% of the stage apart`);
          if (manes < MANES_APART) faults.push(`${a} v ${b} ${terrain} ${size} at ${at} ms: the heads and necks are ${(manes * 100).toFixed(1)}% of the stage apart`);
        }
      }
    }
    expect([faults.length, ...faults.slice(0, 12)]).toEqual([0]);
  });
});
