// A clinch with no named actor is a lock-up: both take their own authored pose and meet at the midpoint, so
// neither leads, neither is painted over the other beyond the contact, and nobody is marked.
import { describe, expect, it } from "vitest";
import { buildBout, marksAt } from "./bout";
import { mass, PAIRS, SIDES } from "./contact-bouts";
import { SIZES, TERRAINS } from "./look-audit";
import { LOCKS } from "./holds";
import { RIGS } from "./rigs";
import { anchorPoint, layoutScene } from "./scene";
import { frameOnce } from "./frame-once";
import { buildTimeline, CONTACT_MS, frameAt } from "./timeline";

const HELD = 1500;

function* lockups() {
  for (const size of ["phone", "desktop"] as const) for (const terrain of TERRAINS) for (const [a, b] of PAIRS) {
    const scene = layoutScene(SIZES[size], { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
    yield { where: `${a} v ${b} ${terrain} ${size}`, scene, size, tl: buildTimeline(scene, [{ action: "grapple", actor: null }], 4) };
  }
}

/** How far a side's body has travelled by `wall`, toward the other. */
const travel = (tl: ReturnType<typeof buildTimeline>, side: "red" | "blue", wall: number) =>
  frameOnce(tl, wall).fighters[side].dx - frameOnce(tl, 0).fighters[side].dx;

describe("a lock-up", { timeout: 300_000 }, () => {
  it("gives neither side the lead: no burst, no marks, and a side painted in front only where the body types' authored depth says so", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of lockups()) {
      const [red, blue] = SIDES.map((side) => LOCKS[RIGS[scene[side].species].body].depth);
      const front = frameAt(tl, HELD).front;
      if (front !== (red === blue ? null : red! > blue! ? "red" : "blue")) faults.push(`${where}: ${front} is in front`);
      if (tl.segments[0]!.impact) faults.push(`${where}: a burst`);
    }
    expect(faults.slice(0, 12)).toEqual([]);
    const bout = buildBout({
      beats: [{ action: "grapple", animal: null, text: "x", facts_used: [] }], outcome: { kind: "favored", animal: "Lion" },
      mode: "forced_fight", environment: "land", red: "Lion", blue: "Saltwater crocodile",
    } as Parameters<typeof buildBout>[0]);
    expect(marksAt(bout, 0)).toEqual({ red: [], blue: [] });
  });

  it("brings both to the middle by equal travel, within 2% of the stage", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of lockups()) {
      const [r, b] = [travel(tl, "red", CONTACT_MS), travel(tl, "blue", CONTACT_MS)];
      if (Math.abs(r - b) > scene.width * 0.02) faults.push(`${where}: red ${r.toFixed(0)}px, blue ${b.toFixed(0)}px`);
    }
    expect(faults.slice(0, 12)).toEqual([]);
  });

  it("brings both in on the same timing: each has covered 90% of its travel within 100 ms of the other", () => {
    const faults: string[] = [];
    for (const { where, tl } of lockups()) {
      const reached = (side: "red" | "blue") => {
        const total = travel(tl, side, CONTACT_MS);
        for (let wall = 0; wall <= CONTACT_MS; wall += 10) if (Math.abs(travel(tl, side, wall)) >= Math.abs(total) * 0.9) return wall;
        return CONTACT_MS;
      };
      const [r, b] = [reached("red"), reached("blue")];
      if (Math.abs(r - b) > 100) faults.push(`${where}: red at ${r} ms, blue at ${b} ms`);
    }
    expect(faults.slice(0, 12)).toEqual([]);
  });

  it("meets in the middle: the gripping anchors of the two touch, within 6 px", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of lockups()) {
      const f = frameAt(tl, HELD);
      const tip = (side: "red" | "blue") => anchorPoint(scene, side, f.fighters[side], RIGS[scene[side].species].contacts.grapple.strike[0]!);
      const [r, b] = [tip("red"), tip("blue")];
      const gap = Math.hypot(r[0] - b[0], r[1] - b[1]);
      if (gap > 6) faults.push(`${where}: ${gap.toFixed(1)}px apart`);
    }
    expect(faults.slice(0, 12)).toEqual([]);
  });

  it("is the same whichever way round the pair sits", () => {
    const faults: string[] = [];
    for (const { where, scene, tl } of lockups()) {
      const [a, b] = SIDES.map((s) => scene[s].species);
      if (a !== b) continue;
      // Before the sway, which carries the two together the same way, a same-species pair is each other's mirror.
      const f = frameAt(tl, CONTACT_MS);
      const mid = scene.width / 2;
      const [r, bl] = [f.fighters.red, f.fighters.blue];
      const left = anchorPoint(scene, "red", r, RIGS[a!].contacts.grapple.strike[0]!);
      const right = anchorPoint(scene, "blue", bl, RIGS[a!].contacts.grapple.strike[0]!);
      if (Math.abs(left[0] - mid + (right[0] - mid)) > 3 || Math.abs(travel(tl, "red", CONTACT_MS) - travel(tl, "blue", CONTACT_MS)) > 1) faults.push(`${where}: anchors ${left[0].toFixed(0)} and ${right[0].toFixed(0)} not mirrored about ${mid}`);

    }
    expect(faults.slice(0, 12)).toEqual([]);
  });
});
