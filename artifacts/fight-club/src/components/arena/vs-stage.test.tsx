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
import { figureKey, figureSize } from "./animal-figure";
import { FIGURE_SPAN, stillSize } from "./still-fit";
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

/** How large each fighter is painted, relative to the other: its box's width times the painted size of what is drawn in it. */
function paintedRatio(a: string, b: string) {
  const width = (side: "red" | "blue") => Number(fig(side).style.width.replace("%", ""));
  const size = (side: "red" | "blue", name: string) => {
    const shown = fig(side).querySelector("[data-still]")!;
    if (shown.getAttribute("data-still") === "rig") return stillSize({ name, primary_weapon: "bite" });
    const scaled = shown.querySelector<HTMLElement>(":scope > span")?.style.transform.match(/scale\(([\d.]+)\)/);
    return figureSize({ name, primary_weapon: "bite" }) * (scaled ? Number(scaled[1]) : 1);
  };
  return (width("red") * size("red", a)) / (width("blue") * size("blue", b));
}

/** How far a fighter's picture reaches from the middle of its column, as a share of half the column: its box's share of the column times how far what is drawn in it reaches from the middle of the box. */
function inColumn(side: "red" | "blue", name: string) {
  const shown = fig(side).querySelector("[data-still]")!;
  const scale = shown.querySelector<HTMLElement>(":scope > span")?.style.transform.match(/scale\(([\d.]+)\)/);
  const [min, max] = FIGURE_SPAN[figureKey({ name, primary_weapon: "bite" })];
  const reach = shown.getAttribute("data-still") === "rig" ? 1 : ((scale ? Number(scale[1]) : 1) * Math.max(max - 120, 120 - min)) / 120;
  return (Number(fig(side).style.width.replace("%", "")) / 100) * reach;
}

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
  it("hold the transparent margin of a scaled old drawing at the edge of their column, which would scroll the page sideways at in-between widths, with a little slack for ink and outline", () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../index.css"), "utf8");
    const start = css.indexOf("\n.vs-figbox {");
    const rule = css.slice(start, css.indexOf("}", start));
    expect(rule).toContain("overflow-x: clip");
    // The edge it clips at is a little outside the column (padding taken back by an equal margin), so ink that reaches the column's edge is not cut.
    expect(rule).toMatch(/padding-inline: (\d+)px/);
    const slack = Number(rule.match(/padding-inline: (\d+)px/)![1]);
    expect(slack).toBeGreaterThanOrEqual(4);
    expect(rule).toContain(`margin-inline: -${slack}px`);
  });
});

describe("VsStage stills when the old drawings are wider than their columns", () => {
  const settled = async (n: number) => waitFor(() => expect(document.querySelectorAll('[data-still="fallback"]')).toHaveLength(n), { timeout: 8000 });

  it("shrinks a mirror match of the Komodo dragon, both by the same, so they do not meet over the VS", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    mount("Komodo dragon", "Komodo dragon");
    await settled(2);
    expect(fig("red").style.width).toBe(fig("blue").style.width);
    expect(inColumn("red", "Komodo dragon")).toBeLessThanOrEqual(1.006); // a whole percent of rounding
    expect(inColumn("blue", "Komodo dragon")).toBeLessThanOrEqual(1.006);
    expect(Number(fig("red").style.width.replace("%", ""))).toBeLessThan(100);
  });

  it("keeps a lion against a Komodo dragon inside the two columns, in the mass ratio", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    mount("Lion", "Komodo dragon");
    await settled(2);
    expect(inColumn("red", "Lion")).toBeLessThanOrEqual(1.006);
    expect(inColumn("blue", "Komodo dragon")).toBeLessThanOrEqual(1.006);
    const [r, b] = cubeRootScale(find("Lion").mass_kg, find("Komodo dragon").mass_kg);
    expect(paintedRatio("Lion", "Komodo dragon") / (r / b)).toBeGreaterThan(0.97);
    expect(paintedRatio("Lion", "Komodo dragon") / (r / b)).toBeLessThan(1.03);
  });

  it("shrinks both when only one of them is the old drawing: the lion, whose rig is drawn, gives up the same share", async () => {
    vi.mocked(kit.loadRigs).mockImplementation((names) => (names.includes("Komodo dragon") ? Promise.reject(new Error("offline")) : actual.loadRigs!(names)));
    mount("Lion", "Komodo dragon");
    await waitFor(() => expect([...document.querySelectorAll("[data-still]")].map((el) => el.getAttribute("data-still"))).toEqual(["rig", "fallback"]), { timeout: 8000 });
    expect(inColumn("blue", "Komodo dragon")).toBeLessThanOrEqual(1.006);
    // The lion would have taken the whole of its column; it takes what it must to keep its size against the Komodo dragon's.
    expect(Number(fig("red").style.width.replace("%", ""))).toBeLessThan(100);
    const [r, b] = cubeRootScale(find("Lion").mass_kg, find("Komodo dragon").mass_kg);
    expect(paintedRatio("Lion", "Komodo dragon") / (r / b)).toBeGreaterThan(0.97);
    expect(paintedRatio("Lion", "Komodo dragon") / (r / b)).toBeLessThan(1.03);
  });

  it("leaves the pair as it was when both rigs are drawn", async () => {
    mount("Komodo dragon", "Komodo dragon");
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(fig("red").style.width).toBe("100%");
    expect(fig("blue").style.width).toBe("100%");
  });
});

describe("VsStage stills when a rig cannot be had", () => {
  const huge = "African bush elephant", small = "Komodo dragon";
  const truth = () => { const [r, b] = cubeRootScale(find(huge).mass_kg, find(small).mass_kg); return r / b; };
  const settled = async (states: string[]) => waitFor(() => expect([...document.querySelectorAll("[data-still]")].map((el) => el.getAttribute("data-still"))).toEqual(states), { timeout: 8000 });

  it("keeps the mass ratio between the two when both are drawn the old way", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    mount(huge, small);
    await settled(["fallback", "fallback"]);
    // The widths are rounded to a whole percent, which is the most of the difference.
    expect(paintedRatio(huge, small) / truth()).toBeGreaterThan(0.95);
    expect(paintedRatio(huge, small) / truth()).toBeLessThan(1.05);
  });

  it("keeps it when only the larger one is drawn the old way (a lion, whose old drawing is a tenth smaller than its rig)", async () => {
    vi.mocked(kit.loadRigs).mockImplementation((names) => (names.includes("Lion") ? Promise.reject(new Error("offline")) : actual.loadRigs!(names)));
    mount("Lion", small);
    await settled(["fallback", "rig"]);
    const [r, b] = cubeRootScale(find("Lion").mass_kg, find(small).mass_kg);
    // The widths are rounded to a whole percent, which is the most of this: the unscaled old lion would be 11% off.
    expect(paintedRatio("Lion", small) / (r / b)).toBeGreaterThan(0.98);
    expect(paintedRatio("Lion", small) / (r / b)).toBeLessThan(1.02);
  });

  it("keeps it when only the smaller one is drawn the old way", async () => {
    vi.mocked(kit.loadRigs).mockImplementation((names) => (names.includes(small) ? Promise.reject(new Error("offline")) : actual.loadRigs!(names)));
    mount(huge, small);
    await settled(["rig", "fallback"]);
    expect(paintedRatio(huge, small) / truth()).toBeGreaterThan(0.95);
    expect(paintedRatio(huge, small) / truth()).toBeLessThan(1.05);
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

  it("falls back to the old drawings, same boxes, when the rigs cannot be loaded", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    mount("Hippopotamus", "Lion");
    await waitFor(() => expect(document.querySelectorAll('[data-still="fallback"]')).toHaveLength(2), { timeout: 8000 });
    expect(fig("red").querySelector("svg")).toHaveAccessibleName("Hippopotamus");
    expect(screen.getByTestId("button-ring")).toBeEnabled();
  });

  it("never reveals the verdict: both fighters are drawn standing, eyes open", async () => {
    mount("Polar bear", "Rhinoceros");
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(document.querySelectorAll('[data-eyes="dazed"]:not([display])')).toHaveLength(0);
    expect(document.querySelectorAll('[data-mark]:not([display="none"])')).toHaveLength(0);
  });
});
