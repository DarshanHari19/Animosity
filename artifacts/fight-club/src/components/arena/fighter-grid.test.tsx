import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import traits from "../../../../api-server/server/traits.json";
import { FighterGrid } from "./fighter-grid";
import { DRAWS_PER_FRAME, forgetStills } from "./still-load";
import * as kit from "./rig/rigs/registry";
import { hasRig } from "./rig/rigs/registry";

const actual = vi.hoisted(() => ({ loadRigs: null as null | ((names: readonly string[]) => Promise<void>) }));
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  actual.loadRigs = real.loadRigs;
  return { ...real, loadRigs: vi.fn(real.loadRigs) };
});

/** Every animal of the roster, rigged or not: a roster batch can land before its rigs do. */
const all = traits as unknown as Animal[];
/** The ones with a rig: what the draw-order checks are about. */
const roster = all.filter((x) => hasRig(x.name));
/** What each tile of the whole roster shows before and after the rigs have come: a rig-less animal is the named placeholder from the start. */
const first = all.map((x) => (hasRig(x.name) ? "loading" : "fallback"));
const last = all.map((x) => (hasRig(x.name) ? "rig" : "fallback"));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);
const art = () => [...document.querySelectorAll<HTMLElement>(".tile-art")];
const states = () => art().map((el) => el.querySelector("[data-still]")?.getAttribute("data-still"));
const asked = () => vi.mocked(kit.loadRigs).mock.calls.flatMap(([names]) => [...names]);

beforeEach(() => {
  forgetStills();
  vi.mocked(kit.loadRigs).mockImplementation(actual.loadRigs!);
});

describe("FighterGrid stills", () => {
  it("holds every tile's picture with a same-size placeholder, then draws every rig", async () => {
    render(<FighterGrid list={all} a="" b="" onPick={() => {}} />);
    expect(art()).toHaveLength(all.length);
    expect(states()).toEqual(first);
    const frames = () => art().map((el) => el.querySelector("svg")!.getAttribute("viewBox")!.split(" ").slice(2).join("x"));
    expect(new Set(frames())).toEqual(new Set(["240x140"]));
    await waitFor(() => expect(states()).toEqual(last), { timeout: 15000 });
    expect(new Set(frames())).toEqual(new Set(["240x140"]));
  });

  it("draws the rigs a few at a time, from the first tile on, never all in one frame", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    try {
      render(<FighterGrid list={roster} a="" b="" onPick={() => {}} />);
      // Let every download land (the drawing's own imports follow the first), then count what each frame draws.
      for (let i = 0; i < 3; i++) await act(async () => { await vi.dynamicImportSettled(); });
      expect(states()).toEqual(Array(roster.length).fill("loading"));
      const counts: number[] = [];
      for (let i = 0; i < 4; i++) {
        await act(async () => { await vi.advanceTimersByTimeAsync(16); });
        counts.push(states().filter((x) => x === "rig").length);
      }
      expect(counts).toEqual(Array.from({ length: 4 }, (_, i) => Math.min(DRAWS_PER_FRAME * (i + 1), roster.length)));
      // In tile order: the first of them are the first on the page.
      expect(states().slice(0, DRAWS_PER_FRAME)).toEqual(Array(DRAWS_PER_FRAME).fill("rig"));
    } finally { vi.useRealTimers(); }
  });

  describe("with downloads that finish in an order of their own", () => {
    /** The tiles, by place on the page, that are drawn as rigs now. */
    const drawn = () => art().flatMap((el, i) => (el.querySelector('[data-still="rig"]') ? [i] : []));
    /** Each animal's download is held until it is let go, one animal at a time. */
    function hold() {
      const go = new Map<string, () => void>();
      vi.mocked(kit.loadRigs).mockImplementation((names) => new Promise<void>((resolve, reject) => {
        go.set(names[0]!, () => { actual.loadRigs!(names).then(resolve, reject); });
      }));
      return (name: string) => go.get(name)!();
    };
    const landed = () => act(async () => { for (let i = 0; i < 4; i++) await vi.dynamicImportSettled(); });
    const frame = () => act(async () => { await vi.advanceTimersByTimeAsync(16); });
    beforeEach(() => { vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] }); });
    afterEach(() => { vi.useRealTimers(); });

    it("draws the top of the page first, whichever downloads finished first", async () => {
      const finish = hold();
      render(<FighterGrid list={roster} a="" b="" onPick={() => {}} />);
      await landed();
      // The page's last tile downloads first, its first tile last.
      for (const animal of [...roster].reverse()) finish(animal.name);
      await landed();
      await frame();
      expect(drawn()).toEqual([0, 1, 2, 3]);
      await frame();
      expect(drawn()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      await frame();
      expect(drawn()).toEqual(upTo(roster.length));
    });

    it("does not hold the tiles that are ready back for one that is not, and draws it in its turn when it comes", async () => {
      const finish = hold();
      render(<FighterGrid list={roster} a="" b="" onPick={() => {}} />);
      await landed();
      for (const animal of roster.slice(1)) finish(animal.name);
      await landed();
      await frame();
      expect(drawn()).toEqual([1, 2, 3, 4]);
      // The first tile's download comes in while seven others are still waiting for a frame: by its place on the page it goes first.
      finish(roster[0]!.name);
      await landed();
      await frame();
      expect(drawn(), "the first tile, now ready, goes before the rest").toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      await frame();
      expect(drawn()).toEqual(upTo(roster.length));
    });
  });

  it("asks for each animal it shows exactly once, and nothing else", async () => {
    render(<FighterGrid list={all} a="" b="" onPick={() => {}} />);
    await waitFor(() => expect(states()).toEqual(last), { timeout: 15000 });
    expect([...asked()].sort()).toEqual(roster.map((x) => x.name).sort());
  });

  it("loads only the animals in the list it is given", async () => {
    render(<FighterGrid list={roster.filter((x) => ["Lion", "Orca"].includes(x.name))} a="" b="" onPick={() => {}} />);
    await waitFor(() => expect(states()).toEqual(["rig", "rig"]), { timeout: 8000 });
    expect([...asked()].sort()).toEqual(["Lion", "Orca"]);
  });

  it("keeps every tile a named button that picks, whatever state its picture is in", async () => {
    const onPick = vi.fn();
    render(<FighterGrid list={all} a="Lion" b="" onPick={onPick} />);
    const group = screen.getByRole("group", { name: "Fighters" });
    expect(within(group).getAllByRole("button")).toHaveLength(all.length);
    fireEvent.click(within(group).getByRole("button", { name: "Orca" }));
    expect(onPick).toHaveBeenCalledWith("Orca");
    await waitFor(() => expect(states()).toEqual(last), { timeout: 15000 });
    expect(within(group).getByTestId("tile-lion")).toHaveAttribute("aria-pressed", "true");
    for (const el of art()) expect(el).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(within(group).getByRole("button", { name: "Orca" }));
    expect(onPick).toHaveBeenCalledTimes(2);
  });

  it("is never blank or broken when the rigs cannot be loaded: every tile shows its named placeholder and still picks", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    const onPick = vi.fn();
    render(<FighterGrid list={all} a="" b="" onPick={onPick} />);
    await waitFor(() => expect(states()).toEqual(Array(all.length).fill("fallback")), { timeout: 8000 });
    for (const el of art()) {
      expect(el.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 240 140");
      expect(el.querySelector("svg")!.hasAttribute("data-body"), "the old drawing is gone").toBe(false);
      expect(el.querySelector("svg")!.getAttribute("aria-label")).toBeTruthy();
    }
    fireEvent.click(screen.getByTestId("tile-lion"));
    expect(onPick).toHaveBeenCalledWith("Lion");
  });

  it("shows the named placeholder, at once, for an animal that has no rig yet", () => {
    const okapi: Animal = { ...roster[0]!, name: "Fictional okapi" };
    render(<FighterGrid list={[okapi]} a="" b="" onPick={() => {}} />);
    expect(states()).toEqual(["fallback"]);
    expect(kit.loadRigs).not.toHaveBeenCalled();
  });
});
