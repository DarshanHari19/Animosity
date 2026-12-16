// Fixed checks on the rig tables and the distance maths: no pair or pose to sweep, so they run once, in the default tier
// (contact.test.tsx, which the dense tier runs for every pair, holds the checks that read rendered poses).
import { describe, expect, it } from "vitest";
import { getClip } from "./clips";
import { signedSeparation } from "./dom";
import { RIGS, SPECIES } from "./rigs";
import { signedDistance } from "./scene";

const ATTACKS = ["charge", "bite", "grapple", "finish"] as const;

describe("distance to a silhouette", () => {
  it("is zero on an outline, however the point falls on it and whatever else is around", () => {
    const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const far: [number, number][] = [[100, 0], [110, 0], [110, 10], [100, 10]];
    for (const measure of [signedDistance, signedSeparation]) {
      for (const point of [[0, 0], [5, 0], [0, 5], [10, 5], [5, 10], [10, 10]] as [number, number][]) {
        expect(Math.abs(measure(point, [square, far])), `${measure.name} ${point}`).toBe(0);
      }
      expect(measure([13, 5], [square, far])).toBe(3);
      expect(measure([8, 5], [square, far])).toBe(-2);
    }
  });
});

describe("rigs", () => {
  it("name their anchors, put each on a joint they have, and give every attack a contact pair", () => {
    for (const species of SPECIES) {
      const rig = RIGS[species];
      const joints = new Set(rig.joints.map((j) => j.id));
      for (const [name, anchor] of Object.entries(rig.anchors)) expect(joints.has(anchor.joint), `${species} ${name}`).toBe(true);
      for (const action of ATTACKS) {
        const pair = rig.contacts[action];
        expect(pair.strike.length, `${species} ${action}`).toBeGreaterThan(0);
        for (const name of [...pair.strike, ...pair.onto]) expect(rig.anchors[name], `${species} ${action} ${name}`).toBeDefined();
        for (const joint of Object.keys(pair.aim)) expect(joints.has(joint), `${species} ${action} aims ${joint}`).toBe(true);
        // Every strike anchor listed is required to make contact: a held one by its own limb, and a single
        // blow can only be aimed with one.
        if (action !== "grapple") expect(pair.strike, `${species} ${action}`).toHaveLength(1);
        else for (const name of pair.strike) {
          const chain = rig.chains[name]!;
          expect(chain, `${species} ${name} has no limb to hold with`).toBeDefined();
          const above: string[] = [];
          for (let id: string | null = rig.anchors[name]!.joint; id; id = rig.joints.find((j) => j.id === id)!.parent) above.push(id);
          for (const joint of chain.joints) expect(above, `${species} ${name} ${joint}`).toContain(joint);
        }
      }
    }
    expect(RIGS["African bush elephant"].contacts.charge.strike).toEqual(["tusk"]);
    expect(RIGS["African bush elephant"].contacts.grapple.strike).toEqual(["trunk"]);
    expect(RIGS.Lion.contacts.bite.strike).toEqual(["jaw"]);
    expect(RIGS.Lion.contacts.grapple.strike).toEqual(["paw_r", "paw_l"]);
  });

  it("give the target of a grapple its own clip, not the attacker's", () => {
    for (const species of SPECIES) {
      const held = getClip(species, "grapple", "target");
      expect(held).not.toBe(getClip(species, "grapple"));
      expect(Math.min(...held.keys.map((k) => k.root?.sy ?? 1)), species).toBeGreaterThan(0);
    }
  });
});
