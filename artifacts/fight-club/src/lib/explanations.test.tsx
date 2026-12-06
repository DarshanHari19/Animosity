import { describe, expect, it } from "vitest";
import type { Animal, MatchupResult } from "@workspace/api-client-react";
import { animals } from "@/test/fixtures";
import { explain } from "./explanations";
import type { Selection } from "./arena";

type Tier = 1 | 2 | 3;
function animal(name: string, over: Partial<Animal> = {}, biteTier?: Tier): Animal {
  const base = animals[0]!;
  return {
    ...base, name, mass_kg: 100, bite_force_n: 1000, bite_point: "canine", temperament: "aggressive", fighting_style: "ambush",
    environments: { land: "full", shallow_water: "full", deep_water: "full" },
    field_sources: biteTier ? { bite_force_n: { tier: biteTier, citation: "Fictional" } } : {},
    ...over,
  };
}
function result(over: Partial<MatchupResult> = {}): MatchupResult {
  return {
    outcome: { kind: "favored", animal: "A" }, deciding_factor: "fighting_ability", evidence_quality: "mixed",
    encounter_label: "hypothetical", advantage_score: 1.2,
    factors: [
      { name: "Size", value: 1.2, reason: "A outweighs B about 2.0 to 1." },
      { name: "Bite force", value: 0, reason: "Not compared: a value is missing, or the values come from different source tiers or different teeth." },
    ],
    ...over,
  };
}
const sel = (over: Partial<Selection> = {}): Selection => ({ a: "A", b: "B", environment: "land", mode: "forced_fight", ...over });
const keys = (r: MatchupResult, s: Selection, a: Animal, b: Animal) => explain(r, s, a, b).map((e) => e.key);

describe("reluctant animal forced to fight", () => {
  const gorilla = animal("Gorilla", { temperament: "avoids", fighting_style: "bluff" }, 2);
  const komodo = animal("Komodo dragon", {}, 1);

  it("explains an avoiding animal facing an aggressive one in the wild", () => {
    const lines = explain(result(), sel({ mode: "realistic" }), gorilla, komodo).filter((e) => e.key === "reluctant");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toBe("The Gorilla usually avoids fights, but the Komodo dragon is aggressive, so it can't back off.");
  });

  it("uses bluffing wording for a bluff-style animal that does not avoid", () => {
    const bluffer = animal("Bluffer", { temperament: "defensive", fighting_style: "bluff" });
    const text = explain(result(), sel({ mode: "realistic" }), animal("Hippo"), bluffer).find((e) => e.key === "reluctant")!.text;
    expect(text).toBe("The Bluffer usually bluffs instead of fighting, but the Hippo is aggressive, so it can't back off.");
  });

  it("works when the reluctant animal is in the blue corner, and on an even result", () => {
    const r = result({ outcome: { kind: "even" }, deciding_factor: null, advantage_score: 0.1 });
    expect(keys(r, sel({ mode: "realistic" }), komodo, gorilla)).toContain("reluctant");
  });

  it.each([
    ["Arena rules", sel({ mode: "forced_fight" }), result()],
    ["no_engagement", sel({ mode: "realistic" }), result({ outcome: { kind: "no_engagement", animals: ["Gorilla"] }, deciding_factor: "behavior", advantage_score: null, factors: [] })],
    ["no_contest", sel({ mode: "realistic" }), result({ outcome: { kind: "no_contest" }, deciding_factor: null, advantage_score: null, factors: [] })],
    ["environment gate", sel({ mode: "realistic" }), result({ deciding_factor: "environmental_advantage", advantage_score: null, factors: [] })],
  ])("gives no line for %s", (_n, s, r) => {
    expect(keys(r, s, gorilla, komodo)).not.toContain("reluctant");
  });

  it("gives no line when the opponent is not aggressive", () => {
    const calm = animal("Calm", { temperament: "defensive" });
    expect(keys(result(), sel({ mode: "realistic" }), gorilla, calm)).not.toContain("reluctant");
  });
});

describe("bites shown but not compared", () => {
  it("explains different source tiers in plain words", () => {
    const lines = explain(result(), sel(), animal("A", {}, 2), animal("B", {}, 1)).filter((e) => e.key === "bites");
    expect(lines.map((l) => l.text)).toEqual(["Bites not compared: the two numbers come from different kinds of study."]);
  });

  it("explains a missing value, naming the animal", () => {
    const text = explain(result(), sel(), animal("A", { bite_force_n: null }), animal("B", {}, 1)).find((e) => e.key === "bites")!.text;
    expect(text).toBe("Bites not compared: there is no usable bite force value for A.");
  });

  it("explains an unknown source tier and differing teeth", () => {
    expect(explain(result(), sel(), animal("A", {}, 2), animal("B")).find((e) => e.key === "bites")!.text)
      .toBe("Bites not compared: the study type behind B's number isn't known.");
    expect(explain(result(), sel(), animal("A", {}, 2), animal("B", {}, 2)).find((e) => e.key === "bites")!.text)
      .toBe("Bites not compared: the numbers were measured at different teeth, or the tooth is unknown.");
  });

  it("is silent when bites were scored or the bout was settled before bite force", () => {
    const scored = result({ factors: [{ name: "Size", value: 1, reason: "x" }, { name: "Bite force", value: 0.4, reason: "A: 1 N; B: 2 N." }] });
    expect(keys(scored, sel(), animal("A", {}, 2), animal("B", {}, 2))).not.toContain("bites");
    const gated = result({ deciding_factor: "environmental_advantage", advantage_score: null, factors: [] });
    expect(keys(gated, sel(), animal("A", {}, 2), animal("B", {}, 1))).not.toContain("bites");
  });
});

describe("a gate decided the bout before size", () => {
  const gated = result({ deciding_factor: "environmental_advantage", advantage_score: null, factors: [] });
  const lion = animal("Lion", { environments: { land: "full", shallow_water: "hampered", deep_water: "cannot" } });
  const shark = animal("Great white shark", { environments: { land: "cannot", shallow_water: "cannot", deep_water: "full" } });

  it("says size wasn't weighed and names who can't fight here", () => {
    const r = result({ ...gated, outcome: { kind: "favored", animal: "Great white shark" } });
    const lines = explain(r, sel({ environment: "deep_water" }), shark, lion).filter((e) => e.key === "size-gate");
    expect(lines.map((l) => l.text)).toEqual(["Size wasn't weighed: the Lion can't fight in deep water, so the bout was settled first."]);
  });

  it("gives no line for fought bouts or realistic mode", () => {
    expect(keys(result(), sel({ environment: "deep_water" }), shark, lion)).not.toContain("size-gate");
    expect(keys(gated, sel({ environment: "deep_water", mode: "realistic" }), shark, lion)).not.toContain("size-gate");
  });
});

describe("copy rules", () => {
  it("never contains digits or percentages", () => {
    const gorilla = animal("Gorilla", { temperament: "avoids" }, 2);
    const all = explain(result(), sel({ mode: "realistic" }), gorilla, animal("Komodo dragon", {}, 1));
    expect(all.length).toBeGreaterThan(0);
    for (const e of all) expect(e.text).not.toMatch(/\d|%/);
  });
});
