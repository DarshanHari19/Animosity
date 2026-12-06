import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { applyTilePick, callLabel, scoreCall, SUGGESTED_MATCHUP, cubeRootScale, edgeSide, readFact, readSelectionFromUrl, selectionSearch, signed, signedFactor, skipsBout } from "./arena";
import { AnimalFigure, bodyTypeFor } from "@/components/arena/animal-figure";
import { responseFixture } from "@/test/fixtures";

describe("arena helpers", () => {
  it("scales by the cube root of relative mass", () => {
    const [h, l] = cubeRootScale(1500, 190);
    expect(h).toBe(1);
    expect(l).toBeCloseTo(Math.cbrt(190 / 1500), 10);
    expect(h / l).toBeCloseTo(1.99, 2);
    expect(cubeRootScale(8, 1)).toEqual([1, 0.5]);
    expect(cubeRootScale(0, 100)).toEqual([1, 1]);
  });

  it("assigns EDGE from the scored factor sign relative to red, never on even or unscored", () => {
    const favored = { kind: "favored", animal: "X" } as const;
    expect(edgeSide({ name: "Size", value: 2, reason: "r" }, favored)).toBe("red");
    expect(edgeSide({ name: "Size", value: -0.3, reason: "r" }, favored)).toBe("blue");
    expect(edgeSide({ name: "Size", value: 0, reason: "r" }, favored)).toBeNull();
    expect(edgeSide({ name: "Size", value: 2, reason: "r" }, { kind: "even" })).toBeNull();
    expect(edgeSide({ name: "Bite force", value: 0, reason: "Not compared: x" }, favored)).toBeNull();
    expect(edgeSide(undefined, favored)).toBeNull();
  });

  it("rounds signed values to two decimals", () => {
    expect(signed(2.3847129416418364)).toBe("+2.38");
    expect(signed(-0.8)).toBe("\u22120.80");
    expect(signed(0.001)).toBe("0");
  });

  it("explains factor directions independently of the final verdict", () => {
    expect(signedFactor(-1.38)).toBe("−1.38 (favors the blue corner)");
    expect(signedFactor(0.8)).toBe("+0.80 (favors the red corner)");
    expect(signedFactor(0)).toBe("0 (neither corner favored)");
  });

  it("round-trips selections and rejects unknown enums", () => {
    const sel = { a: "Grizzly bear", b: "Lion", environment: "deep_water", mode: "realistic" } as const;
    expect(readSelectionFromUrl(selectionSearch(sel))).toEqual(sel);
    expect(readSelectionFromUrl("?a=Lion&environment=lava&mode=x")).toEqual({ a: "Lion" });
  });

  it("reads trait facts with real links only", () => {
    expect(readFact("Lion.mass_kg = 190 [tier 3; https://en.wikipedia.org/wiki/Lion]")).toMatchObject({
      text: "Lion weight, 190 kg", links: [{ href: "https://en.wikipedia.org/wiki/Lion", label: "Wikipedia" }],
    });
    expect(readFact("Lion.bite_force_n = 5500 [tier 2; Wroe et al. 2008]")).toMatchObject({ links: [], note: "Wroe et al. 2008" });
    expect(readFact("Lion.mass_kg = 1 [tier 3; javascript:alert(1)]").links).toEqual([]);
  });

  it("skips the bout only for gated outcomes or beat-less non-narrated results", () => {
    expect(skipsBout(responseFixture({ kind: "no_contest" }))).toBe(true);
    expect(skipsBout(responseFixture())).toBe(false);
    expect(skipsBout({ ...responseFixture(), beats: [], narration_status: "unavailable" })).toBe(false);
  });

  it("draws six original body types, with a horn only for the rhinoceros", () => {
    const names = ["Lion", "Grizzly bear", "Gorilla", "Hippopotamus", "Rhinoceros", "Saltwater crocodile", "Great white shark"];
    expect(names.map((name) => bodyTypeFor({ name, primary_weapon: "bite" }).type))
      .toEqual(["cat", "bear", "ape", "heavy", "heavy", "reptile", "shark"]);
    const { container, unmount } = render(<AnimalFigure animal={{ name: "Rhinoceros", primary_weapon: "horns" }} />);
    expect(container.querySelector('[data-part="horn"]')).not.toBeNull();
    expect(screen.getByRole("img", { name: "Rhinoceros" })).toBeInTheDocument();
    unmount();
    const hippo = render(<AnimalFigure animal={{ name: "Hippopotamus", primary_weapon: "bite" }} />);
    expect(hippo.container.querySelector('[data-part="horn"]')).toBeNull();
  });
});

describe("applyTilePick", () => {
  const empty = { a: "", b: "", environment: "land", mode: "forced_fight" } as const;
  it("fills red first and moves the active corner to the empty blue", () => {
    expect(applyTilePick(empty, "a", "Lion")).toEqual({ patch: { a: "Lion" }, nextActive: "b" });
  });
  it("fills blue second and keeps blue active", () => {
    expect(applyTilePick({ ...empty, a: "Lion" }, "b", "Hippopotamus")).toEqual({ patch: { b: "Hippopotamus" }, nextActive: "b" });
  });
  it("replaces blue on a third pick", () => {
    expect(applyTilePick({ ...empty, a: "Lion", b: "Hippopotamus" }, "b", "Tiger")).toEqual({ patch: { b: "Tiger" }, nextActive: "b" });
  });
  it("replaces red when red is the active corner and blue is set", () => {
    expect(applyTilePick({ ...empty, a: "Lion", b: "Hippopotamus" }, "a", "Tiger")).toEqual({ patch: { a: "Tiger" }, nextActive: "a" });
  });
  it("moves from an active empty blue to the empty red", () => {
    expect(applyTilePick(empty, "b", "Lion")).toEqual({ patch: { b: "Lion" }, nextActive: "a" });
  });
  it("allows the same animal in both corners", () => {
    expect(applyTilePick({ ...empty, a: "Lion" }, "b", "Lion")).toEqual({ patch: { b: "Lion" }, nextActive: "b" });
  });
  it("suggests Hippopotamus vs Lion on land", () => {
    expect(SUGGESTED_MATCHUP).toEqual({ a: "Hippopotamus", b: "Lion", environment: "land" });
  });
});

describe("scoreCall and callLabel", () => {
  const sel = { a: "Lion", b: "Hippopotamus", environment: "land", mode: "forced_fight" } as const;
  const favored = (animal: string) => ({ kind: "favored", animal }) as const;
  const even = { kind: "even" } as const;
  it("scores an animal call right only when the engine favors that animal", () => {
    expect(scoreCall("a", favored("Lion"), sel)).toBe("right");
    expect(scoreCall("b", favored("Lion"), sel)).toBe("wrong");
    expect(scoreCall("b", favored("Hippopotamus"), sel)).toBe("right");
    expect(scoreCall("a", favored("Hippopotamus"), sel)).toBe("wrong");
  });
  it("scores Too close to call right only on an even outcome", () => {
    expect(scoreCall("even", even, sel)).toBe("right");
    expect(scoreCall("even", favored("Lion"), sel)).toBe("wrong");
    expect(scoreCall("a", even, sel)).toBe("wrong");
    expect(scoreCall("b", even, sel)).toBe("wrong");
  });
  it("returns null when no call was made", () => {
    expect(scoreCall(null, favored("Lion"), sel)).toBeNull();
    expect(scoreCall(null, { kind: "no_contest" } as never, sel)).toBeNull();
  });
  it("leaves gated outcomes unscored for every call", () => {
    for (const call of ["a", "b", "even"] as const) {
      expect(scoreCall(call, { kind: "no_contest" } as never, sel)).toBe("unscored");
      expect(scoreCall(call, { kind: "indeterminate" } as never, sel)).toBe("unscored");
      expect(scoreCall(call, { kind: "no_engagement", animals: ["Lion"] } as never, sel)).toBe("unscored");
    }
  });
  it("names the corner's animal in a mirror match", () => {
    const mirror = { ...sel, a: "Lion", b: "Lion" };
    expect(scoreCall("a", favored("Lion"), mirror)).toBe("right");
    expect(scoreCall("b", favored("Lion"), mirror)).toBe("right");
    expect(scoreCall("even", favored("Lion"), mirror)).toBe("wrong");
  });
  it("scores a mirror match with an even outcome", () => {
    const mirror = { ...sel, a: "Lion", b: "Lion" };
    expect(scoreCall("even", even, mirror)).toBe("right");
    expect(scoreCall("a", even, mirror)).toBe("wrong");
    expect(scoreCall("b", even, mirror)).toBe("wrong");
  });
  it("labels calls", () => {
    expect(callLabel("a", sel)).toBe("Lion");
    expect(callLabel("b", sel)).toBe("Hippopotamus");
    expect(callLabel("even", sel)).toBe("Too close to call");
  });
});
