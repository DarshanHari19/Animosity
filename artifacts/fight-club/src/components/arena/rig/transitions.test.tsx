// Exact regressions from review: faces must stay in view as a grapple starts and as it lets go, not only mid-hold.
import { describe, expect, it } from "vitest";
import { auditBout, collector, DESKTOP, narrated, PHONE } from "./acceptance";
import { mass } from "./contact-bouts";
import { layoutScene } from "./scene";
import type { Species, Terrain } from "./types";

const CASES: [Species, Species, Terrain, typeof PHONE, string, string][] = [
  // Lion mirror, desktop, land: 61% of a face and the whole eye covered at 14,500 ms, for at least 320 ms.
  ["Lion", "Lion", "sand", DESKTOP, "desktop", "14,500 ms"],
  // Gorilla against a lion, phone, land: 41% and the whole eye at 14,470 ms, for 260 ms.
  ["Gorilla", "Lion", "sand", PHONE, "phone", "14,470 ms"],
  // Crocodile against a lion, phone, deep water: 64% and the eye at 13,140 ms, for 230 ms.
  ["Saltwater crocodile", "Lion", "ocean", PHONE, "phone", "13,140 ms"],
];

describe("faces and grips through a whole grapple, forced fight", () => {
  for (const [a, b, terrain, size, label, when] of CASES) {
    it(`${a} v ${b}, ${label} ${terrain}: nothing covered at ${when} or at any other look, every 33 ms`, () => {
      const scene = layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
      const bout = narrated(terrain, [[a, b]]).find((x) => x.mode === "forced_fight")!;
      const found = collector();
      auditBout(found, scene, bout.specs, `${a} v ${b} narrated`, 11, false);
      const faults = found.list();
      expect([...faults.face, ...faults.grip]).toEqual([]);
    });
  }
});
