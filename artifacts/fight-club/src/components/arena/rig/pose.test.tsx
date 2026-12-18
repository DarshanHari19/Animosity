import { describe, expect, it } from "vitest";
import { ACTIONS, getClip } from "./clips";
import { apply, GROUND, jointMatrices, lowestPoint, neutralPose, samplePose, shapePoints } from "./pose";
import { RIGS, SPECIES } from "./rigs";
import type { Clip, Rig, Species } from "./types";

const clip: Clip = {
  name: "t", duration: 1000, contact: { t: 600, kind: "hit" }, recover: 700,
  keys: [
    { t: 0 },
    { t: 500, ease: "linear", root: { advance: 1, sx: 2 }, j: { jaw: 40 } },
    { t: 1000, ease: "linear", j: { jaw: 0, tail1: 10 }, eyes: "dazed" },
  ],
};

describe("samplePose", () => {
  it("interpolates roots and joints, treating unset channels as neutral", () => {
    const p = samplePose(clip, 250);
    expect(p.root.advance).toBeCloseTo(0.5);
    expect(p.root.sx).toBeCloseTo(1.5);
    expect(p.root.sy).toBe(1);
    expect(p.j.jaw).toBeCloseTo(20);
    expect(samplePose(clip, 750).j.tail1).toBeCloseTo(5);
  });

  it("clamps before the start and after the end", () => {
    expect(samplePose(clip, -100)).toEqual(samplePose(clip, 0));
    expect(samplePose(clip, 5000)).toEqual(samplePose(clip, 1000));
    expect(samplePose(clip, 0).root).toEqual(neutralPose().root);
  });

  it("hits each key exactly and switches eyes only on arrival", () => {
    expect(samplePose(clip, 500).j.jaw).toBe(40);
    expect(samplePose(clip, 999).eyes).toBe("open");
    expect(samplePose(clip, 1000).eyes).toBe("dazed");
  });

  it("eases each interval with the arriving key's curve", () => {
    const eased: Clip = { ...clip, keys: [{ t: 0 }, { t: 1000, ease: "in", j: { jaw: 100 } }] };
    expect(samplePose(eased, 500).j.jaw!).toBeLessThan(50);
    const out: Clip = { ...clip, keys: [{ t: 0 }, { t: 1000, ease: "out", j: { jaw: 100 } }] };
    expect(samplePose(out, 500).j.jaw!).toBeGreaterThan(50);
  });

  it("is deterministic", () => {
    for (const s of SPECIES) for (const a of ACTIONS) {
      const c = getClip(s, a);
      expect(samplePose(c, c.contact.t + 13)).toEqual(samplePose(c, c.contact.t + 13));
    }
  });
});

describe("clips", () => {
  it("give every species and action ordered keys, a neutral start and one contact event inside the clip", () => {
    for (const s of SPECIES) for (const a of ACTIONS) {
      const c = getClip(s, a);
      const label = `${s} ${a}`;
      expect(c.keys[0]!.t, label).toBe(0);
      expect(c.keys.at(-1)!.t, label).toBe(c.duration);
      expect([...c.keys].sort((x, y) => x.t - y.t), label).toEqual(c.keys);
      expect(c.contact.t, label).toBeGreaterThan(0);
      expect(c.contact.t, label).toBeLessThanOrEqual(c.duration);
      expect(samplePose(c, 0), label).toEqual(neutralPose());
    }
  });

  it("only drive joints the species rig has", () => {
    for (const s of SPECIES) {
      const ids = new Set(RIGS[s].joints.map((j) => j.id));
      for (const a of ACTIONS) for (const k of getClip(s, a).keys) for (const id of Object.keys(k.j ?? {})) {
        expect(ids.has(id), `${s} ${a} ${id}`).toBe(true);
      }
    }
  });

  it("returns to neutral joints at the end of the chaining actions", () => {
    for (const s of SPECIES) for (const a of ["approach", "charge", "bite", "dodge", "grapple", "retreat", "hit"] as const) {
      const c = getClip(s, a);
      const end = samplePose(c, c.duration);
      for (const v of Object.values(end.j)) expect(v, `${s} ${a}`).toBe(0);
      expect(end.root.rot, `${s} ${a}`).toBe(0);
      expect(end.root.lift, `${s} ${a}`).toBe(0);
    }
  });

  it("gives each species its own signature tracks on top of its family clip", () => {
    const jaw = getClip("Saltwater crocodile", "bite").keys.map((k) => k.j?.jaw ?? 0);
    expect(Math.max(...jaw)).toBeGreaterThan(40);
    expect(getClip("African bush elephant", "grapple").keys.some((k) => k.j?.trunk2)).toBe(true);
  });
});

describe("rigs and forward kinematics", () => {
  const moving: Record<string, string> = { jaw: "head", head: "neck", neck: "body" };

  it("use the shared hierarchy with legs and tail in segments", () => {
    for (const s of SPECIES) {
      const byId = new Map(RIGS[s].joints.map((j) => [j.id, j]));
      for (const [child, parent] of Object.entries(moving)) expect(byId.get(child)?.parent, `${s} ${child}`).toBe(parent);
      // A swimmer has fins where the others have legs.
      if (RIGS[s].family !== "swimmer") for (const leg of ["nf", "nh", "ff", "fh"]) expect(byId.get(`${leg}2`)?.parent).toBe(`${leg}1`);
      // A gorilla has no tail.
      if (s !== "Gorilla") expect(byId.get("tail2")?.parent).toBe("tail1");
      else expect(byId.has("tail1")).toBe(false);
    }
    const e = new Map(RIGS["African bush elephant"].joints.map((j) => [j.id, j]));
    expect(e.get("ear")?.parent).toBe("head");
    expect(e.get("trunk3")?.parent).toBe("trunk2");
  });

  it("rest every neutral pose on the ground line", () => {
    for (const s of SPECIES) expect(lowestPoint(RIGS[s], neutralPose()), s).toBeCloseTo(GROUND, 0);
  });

  it("never let any clip sink an animal through the ground", () => {
    for (const s of SPECIES) for (const a of ACTIONS) {
      const c = getClip(s, a);
      for (let t = 0; t <= c.duration; t += 40) {
        expect(lowestPoint(RIGS[s], samplePose(c, t)), `${s} ${a} ${t}`).toBeLessThanOrEqual(GROUND + 0.6);
      }
    }
  });

  it("rotate a child about its pivot and carry it with the parent", () => {
    const rig: Rig = RIGS.Lion;
    const jawPivot = rig.joints.find((j) => j.id === "jaw")!.pivot;
    const pose = neutralPose();
    pose.j = { jaw: 90 };
    const [x, y] = apply(jointMatrices(rig, pose).jaw!, [jawPivot[0] + 10, jawPivot[1]]);
    expect(x).toBeCloseTo(jawPivot[0]);
    expect(y).toBeCloseTo(jawPivot[1] + 10);
    pose.j = { neck: 30 };
    const n = jointMatrices(rig, pose);
    expect(apply(n.jaw!, jawPivot)[1]).not.toBeCloseTo(jawPivot[1]);
    expect(apply(n.jaw!, jawPivot)[0]).toBeCloseTo(apply(n.head!, jawPivot)[0]);
  });
});

describe("weight-bearing", () => {
  const lowestOf = (species: Species, j: Record<string, number>, joints: RegExp) => {
    const rig = RIGS[species];
    const pose = { ...neutralPose(), j };
    const m = jointMatrices(rig, pose);
    return Math.max(...rig.parts.filter((p) => joints.test(p.joint)).flatMap((p) => p.shapes
      .filter((s) => !s.detail).flatMap((s) => shapePoints(s, p.joint, m).map(([, y]) => y))));
  };
  const LEGS = /^[nf][fh]\d$/;

  it("swings a trunk past the sand under a lowered head without a jump", () => {
    const rig = RIGS["African bush elephant"];
    const tip = (swing: number) => {
      const pose = { ...neutralPose(), j: { neck: 30, head: 20, trunk1: swing, trunk2: swing, trunk3: swing } };
      return apply(jointMatrices(rig, pose).trunk3!, rig.anchors.trunk!.at);
    };
    let [x, y] = tip(-50);
    for (let swing = -49; swing <= 50; swing++) {
      const [nx, ny] = tip(swing);
      expect(Math.hypot(nx - x, ny - y), `at ${swing}`).toBeLessThan(6);
      [x, y] = [nx, ny];
    }
  });

  it("never hoists an animal onto its own head, jaw, trunk or tail: they bend to lie on the sand", () => {
    const cases: [Species, Record<string, number>, RegExp][] = [
      ["Saltwater crocodile", { neck: 60 }, /^(neck|head|jaw)$/],
      ["Saltwater crocodile", { tail1: -40 }, /^tail\d$/],
      ["Lion", { tail1: -90 }, /^tail\d$/],
      ["African bush elephant", { trunk1: -40 }, /^trunk\d$/],
      ["African bush elephant", { neck: 45, head: 25 }, /^(neck|head|jaw|ear|trunk\d)$/],
    ];
    for (const [species, j, part] of cases) {
      expect(lowestOf(species, j, LEGS), `${species} ${JSON.stringify(j)} legs`).toBeCloseTo(GROUND, 0);
      expect(lowestOf(species, j, part), `${species} ${JSON.stringify(j)} appendage`).toBeLessThanOrEqual(GROUND + 0.6);
    }
  });
});

describe("limp parts at rest", () => {
  it("leaves every rig's standing drawing exactly as drawn", () => {
    for (const species of SPECIES) {
      const m = jointMatrices(RIGS[species], neutralPose());
      for (const [joint, [a, b]] of Object.entries(m)) expect([joint, a, b]).toEqual([joint, 1, 0]);
    }
  });
});
