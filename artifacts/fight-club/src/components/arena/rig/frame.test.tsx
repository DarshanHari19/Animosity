// Exact regressions from review: the ink stays inside the stage on all four edges, and out from under the caption.
import { describe, expect, it } from "vitest";
import { auditBout, collector, DESKTOP, narrated } from "./acceptance";
import { mass } from "./contact-bouts";
import { layoutScene } from "./scene";
import type { Species, Terrain } from "./types";

const place = (a: Species, b: Species, terrain: Terrain) => layoutScene(DESKTOP, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
const frameFaults = (a: Species, b: Species, terrain: Terrain, specs: Parameters<typeof auditBout>[2]) => {
  const found = collector();
  auditBout(found, place(a, b, terrain), specs, `${a} v ${b}`, 11, false);
  return found.list().frame;
};

describe("frame", () => {
  it("African bush elephant v Gorilla, forced fight, land, 920x440: nothing under the caption at 15,532 ms or 6,750 ms, or at any look", () => {
    const bout = narrated("sand", [["African bush elephant", "Gorilla"]]).find((x) => x.mode === "forced_fight")!;
    expect(frameFaults("African bush elephant", "Gorilla", "sand", bout.specs)).toEqual([]);
  });
  it("African bush elephant v Gorilla, deep water, a neutral charge: stays above the bottom of the stage", () => {
    expect(frameFaults("African bush elephant", "Gorilla", "ocean", [{ action: "charge", actor: null }])).toEqual([]);
  });
});
