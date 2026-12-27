import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import traits from "../../../../api-server/server/traits.json";
import { cubeRootScale, fitFigureScales, type Selection } from "@/lib/arena";
import { VsStage } from "./vs-stage";
import { forgetStills } from "./still-load";
import { figureSize } from "./animal-figure";
import { stillSize } from "./still-fit";
import { rigFigureExtent } from "./rig/rig-figure";
import * as kit from "./rig/rigs/registry";
import type { Species } from "./rig/types";

const actual = vi.hoisted(() => ({ loadRigs: null as null | ((names: readonly string[]) => Promise<void>) }));
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  actual.loadRigs = real.loadRigs;
  return { ...real, loadRigs: vi.fn(real.loadRigs) };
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
