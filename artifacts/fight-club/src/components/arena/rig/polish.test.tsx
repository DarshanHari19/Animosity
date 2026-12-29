// Fixes from the owner's viewing and the rollout list (rig-polish): each one is a pose or geometry assertion that failed before its fix.
// Judged by eye, not here: the hippopotamus' grip depth and the bear's grab (WIRING.md "Judge by eye"); see the PR for their before/after sheets.
import { describe, expect, it } from "vitest";
import { soles } from "./acceptance";
import { mass } from "./contact-bouts";
import { BEAT_MS } from "./clock";
import { getClip } from "./clips";
import { HOLD_AT } from "./look-audit";
import { HALF_INK, limbPolygons, paintedShare, sampled } from "./look";
import { samplePose } from "./pose";
import { RIGS } from "./rigs";
import { fighterPolygons, layoutScene, signedDistance } from "./scene";
import { buildTimeline, frameAt, soloSegments } from "./timeline";
import type { Species } from "./types";

const ELEPHANT = "African bush elephant" as Species, CROC = "Saltwater crocodile" as Species;
const SIZES = { phone: { width: 358, height: 340 }, desktop: { width: 920, height: 440 } } as const;
const scene = (a: Species, b: Species, size: keyof typeof SIZES, terrain: "sand" | "shallows" | "ocean" = "sand") =>
  layoutScene(SIZES[size], { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);

describe("the elephant's dodge keeps its feet near the floor", () => {
  /** How far the lowest of the dodger's ink is above the floor line, as a share of its standing height, at its highest. */
  function hop(dodger: Species, size: keyof typeof SIZES): number {
    const s = scene(dodger, "Lion", size);
    const tl = buildTimeline(s, soloSegments("dodge", "red"), 4);
    const ys = (w: number) => fighterPolygons(s, "red", frameAt(tl, w).fighters.red).flat().map((p) => p[1]);
    const stand = ys(0), tall = Math.max(...stand) - Math.min(...stand);
    let up = 0;
    for (let w = 0; w < BEAT_MS; w += 11) up = Math.max(up, s.groundY - Math.max(...ys(w)));
    return up / tall;
  }
  for (const size of ["phone", "desktop"] as const) {
    it(`${size}: a six-tonne animal sidesteps, it does not hop (it lifted 13% of its height, 29 px on the desktop)`, () => {
      expect(hop(ELEPHANT, size)).toBeLessThanOrEqual(0.06);
    });
  }
});

describe("the elephant's trunk shows when it grapples the crocodile in the shallows", () => {
  /** The share of the trunk's tip that is painted above the water line and not under the crocodile (outline included), at one moment of the hold. */
  function shown(size: keyof typeof SIZES, at: number): number {
    const s = scene(ELEPHANT, CROC, size, "shallows");
    const water = s.waterY;
    if (water === null) throw new Error("the shallows have a water line");
    const f = frameAt(buildTimeline(s, [{ action: "grapple", actor: "red" }], 4), at);
    const tip = sampled(limbPolygons(s, "red", f.fighters.red, ["trunk3"]), 2);
    const croc = fighterPolygons(s, "blue", f.fighters.blue);
    // The renderer paints blue over red unless a hold puts red in front (rig-stage.tsx), so null means the crocodile is over the trunk.
    const seen = tip.filter((p) => p[1] < water - 1 && !(f.front !== "red" && signedDistance(p, croc) <= HALF_INK));
    return seen.length / tip.length;
  }
  for (const size of ["phone", "desktop"] as const) for (const at of HOLD_AT) {
    it(`${size}, at ${at} ms: at least 80% of the trunk's tip is in view (it was 66% on the phone and 47% on the desktop)`, () => {
      expect(shown(size, at)).toBeGreaterThanOrEqual(0.8);
    });
  }
});

describe("the crocodile's near foreleg is declared off the ground only while it is up", () => {
  const clip = getClip(CROC, "grapple"), s = scene(CROC, "Lion", "desktop");
  const raisedBy = (c: typeof clip) => (foot: string, t: number) => -(soles(s, "red", { pose: samplePose(c, t), dx: 0, aim: 0 }).find(([f]) => f === foot)?.[1] ?? 0);
  const raised = raisedBy(clip);
  // How far the animation itself raises a foot, with every foot declared free: a foot with no window is pinned to the floor by the clip's own sampling, so the
  // declared clip alone can't show a window that closes too soon.
  const reach = raisedBy({ ...clip, lifts: [{ why: "rear", feet: ["nf", "nh", "ff", "fh"], from: 0 }] });
  const declared = (foot: string, t: number) => (clip.lifts ?? []).some((l) => l.feet.includes(foot as never) && t >= l.from && t <= (l.to ?? clip.duration));

  it("is back on the floor within 120 ms of the window closing", () => {
    const late: string[] = [];
    for (const foot of ["nf", "nh", "ff", "fh"]) {
      const to = Math.max(...(clip.lifts ?? []).filter((l) => l.feet.includes(foot as never)).map((l) => l.to ?? clip.duration));
      let last = 0;
      for (let t = 0; t <= clip.duration; t += 10) if (raised(foot, t) >= 1) last = t;
      if (to > last + 120) late.push(`${foot}: declared up to ${to}, last raised at ${last}`);
    }
    expect(late).toEqual([]);
  });

  it("stays declared off the ground through the whole reach of the near foreleg (a window cut short would plant it mid-reach)", () => {
    const planted: number[] = [];
    for (let t = 0; t <= clip.duration; t += 10) if (reach("nf", t) >= 1 && !declared("nf", t)) planted.push(t);
    expect(planted).toEqual([]);
  });
});

describe("two hippopotamuses lock up with their mouths side by side, not fused", () => {
  /** How far the deepest corner of one head reaches into the other's, as a share of the animal's painted height, at the settled hold. */
  function fused(size: keyof typeof SIZES, at: number): number {
    const hippo = "Hippopotamus" as Species, s = scene(hippo, hippo, size);
    const f = frameAt(buildTimeline(s, [{ action: "grapple", actor: null }], 4), at);
    const face = RIGS[hippo].regions.face!;
    const red = limbPolygons(s, "red", f.fighters.red, face), blue = limbPolygons(s, "blue", f.fighters.blue, face);
    const depth = Math.max(...red.flat().map((p) => -signedDistance(p, blue)), ...blue.flat().map((p) => -signedDistance(p, red)));
    const ys = fighterPolygons(s, "red", f.fighters.red).flat().map((p) => p[1]);
    return depth / (Math.max(...ys) - Math.min(...ys));
  }
  for (const size of ["phone", "desktop"] as const) for (const at of HOLD_AT) {
    it(`${size}, at ${at} ms: the heads overlap by at most 2.5% of the animal's height (it was 4.6% on the desktop)`, () => {
      expect(fused(size, at)).toBeLessThanOrEqual(0.025);
    });
  }
});

describe("an elephant's tusk does not show from behind a bear's head when it grapples the bear", () => {
  /** The share of the elephant's tusks that the bear, painted over it, hides: the tusk is seen coming out from behind the bear. */
  function hidden(bear: Species, size: keyof typeof SIZES, at: number): number {
    const s = scene(ELEPHANT, bear, size);
    const f = frameAt(buildTimeline(s, [{ action: "grapple", actor: "red" }], 4), at);
    if (f.front === "red") return 0; // null is the renderer's usual order: blue is painted over red (rig-stage.tsx)
    return paintedShare(limbPolygons(s, "red", f.fighters.red, ["tusk"]), fighterPolygons(s, "blue", f.fighters.blue), 2, 0);
  }
  for (const bear of ["Polar bear", "Grizzly bear"] as Species[]) for (const size of ["phone", "desktop"] as const) for (const at of HOLD_AT) {
    it(`${bear}, ${size}, at ${at} ms: at most 2% of the tusk is under the bear (it was 31% and 23% for the polar bear)`, () => {
      expect(hidden(bear, size, at)).toBeLessThanOrEqual(0.02);
    });
  }
});
