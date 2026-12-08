import { describe, expect, it } from "vitest";
// The real engine and the real roster: this test only observes them, it never changes them.
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";
import { DAILY_BOUTS, DAILY_EPOCH } from "./daily";
import { ENVIRONMENTS, MODES } from "@/lib/arena";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const byName = new Map(roster.map((x) => [x.name, x]));
const pairKey = (e: { a: string; b: string }) => [e.a, e.b].sort().join("|");

describe("daily list: engine outcomes", () => {
  it("has at least 60 entries and a valid epoch date", () => {
    expect(DAILY_BOUTS.length).toBeGreaterThanOrEqual(60);
    expect(DAILY_EPOCH).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(new Date(`${DAILY_EPOCH}T00:00:00`).getTime())).toBe(false);
  });

  it("resolves every entry to favored or even through the real engine, never gated", () => {
    expect.hasAssertions();
    DAILY_BOUTS.forEach((e, i) => {
      const where = `#${i} ${e.a} vs ${e.b}, ${e.environment}, ${e.mode}`;
      const a = byName.get(e.a);
      const b = byName.get(e.b);
      expect(a, `${where}: ${e.a} is in traits.json`).toBeDefined();
      expect(b, `${where}: ${e.b} is in traits.json`).toBeDefined();
      const result = scoreMatchup(a!, b!, { environment: e.environment, mode: e.mode, encounter: "face_off" });
      expect(["favored", "even"], where).toContain(result.outcome.kind);
      // Size-gate or floor-decided results have no real fight to call.
      expect(result.deciding_factor, where).not.toBe("environmental_advantage");
      expect(result.advantage_score, where).not.toBeNull();
    });
  });
});

describe("daily list: curation", () => {
  it("never pits an animal against itself", () => {
    for (const e of DAILY_BOUTS) expect(e.a, `${e.a} vs ${e.b}`).not.toBe(e.b);
  });

  it("features every animal in the roster", () => {
    const seen = new Set(DAILY_BOUTS.flatMap((e) => [e.a, e.b]));
    for (const r of roster) expect(seen.has(r.name), r.name).toBe(true);
  });

  it("uses all three floors and both modes", () => {
    expect(new Set(DAILY_BOUTS.map((e) => e.environment))).toEqual(new Set(ENVIRONMENTS));
    expect(new Set(DAILY_BOUTS.map((e) => e.mode))).toEqual(new Set(MODES));
  });

  it("mixes clear favorites with too-close-to-call bouts", () => {
    const kinds = DAILY_BOUTS.map((e) =>
      scoreMatchup(byName.get(e.a)!, byName.get(e.b)!, { environment: e.environment, mode: e.mode, encounter: "face_off" }).outcome.kind);
    const even = kinds.filter((k) => k === "even").length;
    expect(even).toBeGreaterThanOrEqual(8);
    expect(kinds.filter((k) => k === "favored").length).toBeGreaterThanOrEqual(30);
  });

  it("repeats no matchup within 14 days, counting the wrap back to the start", () => {
    const n = DAILY_BOUTS.length;
    for (let i = 0; i < n; i++) {
      for (let d = 1; d <= 14; d++) {
        const j = (i + d) % n;
        if (j === i) continue;
        expect(pairKey(DAILY_BOUTS[i]!), `#${i} and #${j}`).not.toBe(pairKey(DAILY_BOUTS[j]!));
      }
    }
  });

  it("repeats no identical entry (pair, floor and rules) anywhere in the list", () => {
    const keys = DAILY_BOUTS.map((e) => `${pairKey(e)}|${e.environment}|${e.mode}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps blurbs free of digits, percentages and pronouncements of a winner", () => {
    for (const e of DAILY_BOUTS) {
      if (e.blurb === undefined) continue;
      expect(e.blurb.trim().length, `${e.a} vs ${e.b}`).toBeGreaterThan(0);
      expect(e.blurb, `${e.a} vs ${e.b}`).not.toMatch(/[0-9%]/);
      expect(e.blurb, `${e.a} vs ${e.b}`).not.toMatch(/\b(wins?|beats?|because|favou?red)\b/i);
    }
  });
});
