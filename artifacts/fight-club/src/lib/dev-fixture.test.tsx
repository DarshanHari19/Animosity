import { describe, expect, it } from "vitest";
import { fixtureFight, FIXTURE_MARK } from "./dev-fixture";

const input = { animalA: "Hippopotamus", animalB: "Lion", environment: "land", mode: "forced_fight", encounter: "face_off" } as const;

describe("the development fixture", () => {
  it("answers a fight the way the API does, so the bout and the verdict play from it", async () => {
    const response = await fixtureFight(input);
    expect(Object.keys(response).sort()).toEqual(["beats", "explanation", "narration_reason", "narration_source", "narration_status", "result"]);
    expect(response.narration_status).toBe("available");
    expect(response.beats.length).toBeGreaterThanOrEqual(5);
    expect(response.beats.length).toBeLessThanOrEqual(8);
    expect(response.result.outcome).toEqual({ kind: "favored", animal: "Hippopotamus" });
    const last = response.beats.at(-1)!;
    expect([last.action, last.animal]).toEqual(["finish", "Hippopotamus"]);
    // Both animals act, so both sides of the stage are seen to move.
    expect(new Set(response.beats.map((b) => b.animal))).toEqual(new Set(["Hippopotamus", "Lion"]));
  });

  it("says plainly that none of it is real", async () => {
    const response = await fixtureFight(input);
    expect(response.beats.every((b) => b.text.startsWith("Fixture"))).toBe(true);
    expect(response.result.factors.every((f) => /fixture/i.test(f.reason))).toBe(true);
    expect(FIXTURE_MARK).toMatch(/^ANIMOSITY_DEV_FIXTURE/);
  });

  it("calls a mirror match even, with nobody finishing it", async () => {
    const response = await fixtureFight({ ...input, animalB: "Hippopotamus" });
    expect(response.result.outcome.kind).toBe("even");
    expect(response.beats.at(-1)).toMatchObject({ action: "finish", animal: null });
  });
});
