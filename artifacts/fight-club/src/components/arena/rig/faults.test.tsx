// Exact regressions: every fault found in review, as the pair, floor, size and bout it was seen in. Fast: each plays one bout.
// The exhaustive version of every rule here is the dense tier (pnpm test:rig-dense).
import { describe, expect, it } from "vitest";
import { auditBout, collector, DESKTOP, narrated, PHONE, SEQUENCES, type Faults } from "./acceptance";
import { mass } from "./contact-bouts";
import { meetingOf, shapes } from "./ink";
import { holdFaults } from "./look-audit";
import { limbPolygons } from "./look";
import { OUTLINE } from "./rig-art";
import { RIGS } from "./rigs";
import { fighterPolygons, layoutScene } from "./scene";
import { BEAT_MS } from "./clock";
import { buildTimeline, frameAt } from "./timeline";
import type { SegmentSpec, Species, Terrain } from "./types";

const ELEPHANT = "African bush elephant", CROC = "Saltwater crocodile";
type Which = keyof Faults;

/** The faults of one kind a bout has: a named sequence of the acceptance audit, or the bout the lab narrates in a mode. */
function faultsOf(red: Species, blue: Species, terrain: Terrain, size: typeof PHONE, bout: string, kinds: Which[], snaps = false): string[] {
  const scene = layoutScene(size, { species: red, mass: mass(red) }, { species: blue, mass: mass(blue) }, terrain);
  const specs: readonly SegmentSpec[] = bout in SEQUENCES ? SEQUENCES[bout]!
    : narrated(terrain, [[red, blue]]).find((b) => b.mode === bout)!.specs;
  const found = collector();
  auditBout(found, scene, specs, `${red} v ${blue} ${bout}`, 11, snaps);
  const all = found.list();
  return kinds.flatMap((k) => all[k]);
}

describe("faces stay in view after a blow: elephants and swimmers backing off", () => {
  const cases: [Species, Species, Terrain, typeof PHONE, string][] = [
    [ELEPHANT, ELEPHANT, "sand", PHONE, "d"],
    [ELEPHANT, ELEPHANT, "sand", PHONE, "c"],
    [ELEPHANT, ELEPHANT, "sand", PHONE, "forced_fight"],
    [ELEPHANT, ELEPHANT, "ocean", DESKTOP, "a"],
    [ELEPHANT, ELEPHANT, "sand", DESKTOP, "b"],
    [ELEPHANT, "Orca", "sand", PHONE, "c"],
    [ELEPHANT, "Orca", "ocean", PHONE, "a"],
    [ELEPHANT, "Orca", "ocean", DESKTOP, "a"],
    [ELEPHANT, "Great white shark", "sand", DESKTOP, "d"],
    ["Great white shark", ELEPHANT, "sand", PHONE, "d"],
    ["Orca", ELEPHANT, "shallows", PHONE, "c"],
  ];
  for (const [a, b, terrain, size, bout] of cases) {
    it(`${a} v ${b}, ${size.width} wide, ${terrain}, bout ${bout}`, () => expect(faultsOf(a, b, terrain, size, bout, ["face"])).toEqual([]));
  }
});

describe("faces stay in view through a fall", () => {
  const cases: [Species, Species, Terrain, typeof PHONE, string][] = [
    [ELEPHANT, CROC, "ocean", PHONE, "b"],
    ["Orca", CROC, "ocean", PHONE, "b"],
    [CROC, "Orca", "shallows", PHONE, "forced_fight"],
    ["Great white shark", "Gorilla", "sand", PHONE, "b"],
    ["Gorilla", "Great white shark", "sand", PHONE, "forced_fight"],
  ];
  for (const [a, b, terrain, size, bout] of cases) {
    it(`${a} v ${b}, ${size.width} wide, ${terrain}, bout ${bout}`, () => expect(faultsOf(a, b, terrain, size, bout, ["face"])).toEqual([]));
  }
});

describe("a lion mirror's grip shows", () => {
  for (const bout of ["a", "b", "d"]) {
    it(`Lion v Lion, desktop, deep water, bout ${bout}: no gripping limb more than 40% hidden`, () =>
      expect(faultsOf("Lion", "Lion", "ocean", DESKTOP, bout, ["grip"])).toEqual([]));
  }
});

describe("a lion mirror's hold, as painted", () => {
  it("Lion v Lion, desktop, deep water: every grip at least 60% in view at 900, 1500 and 2100 ms", () =>
    expect(holdFaults(["desktop"], ["ocean"], [["Lion", "Lion"]])).toEqual([]));
});

describe("no anchor snaps as a gorilla's hold lets go", () => {
  it("Gorilla v Gorilla, desktop, deep water, bout c", () => expect(faultsOf("Gorilla", "Gorilla", "ocean", DESKTOP, "c", ["snap"], true)).toEqual([]));
  it("Gorilla v Gorilla, phone, deep water, bout c", () => expect(faultsOf("Gorilla", "Gorilla", "ocean", PHONE, "c", ["snap"], true)).toEqual([]));
  it("Gorilla v elephant, desktop, land, bout d", () => expect(faultsOf("Gorilla", ELEPHANT, "sand", DESKTOP, "d", ["snap"], true)).toEqual([]));
});

describe("a dodge keeps its ink inside the stage even where the pose is eased under the caption", () => {
  it("Lion v Orca, desktop, land, bout c (blue dodges)", () => expect(faultsOf("Lion", "Orca", "sand", DESKTOP, "c", ["frame"])).toEqual([]));
  it("Orca v Lion, desktop, land, bout a (red dodges)", () => expect(faultsOf("Orca", "Lion", "sand", DESKTOP, "a", ["frame"])).toEqual([]));
  it("Orca v Gorilla, desktop, land, bout a (red dodges)", () => expect(faultsOf("Orca", "Gorilla", "sand", DESKTOP, "a", ["frame"])).toEqual([]));
  it("Gorilla v Orca, desktop, land, bout c (blue dodges)", () => expect(faultsOf("Gorilla", "Orca", "sand", DESKTOP, "c", ["frame"])).toEqual([]));
});

describe("a dodged strike's ink stays clear of the dodger, at the closest approach", () => {
  /** The times, in ms into the bout, that any of the lunger's ink touches the dodger's: polygons nearer than the outline is wide, read every millisecond. */
  function touching(red: Species, blue: Species, terrain: Terrain, size: typeof PHONE, bout: string, beat: number): number[] {
    const scene = layoutScene(size, { species: red, mass: mass(red) }, { species: blue, mass: mass(blue) }, terrain);
    const specs = bout in SEQUENCES ? SEQUENCES[bout]! : narrated(terrain, [[red, blue]]).find((b) => b.mode === bout)!.specs;
    const tl = buildTimeline(scene, specs, 4);
    const dodger = specs[beat]!.actor!, lunger = dodger === "red" ? "blue" : "red";
    const at: number[] = [];
    for (let wall = 0; wall < BEAT_MS; wall++) {
      const f = frameAt(tl, beat * BEAT_MS + wall);
      const mine = shapes(fighterPolygons(scene, lunger, f.fighters[lunger])), body = shapes(fighterPolygons(scene, dodger, f.fighters[dodger]));
      if (meetingOf(mine, body, [], OUTLINE)) at.push(beat * BEAT_MS + wall);
    }
    return at;
  }
  it("Elephant v gorilla, desktop, deep water, narrated forced fight: the ink never overlaps (it did by 2.4 px at 6,928.8 ms)", () => {
    const at = touching(ELEPHANT, "Gorilla", "ocean", DESKTOP, "forced_fight", 2);
    expect([at.length, at[0], at.at(-1)]).toEqual([0, undefined, undefined]);
  });
  it("Gorilla v elephant, the same bout the other way round", () => {
    const at = touching("Gorilla", ELEPHANT, "ocean", DESKTOP, "forced_fight", 2);
    expect([at.length, at[0], at.at(-1)]).toEqual([0, undefined, undefined]);
  });
});
