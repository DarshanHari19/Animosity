import { describe, expect, it } from "vitest";
import type { Beat } from "@workspace/api-client-react";
// The real engine and the real roster: this test only observes them, it never changes them.
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";
import { ringCall, type RingCall } from "./announcer";
import { edgeAt, edgeLean, orderFactors } from "./edge-meter";
import { ENVIRONMENTS, MODES, isScored } from "./arena";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const names = roster.map((a) => a.name);

const ACTIONS: Beat["action"][] = ["approach", "charge", "bite", "dodge", "grapple", "retreat", "bite", "charge"];
function beatsFor(count: number, a: string, b: string, finishAnimal: string | null): Beat[] {
  return Array.from({ length: count }, (_, i) => i === count - 1
    ? { action: "finish", animal: finishAnimal, text: "Settled.", facts_used: ["x"] }
    : { action: ACTIONS[i % ACTIONS.length]!, animal: i % 2 ? b : a, text: `Beat ${i}.`, facts_used: ["x"] });
}

const BANNED = /\d|%|\b(blood|bleed\w*|wound\w*|gore|kill\w*|dead|die|dies|death)\b|\b(speed|fast|faster|teeth|claws?|strength|strong|smart|experience)\b/i;
const strip = (t: string) => [...names].sort((x, y) => y.length - x.length).reduce((s, n) => s.replaceAll(n, "X"), t);

describe("ring calls never contradict the engine (every ordered pair, floor and mode)", () => {
  const seen = { knockdown: 0, factor: 0, swing: 0, closing: 0, none: 0, runs: 0 };

  it("keeps every call inside the rules, on the verdict's side and on the meter's lean", () => {
    for (const a of roster) for (const b of roster) for (const environment of ENVIRONMENTS) for (const mode of MODES) {
      expect.hasAssertions();
      const where = `${a.name} vs ${b.name}, ${environment}, ${mode}`;
      const result = scoreMatchup(a, b, { environment, mode, encounter: "face_off" });
      const { outcome, advantage_score: score } = result;
      const factors = score === null ? [] : result.factors;
      seen.runs += 1;

      for (const count of [3, 5, 8]) {
        const beats = beatsFor(count, a.name, b.name, outcome.kind === "favored" ? outcome.animal : null);
        const args = { red: a.name, blue: b.name, environment, beats, factors, outcome };
        const calls: (RingCall | null)[] = beats.map((_, beatIndex) => ringCall({ ...args, beatIndex }));
        // Determinism: a second pass is identical, and so is a step back to any earlier beat.
        expect(beats.map((_, beatIndex) => ringCall({ ...args, beatIndex })), where).toEqual(calls);
        expect(ringCall({ ...args, beatIndex: 1 }), where).toEqual(calls[1]);

        const used = new Set<string>();
        calls.forEach((c, i) => {
          if (!c) return;
          const w = `${where}, ${count} beats, beat ${i}: "${c.text}"`;
          expect(strip(c.text), w).not.toMatch(BANNED);
          expect(strip(c.text).trim().split(/\s+/).length, w).toBeLessThanOrEqual(6);
          expect(used.has(c.text), w).toBe(false);
          used.add(c.text);
          if (c.event === "knockdown") {
            expect(i, w).toBe(count - 1);
            expect(outcome.kind, w).toBe("favored");
            const favoredName = outcome.kind === "favored" ? outcome.animal : "";
            const other = favoredName === a.name ? b.name : a.name;
            expect(c.text, w).toContain(favoredName);
            if (other !== favoredName) expect(c.text, w).not.toContain(other);
            seen.knockdown += 1;
          } else if (c.event === "factor" || c.event === "swing") {
            // A side word must be the meter's own lean on that beat; a call with no side word means no lean to name.
            const lean = edgeLean(edgeAt(factors, count, i).sum);
            const text = strip(c.text);
            if (/\bred\b/i.test(text)) expect(lean, w).toBe("red");
            else if (/\bblue\b/i.test(text)) expect(lean, w).toBe("blue");
            else if (c.event === "swing") expect(lean, w).toBe("even");
            seen[c.event] += 1;
          } else if (c.event === "bell" && i > 0) {
            expect(outcome.kind, w).toBe("even");
            expect(i, w).toBe(count - 1);
            seen.closing += 1;
          }
          // Calls only exist where the engine scored something to call, or on the opening, intro and finish beats.
          if (c.event === "factor" || c.event === "swing") expect(score, w).not.toBeNull();
        });
        // Factor and swing calls sit exactly on the beats where a scoring factor lands (not the bell or finish beat),
        // a swing fires iff the lean changed since the previous beat, and a call from a sided pool names the meter's side.
        const ordered = orderFactors(factors);
        let prevLean = edgeLean(0);
        for (let i = 0; i < count; i++) {
          const edge = edgeAt(factors, count, i);
          const lean = edgeLean(edge.sum);
          const w = `${where}, ${count} beats, beat ${i}`;
          if (i > 0 && i < count - 1) {
            const scoring = edge.landed.some((k) => isScored(ordered[k]) && ordered[k]!.value !== 0);
            const c = calls[i];
            expect(c?.event === "factor" || c?.event === "swing", w).toBe(scoring);
            expect(c?.event === "swing", w).toBe(scoring && lean !== prevLean);
            if (!c) { prevLean = lean; continue; }
            if (scoring && lean !== "even") expect(c!.text.toLowerCase(), w).toContain(lean);
            if (scoring && lean === "even" && c!.event === "factor") expect(c.text, w).not.toMatch(/\b(red|blue)\b/i);
          }
          prevLean = lean;
        }
        // A favored verdict always ends on a knockdown naming the favored animal (except a mirror, which names nobody).
        if (outcome.kind === "favored" && a.name !== b.name && (outcome.animal === a.name || outcome.animal === b.name)) {
          expect(calls.at(-1)?.event, where).toBe("knockdown");
        } else expect(calls.at(-1)?.event, where).not.toBe("knockdown");
        if (calls.every((c) => c === null)) seen.none += 1;
      }
    }
  });

  it("covers exactly the three floors", () => {
    expect([...ENVIRONMENTS]).toEqual(["land", "shallow_water", "deep_water"]);
  });

  it("exercised every kind of call", () => {
    expect(seen.runs).toBe(roster.length ** 2 * ENVIRONMENTS.length * MODES.length);
    expect(seen.knockdown).toBeGreaterThan(0);
    expect(seen.factor).toBeGreaterThan(0);
    expect(seen.swing).toBeGreaterThan(0);
    expect(seen.closing).toBeGreaterThan(0);
  });
});
