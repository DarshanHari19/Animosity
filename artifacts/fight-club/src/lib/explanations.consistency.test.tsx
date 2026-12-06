import { describe, expect, it } from "vitest";
import type { Animal as ClientAnimal } from "@workspace/api-client-react";
// The real engine and the real roster: this test only observes them, it never changes them.
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";
import { explain } from "./explanations";
import { ENVIRONMENTS, MODES, findFactor, isScored, type Selection } from "./arena";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];

describe("explanations never contradict the engine (every ordered pair, floor and mode)", () => {
  const seen = { reluctant: 0, bites: 0, "size-gate": 0 };
  let runs = 0;
  const seenGaps = new Set<string>();

  it("holds for every ordered pair on every floor in both modes", () => {
    for (const a of roster) for (const b of roster) for (const environment of ENVIRONMENTS) for (const mode of MODES) {
      expect.hasAssertions();
      const where = `${a.name} vs ${b.name}, ${environment}, ${mode}`;
      const result = scoreMatchup(a, b, { environment, mode, encounter: "face_off" });
      const sel: Selection = { a: a.name, b: b.name, environment, mode };
      const lines = explain(result, sel, a as unknown as ClientAnimal, b as unknown as ClientAnimal);
      const keys = lines.map((l) => l.key);
      const { outcome } = result;
      runs += 1;
      for (const k of keys) seen[k] += 1;

      // (a) only when the bout was actually fought in the wild, never after a back-off.
      if (keys.includes("reluctant")) {
        expect(mode, where).toBe("realistic");
        expect(outcome.kind, where).not.toBe("no_engagement");
        expect(["favored", "even"], where).toContain(outcome.kind);
        expect(result.deciding_factor, where).not.toBe("environmental_advantage");
      }
      // Completeness: every fought in-the-wild bout with a reluctant animal facing an aggressive one is explained.
      const reluctantForced = [[a, b], [b, a]].some(([x, y]) =>
        (x!.temperament === "avoids" || x!.fighting_style === "bluff") && y!.temperament === "aggressive");
      const fought = (outcome.kind === "favored" || outcome.kind === "even") && result.advantage_score !== null;
      expect(keys.includes("reluctant"), where).toBe(mode === "realistic" && fought && reluctantForced);

      // (c) only for a gated favored outcome decided by the environment, in Arena rules.
      expect(keys.includes("size-gate"), where).toBe(
        mode === "forced_fight" && outcome.kind === "favored" && result.deciding_factor === "environmental_advantage",
      );
      if (keys.includes("size-gate")) expect(findFactor(result, "Size"), where).toBeUndefined();

      // (b) exactly when the engine's own bite factor says "Not compared".
      const bite = findFactor(result, "Bite force");
      expect(keys.includes("bites"), where).toBe(!!bite && !isScored(bite));

      // (b) the gap kind matches the roster data, derived here independently of the helper.
      if (bite && !isScored(bite)) {
        const text = lines.find((l) => l.key === "bites")!.text;
        const tierOf = (x: EngineAnimal) => x.field_sources.bite_force_n?.tier ?? null;
        const missing = [a, b].filter((x) => x.bite_force_n === null || !(x.bite_force_n > 0)).map((x) => x.name);
        const unknown = [a, b].filter((x) => ![1, 2, 3].includes(tierOf(x) as number)).map((x) => x.name);
        const expected = missing.length ? `there is no usable bite force value for ${missing.join(" and ")}`
          : unknown.length ? `the study type behind ${unknown.join(" and ")}'s number isn't known`
            : tierOf(a) !== tierOf(b) ? "the two numbers come from different source tiers"
              : "the numbers were measured at different teeth, or the tooth is unknown";
        expect(text, where).toBe(`Bites not compared: ${expected}.`);
        seenGaps.add(missing.length ? "missing" : unknown.length ? "unknown" : tierOf(a) !== tierOf(b) ? "different" : "other");
      }

      // Explanations never restate or alter the outcome.
      for (const l of lines) expect(l.text, where).not.toMatch(/favored|wins|loses|winner|\d|%/i);
    }
  });

  it("exercised every case at least once across the roster", () => {
    expect(runs).toBe(roster.length ** 2 * ENVIRONMENTS.length * MODES.length);
    expect(seen.reluctant).toBeGreaterThan(0);
    expect(seen.bites).toBeGreaterThan(0);
    // The real roster exercises missing and different-tier gaps; the other kinds are covered by unit tests.
    expect(seenGaps.has("missing")).toBe(true);
    expect(seenGaps.has("different")).toBe(true);
    expect(seen["size-gate"]).toBeGreaterThan(0);
  });
});
