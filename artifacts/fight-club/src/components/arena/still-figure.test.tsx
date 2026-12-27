import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StillFigure } from "./still-figure";
import { forgetStills } from "./still-load";
import * as kit from "./rig/rigs/registry";
import * as drawing from "./rig/still-kit";
import { rigFigureBottom } from "./rig/rig-figure";

// The real kit, watched: which animals the figures ask it for, and made to fail on demand.
const actual = vi.hoisted(() => ({ loadRigs: null as null | ((names: readonly string[]) => Promise<void>) }));
const actualDrawing = vi.hoisted(() => ({ RigFigure: null as unknown as typeof import("./rig/still-kit").RigFigure }));
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  actual.loadRigs = real.loadRigs;
  return { ...real, loadRigs: vi.fn(real.loadRigs) };
});
// ...and the drawing, to count how often a figure is drawn again.
vi.mock("./rig/still-kit", async (original) => {
  const real = await original<typeof import("./rig/still-kit")>();
  actualDrawing.RigFigure = real.RigFigure;
  return { ...real, RigFigure: vi.fn(real.RigFigure) };
});

const lion = { name: "Lion", primary_weapon: "bite" as const };
const tiger = { name: "Tiger", primary_weapon: "claws" as const };
const hyena = { name: "Spotted hyena", primary_weapon: "bite" as const };

const state = (c: HTMLElement) => c.querySelector("[data-still]")?.getAttribute("data-still");
const asked = () => vi.mocked(kit.loadRigs).mock.calls.flatMap(([names]) => [...names]);
// A still's view is shifted so the lowest point of the rig stands on the bottom edge of its box: two figures of different sizes on one plank
// then stand level (the frame keeps a few units under the feet for the outline, which is drawn 2.25 px wide at any size, and how many
// depends on the animal). The placeholder has no feet; it only holds the same 240 x 140.
const feetOn = (svg: Element) => Number(svg.getAttribute("viewBox")!.split(" ")[1]) + 140;
/** The width and height a view box lays out, whatever its origin. */
const boxSize = (html: string) => html.match(/viewBox="\S+ \S+ (\S+) ([^"]+)"/)!.slice(1).join("x");

beforeEach(() => {
  forgetStills();
  vi.mocked(kit.loadRigs).mockImplementation(actual.loadRigs!);
  vi.mocked(drawing.RigFigure).mockImplementation(actualDrawing.RigFigure!);
});

describe("StillFigure", () => {
  it("holds the place with a named, same-size placeholder, then draws the rig", async () => {
    const { container } = render(<StillFigure animal={lion} />);
    expect(state(container)).toBe("loading");
    const placeholder = screen.getByRole("img", { name: "Lion" });
    expect(boxSize(placeholder.outerHTML)).toBe("240x140");
    const style = placeholder.getAttribute("style");
    await waitFor(() => expect(state(container)).toBe("rig"), { timeout: 8000 });
    const rig = screen.getByRole("img", { name: "Lion" });
    // Same frame, same box rules: nothing around it moves when the drawing arrives.
    expect(boxSize(rig.outerHTML)).toBe("240x140");
    expect(feetOn(rig)).toBeCloseTo(rigFigureBottom("Lion"), 6);
    expect(rig.getAttribute("style")).toBe(style);
    expect(rig.querySelectorAll("polygon").length).toBeGreaterThan(10);
    expect(placeholder.querySelectorAll("polygon")).toHaveLength(0);
  });

  it("is not drawn again when its page redraws with the same animal", async () => {
    const { container, rerender } = render(<StillFigure animal={lion} />);
    await waitFor(() => expect(state(container)).toBe("rig"), { timeout: 8000 });
    vi.mocked(drawing.RigFigure).mockClear();
    rerender(<StillFigure animal={lion} />);
    rerender(<StillFigure animal={lion} />);
    expect(drawing.RigFigure).not.toHaveBeenCalled();
    rerender(<StillFigure animal={lion} facing="left" />);
    expect(drawing.RigFigure).toHaveBeenCalledTimes(1);
  });

  it("starts the animal's download with the drawing's, not after it", async () => {
    render(<StillFigure animal={lion} />);
    // Asked for in the same breath as the first render's effects, before the kit has had a chance to arrive.
    expect(kit.loadRigs).toHaveBeenCalledWith(["Lion"]);
  });

  it("stands every animal's feet on the bottom edge of its box, whatever its frame keeps under them", async () => {
    const species = ["Lion", "African bush elephant", "Orca", "Komodo dragon", "Gorilla"] as const;
    const { container } = render(<>{species.map((name) => <StillFigure key={name} animal={{ name, primary_weapon: "bite" }} />)}</>);
    await waitFor(() => expect(container.querySelectorAll('[data-still="rig"]')).toHaveLength(species.length), { timeout: 8000 });
    for (const name of species) expect(feetOn(screen.getByRole("img", { name })), name).toBeCloseTo(rigFigureBottom(name), 6);
    // Today every rig stands on the ground line (136), so the view is the same for all; the test follows each rig's own measure for the day one doesn't.
    expect(feetOn(screen.getByRole("img", { name: "Lion" }))).toBeCloseTo(136, 6);
  });

  it("asks for the animal it shows and no other", async () => {
    const { container } = render(<StillFigure animal={tiger} />);
    await waitFor(() => expect(state(container)).toBe("rig"), { timeout: 8000 });
    expect(asked()).toEqual(["Tiger"]);
  });

  it("shares one load between figures of the same animal", async () => {
    const { container } = render(<><StillFigure animal={lion} /><StillFigure animal={lion} facing="left" /></>);
    await waitFor(() => expect(container.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(asked()).toEqual(["Lion"]);
  });

  it("draws at once what was already loaded", async () => {
    const first = render(<StillFigure animal={lion} />);
    await waitFor(() => expect(state(first.container)).toBe("rig"), { timeout: 8000 });
    first.unmount();
    vi.mocked(kit.loadRigs).mockClear();
    const { container } = render(<StillFigure animal={lion} />);
    expect(state(container)).toBe("rig");
    expect(kit.loadRigs).not.toHaveBeenCalled();
  });

  it("mirrors for the blue corner", async () => {
    const { container } = render(<StillFigure animal={lion} facing="left" />);
    await waitFor(() => expect(state(container)).toBe("rig"), { timeout: 8000 });
    expect(container.querySelector("svg > g")?.getAttribute("transform")).toBe("translate(240 0) scale(-1 1)");
  });

  it("follows the animal when it changes, through the placeholder", async () => {
    const { container, rerender } = render(<StillFigure animal={lion} />);
    await waitFor(() => expect(state(container)).toBe("rig"), { timeout: 8000 });
    rerender(<StillFigure animal={tiger} />);
    expect(state(container)).toBe("loading");
    expect(screen.getByRole("img", { name: "Tiger" })).toBeInTheDocument();
    await waitFor(() => expect(state(container)).toBe("rig"), { timeout: 8000 });
    expect(screen.getByRole("img", { name: "Tiger" })).toBeInTheDocument();
  });

  it("falls back to the old drawing when the animals cannot be loaded, keeping its name and size", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValueOnce(new Error("offline"));
    const { container } = render(<StillFigure animal={lion} />);
    await waitFor(() => expect(state(container)).toBe("fallback"), { timeout: 8000 });
    const old = screen.getByRole("img", { name: "Lion" });
    expect(old.getAttribute("data-body")).toBe("cat");
    expect(old.getAttribute("viewBox")).toBe("0 0 240 140");
  });

  it("falls back, facing the right way, and tries again on the next mount", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValueOnce(new Error("offline"));
    const first = render(<StillFigure animal={lion} facing="left" />);
    await waitFor(() => expect(state(first.container)).toBe("fallback"), { timeout: 8000 });
    expect(first.container.querySelector("svg > g")?.getAttribute("transform")).toBe("translate(240 0) scale(-1 1)");
    first.unmount();
    const { container } = render(<StillFigure animal={lion} />);
    expect(state(container)).toBe("loading");
    await waitFor(() => expect(state(container)).toBe("rig"), { timeout: 8000 });
  });

  it("falls back at once for an animal that has no rig yet, and loads nothing", () => {
    const { container } = render(<StillFigure animal={hyena} />);
    expect(state(container)).toBe("fallback");
    expect(screen.getByRole("img", { name: "Spotted hyena" })).toBeInTheDocument();
    expect(kit.loadRigs).not.toHaveBeenCalled();
  });

  it("tells the page when the old drawing stands in for a rig it was asked to match, and when it does not", async () => {
    const seen: boolean[] = [];
    vi.mocked(kit.loadRigs).mockRejectedValueOnce(new Error("offline"));
    const { unmount } = render(<StillFigure animal={lion} matchRig onStandIn={(v) => seen.push(v)} />);
    expect(seen.at(-1) ?? false).toBe(false);
    await waitFor(() => expect(seen.at(-1)).toBe(true), { timeout: 8000 });
    unmount();
    expect(seen.at(-1), "gone, it stands in no more").toBe(false);
    seen.length = 0;
    const ok = render(<StillFigure animal={tiger} matchRig onStandIn={(v) => seen.push(v)} />);
    await waitFor(() => expect(state(ok.container)).toBe("rig"), { timeout: 8000 });
    expect(seen.every((v) => !v)).toBe(true);
    const hyenaSeen: boolean[] = [];
    render(<StillFigure animal={hyena} matchRig onStandIn={(v) => hyenaSeen.push(v)} />);
    expect(hyenaSeen.every((v) => !v), "an animal that has no rig is not standing in for one").toBe(true);
  });

  it("frames the three states alike", async () => {
    const frames: string[] = [];
    const size = (c: HTMLElement) => boxSize(c.innerHTML);
    vi.mocked(kit.loadRigs).mockRejectedValueOnce(new Error("offline"));
    const failing = render(<StillFigure animal={lion} />);
    frames.push(size(failing.container));
    await waitFor(() => expect(state(failing.container)).toBe("fallback"), { timeout: 8000 });
    frames.push(size(failing.container));
    const ok = render(<StillFigure animal={tiger} />);
    await waitFor(() => expect(state(ok.container)).toBe("rig"), { timeout: 8000 });
    frames.push(size(ok.container));
    expect(frames).toEqual(["240x140", "240x140", "240x140"]);
  });
});

/** Every module a file pulls in at run time (a dynamic `import()` is not followed), through the app's own sources. */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, "../..");
function reachable(entry: string, seen = new Set<string>()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const [statement, from] of readFileSync(entry, "utf8").matchAll(/^(?:import|export)\s[^;]*?\bfrom\s+"([^"]+)"|^import\s+"[^"]+"/gm)) {
    if (!from || /^(import|export) type /.test(statement)) continue;
    const base = from.startsWith("@/") ? resolve(SRC, from.slice(2)) : from.startsWith(".") ? resolve(dirname(entry), from) : null;
    const file = base && [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(existsSync);
    if (file) reachable(file, seen);
  }
  return seen;
}

describe("what the pages carry", () => {
  const names = (entry: string) => [...reachable(resolve(HERE, entry))].map((f) => f.slice(SRC.length + 1));

  it("keeps the rigs, their art and their moves out of the page's own chunk: only the registry that fetches them", () => {
    const carried = names("still-figure.tsx");
    expect(carried).toContain("components/arena/still-load.ts");
    expect(carried.filter((f) => f.includes("/rig/"))).toEqual(["components/arena/rig/rigs/registry.ts"]);
  });

  it("puts the drawing, the registry and the animals behind one lazy import", () => {
    const behind = names("rig/still-kit.ts");
    for (const file of ["rig/rig-figure.tsx", "rig/rig-art.tsx", "rig/rigs/registry.ts"]) expect(behind).toContain(`components/arena/${file}`);
    for (const file of ["clock.ts", "playhead.ts", "timeline.ts", "clips.ts", "scene.ts", "rig-stage.tsx"]) expect(behind).not.toContain(`components/arena/rig/${file}`);
    expect(readFileSync(resolve(HERE, "still-load.ts"), "utf8")).toMatch(/import\("\.\/rig\/still-kit"\)/);
  });
});
