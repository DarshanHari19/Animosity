import { describe, expect, it } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import { animals } from "@/test/fixtures";
import { biteGap, tierNum } from "./bite-gap";

function animal(name: string, bite: number | null, tier?: number | null): Animal {
  const base = animals[0]!;
  return {
    ...base, name, bite_force_n: bite,
    field_sources: tier === undefined ? {} : { bite_force_n: { tier: tier as 1 | 2 | 3 | null, citation: "Fictional" } },
  };
}

describe("biteGap", () => {
  it("names the animals with a missing or non-positive bite value", () => {
    const gap = biteGap(animal("A", null, 1), animal("B", 100, 1));
    expect(gap.kind === "missing" && gap.animals.map((a) => a.name)).toEqual(["A"]);
    const both = biteGap(animal("A", 0, 1), animal("B", null, 1));
    expect(both.kind === "missing" && both.animals.map((a) => a.name)).toEqual(["A", "B"]);
  });

  it("reports an unknown tier when values exist but a tier is missing", () => {
    const gap = biteGap(animal("A", 100, 1), animal("B", 100));
    expect(gap.kind === "unknown_tier" && gap.animals.map((a) => a.name)).toEqual(["B"]);
  });

  it("reports different tiers", () => {
    expect(biteGap(animal("A", 100, 1), animal("B", 100, 3))).toEqual({ kind: "different_tier" });
  });

  it("falls back to other when tiers match (bite points differ or are unknown)", () => {
    expect(biteGap(animal("A", 100, 2), animal("B", 100, 2))).toEqual({ kind: "other" });
  });

  it("tierNum accepts only tiers 1 to 3", () => {
    expect(tierNum(animal("A", 1, 2))).toBe(2);
    expect(tierNum(animal("A", 1, null))).toBeNull();
    expect(tierNum(animal("A", 1))).toBeNull();
  });
});
