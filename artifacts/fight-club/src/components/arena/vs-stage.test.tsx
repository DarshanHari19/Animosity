import { render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import traits from "../../../../api-server/server/traits.json";
import { cubeRootScale, fitFigureScales, type Selection } from "@/lib/arena";
import { VsStage } from "./vs-stage";
import { forgetStills } from "./still-load";
import { stillSize } from "./still-fit";
import { rigFigureExtent } from "./rig/rig-figure";
import * as drawing from "./rig/still-kit";
import * as kit from "./rig/rigs/registry";
import type { Species } from "./rig/types";

const actual = vi.hoisted(() => ({ loadRigs: null as null | ((names: readonly string[]) => Promise<void>) }));
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  actual.loadRigs = real.loadRigs;
  return { ...real, loadRigs: vi.fn(real.loadRigs) };
});

// The drawing, counted: how often a figure is drawn again.
vi.mock("./rig/still-kit", async (original) => {
  const real = await original<typeof import("./rig/still-kit")>();
  return { ...real, RigFigure: vi.fn(real.RigFigure) };
});

const roster = traits as unknown as Animal[];
const find = (name: string) => roster.find((x) => x.name === name)!;
const sel = (a: string, b: string): Selection => ({ a, b, environment: "land", mode: "forced_fight" });
const mount = (a: string, b: string) =>
  render(<VsStage sel={sel(a, b)} red={find(a)} blue={find(b)} call={null} onCall={() => {}} onRing={() => {}} onChange={() => {}} />);
const fig = (side: "red" | "blue") => screen.getByTestId(`vs-figure-${side}`);

/** The width fraction each fighter should get: the larger painted size is the larger animal, by the cube root of mass. */
async function expectedFit(a: string, b: string) {
  await actual.loadRigs!([a, b]);
  const size = (name: string) => { const [w, h] = rigFigureExtent(name as Species); return Math.sqrt(w * h); };
  const scales = cubeRootScale(find(a).mass_kg, find(b).mass_kg);
  return { scales, fit: fitFigureScales(scales, [size(a), size(b)], 1000), sizes: [size(a), size(b)] as const };
}

beforeEach(() => {
  forgetStills();
  vi.mocked(kit.loadRigs).mockImplementation(actual.loadRigs!);
});

describe("VsStage's figures", () => {
  it("are not drawn again when the player picks a call: nothing about them has changed", async () => {
    const view = mount("Hippopotamus", "Lion");
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    vi.mocked(drawing.RigFigure).mockClear();
    const again = (call: "a" | "even" | "b" | null) => view.rerender(
      <VsStage sel={sel("Hippopotamus", "Lion")} red={find("Hippopotamus")} blue={find("Lion")} call={call} onCall={() => {}} onRing={() => {}} onChange={() => {}} />);
    again("a");
    again("even");
    again("b");
    expect(drawing.RigFigure).not.toHaveBeenCalled();
  });

  // jsdom does no layout, so the rule is read from the stylesheet; the real check is the browser run over every pair at every width (in the PR).
  it("keeps the box a figure stands in as a plain, bottom-aligned box: the clip that held a scaled old drawing inside its column is gone", () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../index.css"), "utf8");
    const start = css.indexOf("\n.vs-figbox {");
    const rule = css.slice(start, css.indexOf("}", start));
    expect(rule).toContain("align-items: flex-end");
    expect(rule).toContain("height: clamp(");
    expect(rule).not.toMatch(/overflow|margin-inline|padding-inline|calc\(100% \+/);
    // The box is as wide as its column. Without it each box shrinks to its figure inside the centring flex parent, and the figures' percentage
    // widths resolve against different bases: the mass ratio between the two is lost (measured in Chrome: hippopotamus and lion at 1280 drew 300 and 87 px, not 430 and 193).
    expect(rule).toMatch(/(^|[\s{;])width: 100%/);
  });

  it("gives a mirror match of the Komodo dragon each its whole column, as it always had with both rigs drawn", async () => {
    mount("Komodo dragon", "Komodo dragon");
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(fig("red").style.width).toBe("100%");
    expect(fig("blue").style.width).toBe("100%");
  });
});

describe("VsStage stills when a rig cannot be had", () => {
  const widths = () => [fig("red").style.width, fig("blue").style.width];
  const states = () => [...document.querySelectorAll("[data-still]")].map((el) => el.getAttribute("data-still"));

  it("keeps the boxes, and so the mass ratio, exactly as they are with the rigs drawn: the placeholders fill the same boxes", async () => {
    const pairs = [["African bush elephant", "Komodo dragon"], ["Lion", "Komodo dragon"], ["Komodo dragon", "Komodo dragon"]] as const;
    for (const [a, b] of pairs) {
      vi.mocked(kit.loadRigs).mockImplementation(actual.loadRigs!);
      forgetStills();
      const drawn = mount(a, b);
      await waitFor(() => expect(states()).toEqual(["rig", "rig"]), { timeout: 8000 });
      const before = widths();
      drawn.unmount();
      forgetStills();
      vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
      const failed = mount(a, b);
      await waitFor(() => expect(states()).toEqual(["fallback", "fallback"]), { timeout: 8000 });
      expect([a, b, widths()]).toEqual([a, b, before]);
      failed.unmount();
    }
  });

  it("keeps the placeholder's name and box, and the page's buttons", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    mount("Hippopotamus", "Lion");
    await waitFor(() => expect(states()).toEqual(["fallback", "fallback"]), { timeout: 8000 });
    for (const [side, name] of [["red", "Hippopotamus"], ["blue", "Lion"]] as const) {
      expect(fig(side).querySelector("svg")).toHaveAccessibleName(name);
      expect(fig(side).querySelector("svg")).toHaveAttribute("viewBox", "0 0 240 140");
      expect(fig(side).querySelectorAll("polygon")).toHaveLength(0);
    }
    expect(screen.getByTestId("button-ring")).toBeEnabled();
  });
});

describe("VsStage stills for an animal that has no rig yet", () => {
  // A roster batch adds animals before their rigs: a fictional okapi stands in for one here.
  const okapi: Animal = { ...find("Lion"), name: "Fictional okapi", mass_kg: 60 };
  const mountPair = (red: Animal, blue: Animal) =>
    render(<VsStage sel={sel(red.name, blue.name)} red={red} blue={blue} call={null} onCall={() => {}} onRing={() => {}} onChange={() => {}} />);

  it("shows the named placeholder at once, in a box sized as a typical rig and in the cube-root mass ratio, beside a rig that arrives", async () => {
    mountPair(okapi, find("Lion"));
    expect(fig("red").querySelector("[data-still]")).toHaveAttribute("data-still", "fallback");
    expect(fig("red").querySelector("svg")).toHaveAccessibleName("Fictional okapi");
    await waitFor(() => expect(document.querySelector('[data-still="rig"]')).not.toBeNull(), { timeout: 8000 });
    const size = (name: string) => stillSize({ name });
    const scales = cubeRootScale(okapi.mass_kg, find("Lion").mass_kg);
    const [rf, bf] = fitFigureScales(scales, [size("Fictional okapi"), size("Lion")], 1000);
    expect(fig("red")).toHaveStyle({ width: `${Math.round(100 * rf)}%` });
    expect(fig("blue")).toHaveStyle({ width: `${Math.round(100 * bf)}%` });
    expect((rf * size("Fictional okapi")) / (bf * size("Lion"))).toBeCloseTo(scales[0] / scales[1], 8);
    expect(vi.mocked(kit.loadRigs).mock.calls.flatMap(([names]) => [...names])).toEqual(["Lion"]);
    expect(screen.getByTestId("button-ring")).toBeEnabled();
  });

  it("holds when neither fighter has a rig", () => {
    const tapir: Animal = { ...find("Lion"), name: "Fictional tapir", mass_kg: 40 };
    mountPair(okapi, tapir);
    expect([...document.querySelectorAll("[data-still]")].map((el) => el.getAttribute("data-still"))).toEqual(["fallback", "fallback"]);
    expect(kit.loadRigs).not.toHaveBeenCalled();
    expect(screen.getByTestId("button-ring")).toBeEnabled();
  });
});

describe("VsStage stills", () => {
  it("draws each fighter as a rig, mirrored for the blue corner, once it has loaded", async () => {
    mount("Hippopotamus", "Lion");
    expect(fig("red").querySelector("[data-still]")).toHaveAttribute("data-still", "loading");
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(fig("red").querySelector("svg > g")!.getAttribute("transform")).toBeNull();
    expect(fig("blue").querySelector("svg > g")!.getAttribute("transform")).toBe("translate(240 0) scale(-1 1)");
    expect(fig("red").querySelector("svg")).toHaveAccessibleName("Hippopotamus");
    expect(fig("blue").querySelector("svg")).toHaveAccessibleName("Lion");
  });

  it("asks for the two animals on show and no others", async () => {
    mount("Orca", "Komodo dragon");
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(vi.mocked(kit.loadRigs).mock.calls.flatMap(([names]) => [...names]).sort()).toEqual(["Komodo dragon", "Orca"]);
  });

  it("sizes the two by the painted size of their rigs, so the visible ratio is the cube root of the mass ratio", async () => {
    for (const [a, b] of [["Hippopotamus", "Lion"], ["African bush elephant", "Komodo dragon"], ["Orca", "Great white shark"]] as const) {
      const { fit, scales, sizes } = await expectedFit(a, b);
      const view = mount(a, b);
      const [rf, bf] = fit;
      expect(fig("red")).toHaveStyle({ width: `${Math.round(100 * rf)}%`, maxWidth: `${Math.round(430 * rf)}px` });
      expect(fig("blue")).toHaveStyle({ width: `${Math.round(100 * bf)}%`, maxWidth: `${Math.round(430 * bf)}px` });
      expect(fig("red").dataset.scale).toBe(scales[0].toFixed(3));
      expect(fig("blue").dataset.scale).toBe(scales[1].toFixed(3));
      expect((rf * sizes[0]) / (bf * sizes[1])).toBeCloseTo(scales[0] / scales[1], 8);
      view.unmount();
    }
  });

  it("never reveals the verdict: both fighters are drawn standing, eyes open", async () => {
    mount("Polar bear", "Rhinoceros");
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(document.querySelectorAll('[data-eyes="dazed"]:not([display])')).toHaveLength(0);
    expect(document.querySelectorAll('[data-mark]:not([display="none"])')).toHaveLength(0);
  });
});
