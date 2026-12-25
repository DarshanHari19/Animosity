import { describe, expect, it } from "vitest";
import { scoreMatchup } from "../../../api-server/server/engine";
import { fightResponseSchemaFor } from "../../../api-server/server/schemas";
import traits from "../../../api-server/server/traits.json";
import { factorCaption } from "./edge-meter";
import { fixtureFight, FIXTURE_MARK } from "./dev-fixture";

const input = { animalA: "Hippopotamus", animalB: "Lion", environment: "land", mode: "forced_fight", encounter: "face_off" } as const;
const roster = traits as unknown as Parameters<typeof scoreMatchup>[0][];
const real = (a: string, b: string, environment: "land" | "shallow_water" | "deep_water", mode: "realistic" | "forced_fight") =>
  scoreMatchup(roster.find((x) => x.name === a)!, roster.find((x) => x.name === b)!, { environment, mode, encounter: "face_off" });

describe("the development fixture", () => {
  it("answers a fight the way the API does, so the bout and the verdict play from it", async () => {
    const response = await fixtureFight(input);
    expect(Object.keys(response).sort()).toEqual(["beats", "explanation", "narration_reason", "narration_source", "narration_status", "result"]);
    expect(response.narration_status).toBe("available");
    expect(response.beats.length).toBeGreaterThanOrEqual(5);
    expect(response.beats.length).toBeLessThanOrEqual(8);
    // Both animals act, so both sides of the stage are seen to move.
    expect(new Set(response.beats.map((b) => b.animal))).toEqual(new Set(["Hippopotamus", "Lion"]));
  });

  it("scores the pair with the real engine and the real traits, not with numbers of its own", async () => {
    for (const [a, b, environment, mode] of [
      ["Hippopotamus", "Lion", "land", "forced_fight"], ["Orca", "Gorilla", "deep_water", "realistic"], ["Lion", "Grizzly bear", "shallow_water", "realistic"],
    ] as const) {
      const response = await fixtureFight({ animalA: a, animalB: b, environment, mode, encounter: "face_off" });
      expect(response.result).toEqual(real(a, b, environment, mode));
    }
  });

  it("shows the real factors, which add up to the advantage, with the captions the meter gives them", async () => {
    const { result } = await fixtureFight(input);
    expect(result.outcome).toEqual({ kind: "favored", animal: "Hippopotamus" });
    expect(result.factors.reduce((sum, f) => sum + f.value, 0)).toBeCloseTo(result.advantage_score!, 9);
    const names = { red: "Hippopotamus", blue: "Lion", env: "land" as const };
    expect(result.factors.map((f) => factorCaption(f, names))).toEqual(["Size favors Hippopotamus", "Bite: not compared"]);
    expect(result.factors.some((f) => /fixture/i.test(f.reason))).toBe(false);
    // The thing the old canned numbers claimed, and that is not so: a floor both are hampered on, for a land fight between two land animals.
    expect(result.factors.map((f) => factorCaption(f, names)).join(" ")).not.toContain("hampered");
  });

  it("finishes the bout for whoever the engine favors, whichever corner that is, and for nobody when it is even", async () => {
    const forward = await fixtureFight(input);
    expect(forward.beats.at(-1)).toMatchObject({ action: "finish", animal: "Hippopotamus" });
    const swapped = await fixtureFight({ ...input, animalA: "Lion", animalB: "Hippopotamus" });
    expect(swapped.result.outcome).toEqual({ kind: "favored", animal: "Hippopotamus" });
    expect(swapped.beats.at(-1)).toMatchObject({ action: "finish", animal: "Hippopotamus" });
    expect(new Set(swapped.beats.map((b) => b.animal))).toEqual(new Set(["Hippopotamus", "Lion"]));
    const mirror = await fixtureFight({ ...input, animalB: "Hippopotamus" });
    expect(mirror.result.outcome.kind).toBe("even");
    expect(mirror.beats.at(-1)).toMatchObject({ action: "finish", animal: null });
  });

  it("has nothing to play where the engine gives neither a favorite nor a tie, and says so the way the server does", async () => {
    const gated = await fixtureFight({ animalA: "Lion", animalB: "Grizzly bear", environment: "deep_water", mode: "realistic", encounter: "face_off" });
    expect(gated.result.outcome.kind).toBe("no_contest");
    expect(gated.beats).toEqual([]);
    expect(gated.narration_status).toBe("not_required");
    expect(gated.narration_reason).toBeNull();
    expect(gated.explanation).toEqual(expect.stringMatching(/\S/));
    expect(gated.explanation).not.toMatch(/[\r\n]/);
  });

  it("gives an explanation exactly where the server does: outcomes with nothing to narrate, and wins by environmental advantage", async () => {
    const seen = new Set<string>();
    for (const a of roster) for (const b of roster) for (const environment of ["land", "shallow_water", "deep_water"] as const) for (const mode of ["realistic", "forced_fight"] as const) {
      const response = await fixtureFight({ animalA: a.name, animalB: b.name, environment, mode, encounter: "face_off" });
      const kind = response.result.outcome.kind;
      const narrated = kind === "favored" || kind === "even";
      const environmental = narrated && response.result.deciding_factor === "environmental_advantage";
      seen.add(narrated ? (environmental ? "environmental advantage" : "narrated") : "not narrated");
      // The same rules as `fightResponseSchemaFor`, whose own check (below) is the final word.
      expect(response.narration_status, `${a.name} v ${b.name}, ${environment}, ${mode}`).toBe(narrated ? "available" : "not_required");
      if (narrated || environmental) expect(response.beats.length > 0 || !narrated).toBe(true);
      if (!narrated || environmental) {
        expect(response.explanation, `${kind} needs an explanation`).toEqual(expect.stringMatching(/\S/));
        expect(response.explanation).not.toMatch(/[\r\n]/);
      } else expect(response.explanation).toBeNull();
      expect(response.narration_reason).toBeNull();
    }
    expect([...seen].sort()).toEqual(["environmental advantage", "narrated", "not narrated"]);
  });

  it("answers the way the server's own response schema accepts, for one pair of each kind of outcome", async () => {
    const find = (want: (r: ReturnType<typeof real>) => boolean) => {
      for (const a of roster) for (const b of roster) for (const environment of ["land", "shallow_water", "deep_water"] as const) for (const mode of ["realistic", "forced_fight"] as const)
        if (want(real(a.name, b.name, environment, mode))) return { animalA: a.name, animalB: b.name, environment, mode, encounter: "face_off" } as const;
      throw new Error("no such pair");
    };
    const pairs = [
      find((r) => r.outcome.kind === "favored" && r.deciding_factor !== "environmental_advantage"),
      find((r) => r.outcome.kind === "favored" && r.deciding_factor === "environmental_advantage"),
      find((r) => r.outcome.kind === "even"),
      find((r) => r.outcome.kind === "no_contest"),
    ];
    for (const pair of pairs) {
      const response = await fixtureFight(pair);
      const a = roster.find((x) => x.name === pair.animalA)!, b = roster.find((x) => x.name === pair.animalB)!;
      const parsed = fightResponseSchemaFor(a as never, b as never).safeParse(response);
      expect(parsed.success, `${pair.animalA} v ${pair.animalB} ${pair.environment}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues).slice(0, 400)}`).toBe(true);
    }
  });

  it("says plainly that the story is canned, and names an animal it has no traits for", async () => {
    const response = await fixtureFight(input);
    expect(response.beats.every((b) => b.text.startsWith("Fixture"))).toBe(true);
    expect(FIXTURE_MARK).toMatch(/^ANIMOSITY_DEV_FIXTURE/);
    await expect(fixtureFight({ ...input, animalA: "Dodo" })).rejects.toThrow(/Dodo/);
  });
});
