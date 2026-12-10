import { describe, expect, it } from "vitest";
import type { Factor } from "@workspace/api-client-react";
import { edgeAt, orderFactors, edgeLabel, edgeLean, factorCaption, landingBeat, nullScoreCaption } from "./edge-meter";

const f = (name: string, value: number, reason = "r"): Factor => ({ name, value, reason });
const total = (fs: Factor[]) => fs.reduce((s, x) => s + x.value, 0);

describe("landingBeat: factor i lands on beat round((i+1)(beats-1)/factors)", () => {
  it("spreads three factors over five beats, last on the final beat, none on the first", () => {
    expect([0, 1, 2].map((i) => landingBeat(i, 3, 5))).toEqual([1, 3, 4]);
  });
  it("puts a single factor on the final beat", () => {
    expect(landingBeat(0, 1, 5)).toBe(4);
  });
  it("stacks factors on shared beats when there are more factors than beats", () => {
    const landed = [0, 1, 2, 3, 4, 5].map((i) => landingBeat(i, 6, 3));
    expect(landed).toEqual([0, 1, 1, 1, 2, 2]);
    expect(landed.every((b, i) => i === 0 || b >= landed[i - 1]!)).toBe(true);
  });
  it("lands everything on beat 0 when there is a single beat", () => {
    expect([0, 1, 2].map((i) => landingBeat(i, 3, 1))).toEqual([0, 0, 0]);
  });
});

describe("orderFactors: non-scoring factors land first", () => {
  it("puts not-compared and zero-value factors before scoring ones, keeping engine order inside each group", () => {
    const fs = [f("Size", 1), f("Bite force", 0, "Not compared: x"), f("Environment", -0.8), f("Odd", 0)];
    expect(orderFactors(fs).map((x) => x.name)).toEqual(["Bite force", "Odd", "Size", "Environment"]);
  });
  it("leaves an all-scoring list alone and does not mutate its input", () => {
    const fs = [f("Size", 1), f("Bite force", 0.2, "x")];
    expect(orderFactors(fs)).toEqual(fs);
    const mixed = [f("Size", 1), f("Bite force", 0, "Not compared")];
    orderFactors(mixed);
    expect(mixed[0]!.name).toBe("Size");
  });
  it("makes a scoring factor land on the final beat, and the final sum is still the engine total", () => {
    const fs = [f("Size", 1.2), f("Bite force", 0, "Not compared: x")];
    const e = edgeAt(fs, 5, 4);
    expect(orderFactors(fs)[e.landed[0]!]!.name).toBe("Size");
    expect(e.sum).toBe(total(fs));
    expect(edgeAt(fs, 5, 3).sum).toBe(0);
  });
});

describe("edgeAt", () => {
  const factors = [f("Size", 1.2), f("Bite force", -0.4), f("Environment", 0.8)];

  it("starts at center before any factor lands", () => {
    const e = edgeAt(factors, 5, 0);
    expect(e.sum).toBe(0);
    expect(e.position).toBe(0);
    expect(e.revealed).toBe(0);
    expect(e.landed).toEqual([]);
  });
  it("moves to the running sum when a factor lands", () => {
    expect(edgeAt(factors, 5, 1).sum).toBeCloseTo(1.2);
    expect(edgeAt(factors, 5, 2).sum).toBeCloseTo(1.2);
    expect(edgeAt(factors, 5, 3).sum).toBeCloseTo(0.8);
    expect(edgeAt(factors, 5, 1).landed).toEqual([0]);
    expect(edgeAt(factors, 5, 2).landed).toEqual([]);
  });
  it("sits exactly at the total on the final beat", () => {
    expect(edgeAt(factors, 5, 4).sum).toBe(total(factors));
    expect(edgeAt(factors, 5, 4).revealed).toBe(3);
  });
  it("is a pure function of the index, so stepping back steps the meter back", () => {
    const forward = [0, 1, 2, 3, 4].map((i) => edgeAt(factors, 5, i));
    const backward = [4, 3, 2, 1, 0].map((i) => edgeAt(factors, 5, i)).reverse();
    expect(backward).toEqual(forward);
    expect(edgeAt(factors, 5, 2).sum).not.toBe(edgeAt(factors, 5, 4).sum);
  });
  it("reveals every factor by the last beat when there are more factors than beats", () => {
    const many = [f("a", 1), f("b", 1), f("c", -0.5), f("d", 0.25), f("e", 0.25)];
    expect(edgeAt(many, 2, 1).sum).toBe(total(many));
    expect(edgeAt(many, 2, 1).revealed).toBe(5);
  });
  it("shows every factor on a one-beat bout", () => {
    expect(edgeAt(factors, 1, 0).sum).toBe(total(factors));
  });
  it("clamps an out-of-range index", () => {
    expect(edgeAt(factors, 5, 99).sum).toBe(total(factors));
    expect(edgeAt(factors, 5, -3).sum).toBe(0);
  });
  it("has nothing to show without factors", () => {
    const e = edgeAt([], 5, 4);
    expect(e.sum).toBe(0);
    expect(e.position).toBe(0);
  });
  it("scales to +-3 by default and to the largest running |sum| when that is bigger", () => {
    expect(edgeAt([f("Size", 1.5)], 3, 2).position).toBeCloseTo(0.5);
    const big = [f("Size", 5), f("Env", -4)];
    expect(edgeAt(big, 3, 1).position).toBe(1);
    expect(edgeAt(big, 3, 2).position).toBeCloseTo(1 / 5);
    expect(Math.abs(edgeAt(big, 3, 2).position)).toBeLessThanOrEqual(1);
  });
});

describe("edgeLean: the +-0.5 band", () => {
  it.each([
    [0.5, "red"], [3, "red"], [0.4999, "even"], [0, "even"], [-0.4999, "even"], [-0.5, "blue"], [-2, "blue"],
  ] as const)("%d leans %s", (s, side) => expect(edgeLean(s)).toBe(side));

  it("matches the verdict at the end of the bout for favored A, favored B and even", () => {
    for (const [fs, side] of [
      [[f("Size", 1)], "red"], [[f("Size", -1)], "blue"], [[f("Size", 0.3), f("Env", -0.2)], "even"],
    ] as const) expect(edgeLean(edgeAt([...fs], 4, 3).sum)).toBe(side);
  });
});

describe("labels and captions", () => {
  it("names the edge in words", () => {
    expect(edgeLabel(1, "Hippopotamus", "Lion")).toBe("Edge: Hippopotamus");
    expect(edgeLabel(-1, "Hippopotamus", "Lion")).toBe("Edge: Lion");
    expect(edgeLabel(0.1, "Hippopotamus", "Lion")).toBe("Edge: too close to call");
  });
  const ctx = { red: "Hippopotamus", blue: "Lion", env: "shallow_water" as const };
  it("words each factor from its name, sign and reason", () => {
    expect(factorCaption(f("Size", 1), ctx)).toBe("Size favors Hippopotamus");
    expect(factorCaption(f("Size", -1), ctx)).toBe("Size favors Lion");
    expect(factorCaption(f("Size", 0), ctx)).toBe("Size: level");
    expect(factorCaption(f("Bite force", 0.3, "x"), ctx)).toBe("Bite force favors Hippopotamus");
    expect(factorCaption(f("Bite force", 0, "Not compared: missing"), ctx)).toBe("Bite: not compared");
    expect(factorCaption(f("Environment", -0.8), ctx)).toBe("Floor: Hippopotamus hampered in shallows");
    expect(factorCaption(f("Environment", 0.8), ctx)).toBe("Floor: Lion hampered in shallows");
    expect(factorCaption(f("Environment", 0), ctx)).toBe("Floor: both hampered in shallows");
    expect(factorCaption(f("Mystery", 1), ctx)).toBe("Mystery favors Hippopotamus");
  });
  it("never prints a digit", () => {
    for (const fac of [f("Size", 1.234), f("Bite force", -2), f("Environment", 0.8)]) {
      expect(factorCaption(fac, ctx)).not.toMatch(/\d/);
    }
  });
  it("words the unscored outcomes", () => {
    const names = { red: "Hippopotamus", blue: "Lion", env: "deep_water" as const };
    expect(nullScoreCaption({ kind: "no_contest" }, names)).toBe("No contest: no edge to show");
    expect(nullScoreCaption({ kind: "indeterminate" }, names)).toBe("Indeterminate: no edge to show");
    expect(nullScoreCaption({ kind: "no_engagement", animals: ["Lion"] }, names)).toBe("No fight: Lion backs off");
    expect(nullScoreCaption({ kind: "favored", animal: "Lion" }, names)).toBe("Floor decides: Hippopotamus can't fight in deep water");
    expect(nullScoreCaption({ kind: "favored", animal: "Hippopotamus" }, names)).toBe("Floor decides: Lion can't fight in deep water");
  });
});
