// Water is judged from the rendered SVG: where the bodies sit against the drawn surface.
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import traits from "../../../../../api-server/server/traits.json";
import { soloBout } from "./bout";
import { getClip } from "./clips";
import { PHASE_MS } from "./clock";
import { heightOf, renderedAnchor, renderedPolygons, signedSeparation } from "./dom";
import { createPlayhead } from "./playhead";
import { RigStage } from "./rig-stage";
import { RIGS, SPECIES } from "./rigs";
import { layoutScene, SOLE_INK } from "./scene";
import type { Move, Side, Species, Terrain } from "./types";

vi.mock("./rig.css", () => ({}));

const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
const SIZES = [{ width: 358, height: 340 }, { width: 920, height: 440 }];

afterEach(() => vi.restoreAllMocks());

function mount(red: Species, blue: Species, terrain: Terrain, action: Move = "bite", actor: Side = "red", size = SIZES[0]!) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(size.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(size.height);
  const head = createPlayhead(1);
  const view = render(<RigStage red={{ name: red, mass_kg: mass(red) }} blue={{ name: blue, mass_kg: mass(blue) }}
    bout={soloBout(action, actor, terrain)} playhead={head} reducedMotion={false} />);
  const stage = screen.getByTestId("rig-stage");
  const surface = () => Number(stage.querySelector('[data-testid="rig-water"]')!.getAttribute("data-surface"));
  return { view, stage, surface, size, at: (ms: number) => act(() => head.seek(ms)) };
}

/** Share of a fighter's painted height that is under the surface. */
function sunk(stage: Element, side: Side, surface: number): number {
  const ys = renderedPolygons(stage, side).flat().map((p) => p[1]);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  return Math.max(0, bottom - surface) / (bottom - top);
}

describe("water", () => {
  it("is drawn only in water, over the fighters and under the effects", () => {
    const dry = mount("Lion", "Lion", "sand");
    expect(dry.stage.querySelector('[data-testid="rig-water"]')).toBeNull();
    dry.view.unmount();
    for (const terrain of ["shallows", "ocean"] as const) {
      const wet = mount("Lion", "Saltwater crocodile", terrain);
      const water = wet.stage.querySelector('[data-testid="rig-water"]')!;
      const scene = [...wet.stage.querySelector('[data-testid="rig-scene"]')!.children];
      expect(scene.indexOf(water)).toBeGreaterThan(scene.findIndex((el) => el.matches("[data-side]")));
      expect(scene.indexOf(water)).toBeLessThan(scene.findIndex((el) => el.querySelector("[data-fx]")));
      wet.view.unmount();
    }
  });

  it("floods the floor in deep water: no sand shows", () => {
    const sand = '[fill="#A57844"]';
    for (const terrain of ["sand", "shallows"] as const) {
      const { stage, view } = mount("Orca", "Lion", terrain);
      expect(stage.querySelector(sand), terrain).not.toBeNull();
      view.unmount();
    }
    expect(mount("Orca", "Lion", "ocean").stage.querySelector(sand)).toBeNull();
  });

  it("submerges the crocodile in the shallows and in deep water, with its head and back showing", () => {
    for (const size of SIZES) for (const terrain of ["shallows", "ocean"] as const) {
      const { stage, surface, view } = mount("Saltwater crocodile", "Lion", terrain, "bite", "red", size);
      const label = `${terrain} ${size.width}`;
      expect(sunk(stage, "red", surface()), label).toBeGreaterThan(0.4);
      expect(sunk(stage, "red", surface()), label).toBeLessThan(0.85);
      expect(renderedAnchor(stage, "red", "Saltwater crocodile", "head")[1], label).toBeLessThan(surface() + 6);
      view.unmount();
    }
  });

  it("finds the same depth whichever corner each fighter is in", () => {
    const of = (name: Species) => ({ species: name, mass: mass(name) });
    for (const size of SIZES) for (const a of SPECIES) for (const b of SPECIES) {
      const one = layoutScene(size, of(a), of(b), "shallows"), swapped = layoutScene(size, of(b), of(a), "shallows");
      expect(swapped.waterY, `${a} ${b} ${size.width}`).toBeCloseTo(one.waterY!, 6);
    }
  });

  it("floats the orca with its dorsal fin out, and lets a lion wade, then paddle", () => {
    const deep = mount("Orca", "Lion", "ocean");
    expect(sunk(deep.stage, "red", deep.surface())).toBeGreaterThan(0.35);
    expect(Math.min(...renderedPolygons(deep.stage, "red", "dorsal").flat().map((p) => p[1]))).toBeLessThan(deep.surface() - 4);
    expect(sunk(deep.stage, "blue", deep.surface())).toBeGreaterThan(0.25);
    expect(renderedAnchor(deep.stage, "blue", "Lion", "head")[1]).toBeLessThan(deep.surface());
    deep.view.unmount();

    const shallow = mount("Lion", "Saltwater crocodile", "shallows");
    const feet = Math.max(...renderedPolygons(shallow.stage, "red").flat().map((p) => p[1]));
    const ground = shallow.size.height * 0.83;
    expect(feet).toBeCloseTo(ground - SOLE_INK, 0);
    expect(sunk(shallow.stage, "red", shallow.surface())).toBeGreaterThan(0.1);
    expect(sunk(shallow.stage, "red", shallow.surface())).toBeLessThan(0.6);
  });

  it("splashes at the surface and never kicks up dust", () => {
    for (const terrain of ["shallows", "ocean"] as const) for (const action of ["charge", "approach", "finish"] as const) {
      const { stage, surface, at, view } = mount("Lion", "Saltwater crocodile", terrain, action);
      let seen = 0;
      for (let ms = 0; ms <= 3000; ms += 50) {
        at(ms);
        for (const puff of stage.querySelectorAll('[data-fx="dust"]')) {
          const points = puff.getAttribute("points")!;
          if (!points) continue;
          seen++;
          expect(puff.getAttribute("fill"), `${terrain} ${action}`).not.toBe("#EBCB92");
          expect(Math.min(...points.split(" ").map((p) => Number(p.split(",")[1]))), `${terrain} ${action} ${ms}`)
            .toBeLessThanOrEqual(surface() + 4);
        }
      }
      expect(seen, `${terrain} ${action}`).toBeGreaterThan(0);
      view.unmount();
    }
  });

  it("swims instead of walking when afloat", () => {
    for (const species of ["Saltwater crocodile", "Lion"] as const) {
      const land = getClip(species, "approach"), water = getClip(species, "approach", "actor", true);
      expect(water.keys.map((k) => k.j)).not.toEqual(land.keys.map((k) => k.j));
      expect(water.duration).toBe(land.duration);
    }
    expect(Object.keys(RIGS.Orca.anchors)).toContain("swim");
    expect(RIGS.Orca.joints.map((j) => j.id).filter((id) => /^(nf|nh|fh)/.test(id))).toEqual([]);
  });

  it("lands blows and keeps grips in the water as it does on land", () => {
    const faults: string[] = [];
    const matchups = [["Orca", "Saltwater crocodile", "ocean"], ["Saltwater crocodile", "Lion", "shallows"]] as const;
    for (const size of SIZES) for (const [red, blue, terrain] of matchups) {
      for (const actor of ["red", "blue"] as const) for (const action of ["charge", "bite", "grapple", "finish"] as const) {
        const { stage, at, view } = mount(red, blue, terrain, action, actor, size);
        const species = { red, blue }, other = actor === "red" ? "blue" : "red";
        for (const ms of action === "grapple" ? [PHASE_MS, 1200, 1800, 2250] : [PHASE_MS]) {
          at(ms);
          const body = renderedPolygons(stage, other);
          const gap = signedSeparation(renderedAnchor(stage, actor, species[actor], RIGS[species[actor]].contacts[action].strike[0]!), body);
          // A grip sunk into a body drawn over it is fine in a hold (hold-look.test.tsx judges what shows); a blow is not.
          if (gap > 6 || (action !== "grapple" && gap < -Math.max(8, heightOf(body) * 0.1))) faults.push(`${red} v ${blue} ${terrain} ${actor} ${action} ${size.width} ${ms}: ${gap.toFixed(1)}`);
        }
        view.unmount();
      }
    }
    expect(faults).toEqual([]);
  }, 60_000);

  it("leaves a knocked-out swimmer belly-up at the surface, on stage", () => {
    for (const size of SIZES) {
      const { stage, surface, at, view } = mount("Orca", "Saltwater crocodile", "ocean", "finish", "red", size);
      at(3000);
      const points = renderedPolygons(stage, "blue").flat();
      expect(Math.min(...points.map((p) => p[1]))).toBeLessThan(surface());
      expect(Math.max(...points.map((p) => p[1]))).toBeGreaterThan(surface());
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(-6);
        expect(x).toBeLessThanOrEqual(size.width + 6);
        expect(y).toBeLessThanOrEqual(size.height);
      }
      expect(renderedAnchor(stage, "blue", "Saltwater crocodile", "back")[1]).toBeGreaterThan(renderedAnchor(stage, "blue", "Saltwater crocodile", "leg")[1]);
      view.unmount();
    }
  });
});
