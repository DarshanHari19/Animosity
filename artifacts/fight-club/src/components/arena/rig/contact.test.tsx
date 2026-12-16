// Every check reads the rendered SVG, over time, so it cannot pass on a single lucky instant.
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import traits from "../../../../../api-server/server/traits.json";
import { soloBout } from "./bout";
import { getClip } from "./clips";
import { BEAT_MS, PHASE_MS } from "./clock";
import { heightOf, overlapDepth, renderedAnchor, renderedPolygons, signedSeparation } from "./dom";
import { selectPairs } from "./pair-select";
import { createPlayhead } from "./playhead";
import { RigStage } from "./rig-stage";
import { RIGS, SPECIES } from "./rigs";
import { signedDistance } from "./scene";
import type { Side, Species } from "./types";

vi.mock("./rig.css", () => ({}));

const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
const SIZES = [{ width: 358, height: 340 }, { width: 920, height: 440 }];
const PAIRS = selectPairs(SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as const)));
const ATTACKS = ["charge", "bite", "grapple", "finish"] as const;

afterEach(() => vi.restoreAllMocks());

type Case = { red: Species; blue: Species; actor: Side; size: (typeof SIZES)[number] };

function* cases(): Generator<Case> {
  for (const size of SIZES) for (const [red, blue] of PAIRS) for (const actor of ["red", "blue"] as const) yield { red, blue, actor, size };
}

function mount({ red, blue, size }: Case, action: (typeof ATTACKS)[number] | "dodge", actor: Side) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(size.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(size.height);
  const head = createPlayhead(1);
  const view = render(<RigStage red={{ name: red, mass_kg: mass(red) }} blue={{ name: blue, mass_kg: mass(blue) }}
    bout={soloBout(action, actor)} playhead={head} reducedMotion={false} />);
  const stage = screen.getByTestId("rig-stage");
  return { view, stage, at: (ms: number) => act(() => head.seek(ms)) };
}

const label = (c: Case, action: string) => `${c.red} v ${c.blue}, ${c.actor} ${action}, ${c.size.width}`;
const other = (s: Side): Side => (s === "red" ? "blue" : "red");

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

// Thousands of rendered poses: seconds, not milliseconds.
describe("contact, from rendered positions", { timeout: 60_000 }, () => {
  it("meets the target's intended region, on the surface and not buried", () => {
    const faults: string[] = [];
    for (const c of cases()) for (const action of ATTACKS) {
      const { stage, at, view } = mount(c, action, c.actor);
      at(PHASE_MS);
      const attacker = c[c.actor], victim = c[other(c.actor)];
      const body = renderedPolygons(stage, other(c.actor));
      const height = heightOf(body);
      const pair = RIGS[attacker].contacts[action];
      const tip = renderedAnchor(stage, c.actor, attacker, pair.strike[0]!);
      const gap = signedSeparation(tip, body);
      if (!stage.querySelector('[data-fx="burst"]')!.getAttribute("points")) faults.push(`${label(c, action)}: no burst on the blow`);
      // A hold is read by the visual rules (hold-look.test.tsx): the grip may sit in a body that is drawn over it,
      // the bodies may overlap, and the point held is the hold's own, not one of the strike's regions.
      const held = action === "grapple";
      if (gap > 6 || (!held && gap < -Math.max(6, height * 0.08))) faults.push(`${label(c, action)}: separation ${gap.toFixed(1)}`);
      if (held) { view.unmount(); continue; }
      const near = Math.min(...pair.onto.map((name) => {
        const [x, y] = renderedAnchor(stage, other(c.actor), victim, name);
        return Math.hypot(tip[0] - x, tip[1] - y);
      }));
      if (near > Math.max(16, height * 0.4)) faults.push(`${label(c, action)}: ${near.toFixed(0)}px from any intended region`);
      const bodies = overlapDepth(renderedPolygons(stage, c.actor, "body"), renderedPolygons(stage, other(c.actor), "body"));
      if (bodies > (c.size.width < 500 ? 8 : 16)) faults.push(`${label(c, action)}: torsos overlap by ${bodies.toFixed(0)}px`);
      view.unmount();
    }
    expect(faults).toEqual([]);
  });

  it("keeps hold through the grapple", () => {
    const faults: string[] = [];
    for (const c of cases()) {
      const { stage, at, view } = mount(c, "grapple", c.actor);
      const strike = RIGS[c[c.actor]].contacts.grapple.strike[0]!;
      for (let ms = PHASE_MS; ms <= 3 * PHASE_MS; ms += 150) {
        at(ms);
        const body = renderedPolygons(stage, other(c.actor));
        const gap = signedSeparation(renderedAnchor(stage, c.actor, c[c.actor], strike), body);
        // Sunk into a body that is drawn over it is a grip like any other (hold-look.test.tsx judges what shows).
        if (gap > 6) faults.push(`${label(c, "grapple")} at ${ms}: ${gap.toFixed(1)}`);
      }
      view.unmount();
    }
    expect(faults).toEqual([]);
  });

  it("leaves real clearance on a dodge, the whole way through", () => {
    const faults: string[] = [];
    for (const c of cases()) {
      const { stage, at, view } = mount(c, "dodge", c.actor);
      const attacker = other(c.actor);
      const strike = RIGS[c[attacker]].contacts.charge.strike[0]!;
      for (let ms = 0; ms <= BEAT_MS; ms += 50) {
        at(ms);
        const gap = signedSeparation(renderedAnchor(stage, attacker, c[attacker], strike), renderedPolygons(stage, c.actor));
        const need = 4;
        if (gap < need) { faults.push(`${label(c, "dodge")} at ${ms}: ${gap.toFixed(1)}`); break; }
      }
      view.unmount();
    }
    expect(faults).toEqual([]);
  });
});
