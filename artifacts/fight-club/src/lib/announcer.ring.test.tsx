import { describe, expect, it } from "vitest";
import type { Beat, Factor, MatchupResult } from "@workspace/api-client-react";
import { ringCall } from "./announcer";
import { edgeAt, edgeLean, orderFactors, factorCaption } from "./edge-meter";
import { isScored } from "./arena";

type Outcome = MatchupResult["outcome"];
const RED = "Lion";
const BLUE = "Grizzly bear";
const FACTORS: Factor[] = [
  { name: "Size", value: 1.2, reason: "Lion outweighs the Grizzly bear." },
  { name: "Bite force", value: 0, reason: "Not compared: a value is missing." },
  { name: "Environment", value: -0.4, reason: "Lion is hampered." },
];
const actions: Beat["action"][] = ["approach", "charge", "bite", "dodge", "grapple", "retreat", "bite", "charge", "dodge"];
function boutBeats(n: number, finishAnimal: string | null): Beat[] {
  return Array.from({ length: n }, (_, i) => i === n - 1
    ? { action: "finish", animal: finishAnimal, text: "It is settled.", facts_used: ["x"] }
    : { action: actions[i % actions.length]!, animal: i % 2 ? BLUE : RED, text: `Fictional beat number ${i}.`, facts_used: ["x"] });
}
const favored = (animal: string): Outcome => ({ kind: "favored", animal });
type Opts = { red?: string; blue?: string; environment?: string; beats?: Beat[]; factors?: Factor[]; outcome?: Outcome };
function callsFor(o: Opts = {}) {
  const beats = o.beats ?? boutBeats(5, RED);
  const args = {
    red: o.red ?? RED, blue: o.blue ?? BLUE, environment: o.environment ?? "land", beats,
    factors: o.factors ?? FACTORS, outcome: o.outcome ?? favored(RED),
  };
  return beats.map((_, beatIndex) => ringCall({ ...args, beatIndex }));
}
const texts = (o?: Opts) => callsFor(o).flatMap((c) => (c ? [c.text] : []));

describe("ringCall: determinism and variety", () => {
  it("gives the same call for the same inputs, and stepping back returns the earlier call", () => {
    const first = callsFor();
    expect(callsFor()).toEqual(first);
    const args = { red: RED, blue: BLUE, environment: "land", beats: boutBeats(5, RED), factors: FACTORS, outcome: favored(RED) };
    for (let i = 4; i >= 0; i--) expect(ringCall({ ...args, beatIndex: i })).toEqual(first[i]);
  });
  it("reads differently for different matchups", () => {
    const pairs: [string, string][] = [["Lion", "Tiger"], ["Orca", "Gorilla"], ["Tiger", "Lion"], ["Polar bear", "Komodo dragon"], ["Rhinoceros", "Hippopotamus"], ["Great white shark", "Orca"]];
    const sets = new Set(pairs.map(([r, b]) => JSON.stringify(callsFor({ red: r, blue: b, outcome: favored(r) }).map((c) => c?.text.replaceAll(r, "R").replaceAll(b, "B")))));
    expect(sets.size).toBeGreaterThan(1);
  });
  it("seeds from the sorted pair, so the opening bell is the same whichever corner is red", () => {
    expect(callsFor({ red: "Lion", blue: "Tiger" })[0]).toEqual(callsFor({ red: "Tiger", blue: "Lion" })[0]);
  });
  it("never uses a template twice in one bout", () => {
    const rich: Factor[] = Array.from({ length: 6 }, (_, i) => ({ name: "Size", value: i % 2 ? -1.1 : 1.3, reason: "Scored." }));
    const t = texts({ beats: boutBeats(8, RED), factors: rich });
    expect(new Set(t).size).toBe(t.length);
  });
  it("never repeats the same call back to back even when a pool runs out", () => {
    const many: Factor[] = Array.from({ length: 14 }, (_, i) => ({ name: "Size", value: i % 2 ? -0.1 : 0.1 + 0.001 * i, reason: "Scored." }));
    const t = texts({ beats: boutBeats(15, RED), factors: many });
    for (let i = 1; i < t.length; i++) expect(t[i]).not.toBe(t[i - 1]);
  });
  it("gives at most one call per beat, and none on a beat with no event", () => {
    const c = callsFor({ beats: boutBeats(8, RED) });
    expect(c).toHaveLength(8);
    expect(c.some((x) => x === null)).toBe(true);
    const base = { red: RED, blue: BLUE, environment: "land", factors: FACTORS, outcome: favored(RED) };
    expect(ringCall({ ...base, beats: [], beatIndex: 0 })).toBeNull();
    expect(ringCall({ ...base, beats: boutBeats(5, RED), beatIndex: 99 })).toBeNull();
    expect(ringCall({ ...base, beats: boutBeats(5, RED), beatIndex: -1 })).toBeNull();
  });
});

describe("ringCall: events", () => {
  it("opens with the bell on the first beat", () => {
    expect(callsFor()[0]!.event).toBe("bell");
  });
  it("calls a factor only on the beats where a meter-moving factor lands, matching the meter's lean", () => {
    const beats = boutBeats(7, RED);
    const calls = callsFor({ beats });
    const ordered = orderFactors(FACTORS);
    let called = 0;
    for (let b = 0; b < beats.length - 1; b++) {
      const edge = edgeAt(FACTORS, beats.length, b);
      const landed = edge.landed.filter((i) => isScored(ordered[i]) && ordered[i]!.value !== 0);
      const c = calls[b];
      if (landed.length === 0) expect(["factor", "swing"], `beat ${b}`).not.toContain(c?.event);
      else {
        called += 1;
        expect(["factor", "swing"], `beat ${b}`).toContain(c?.event);
        const lean = edgeLean(edge.sum);
        if (/\bred\b/i.test(c!.text)) expect(lean).toBe("red");
        if (/\bblue\b/i.test(c!.text)) expect(lean).toBe("blue");
      }
    }
    expect(called).toBeGreaterThan(0);
  });
  it("uses the factor's family word from the engine's exact names, and a generic call for an unknown name", () => {
    // Two small factors over three beats land on beats 1 and 2 (inside the band, so no swing); the tested one gets the middle beat.
    const one = (name: string) => callsFor({ beats: boutBeats(3, RED), factors: [{ name, value: 0.2, reason: "Scored." }, { name: "Size", value: 0.1, reason: "Scored." }] })[1]?.text ?? "";
    expect(one("Size")).toMatch(/size/i);
    expect(one("Bite force")).toMatch(/bite/i);
    expect(one("Environment")).toMatch(/floor/i);
    expect(one("Mystery")).toMatch(/another factor/i);
    expect(one("Mystery")).not.toMatch(/size|bite|floor/i);
  });
  it("says nothing about a not-compared or level factor", () => {
    const flat: Factor[] = [
      { name: "Bite force", value: 0, reason: "Not compared: a value is missing." },
      { name: "Size", value: 0, reason: "Level." },
    ];
    const kinds = callsFor({ factors: flat, outcome: { kind: "even" } }).map((c) => c?.event);
    expect(kinds).not.toContain("factor");
    expect(kinds).not.toContain("swing");
  });
  it("calls a swing when the lean changes between beats, and a factor call when it does not", () => {
    const flips: Factor[] = [
      { name: "Size", value: 1, reason: "Scored." }, { name: "Bite force", value: -1.6, reason: "Scored." }, { name: "Environment", value: 0.2, reason: "Scored." },
    ];
    // Four beats, three factors: they land on beats 1, 2 and 3 (red, then blue, then even).
    const c = callsFor({ beats: boutBeats(4, null), factors: flips, outcome: { kind: "even" } });
    expect(c.slice(1, 3).map((x) => x?.event)).toEqual(["swing", "swing"]);
    const same: Factor[] = [{ name: "Size", value: 1, reason: "Scored." }, { name: "Bite force", value: 1, reason: "Scored." }, { name: "Environment", value: 1, reason: "Scored." }];
    const events = callsFor({ beats: boutBeats(5, RED), factors: same }).map((x) => x?.event);
    expect(events.filter((e) => e === "swing")).toHaveLength(1);
    expect(events).toContain("factor");
  });
  it("never claims an edge for a side the meter does not show", () => {
    const small: Factor[] = [{ name: "Size", value: 0.2, reason: "Scored." }, { name: "Environment", value: 0.1, reason: "Scored." }];
    const calls = callsFor({ beats: boutBeats(4, null), factors: small, outcome: { kind: "even" } });
    for (const c of calls) if (c && (c.event === "factor" || c.event === "swing")) expect(c.text).not.toMatch(/\b(red|blue)\b/i);
    expect(calls.some((c) => c?.event === "factor")).toBe(true);
  });
  it("names exactly the engine's favored animal in the knockdown", () => {
    const a = callsFor({ outcome: favored(RED), beats: boutBeats(5, RED) }).at(-1)!;
    expect(a.event).toBe("knockdown");
    expect(a.text).toContain(RED);
    expect(a.text).not.toContain(BLUE);
    const b = callsFor({ outcome: favored(BLUE), beats: boutBeats(5, BLUE) }).at(-1)!;
    expect(b.event).toBe("knockdown");
    expect(b.text).toContain(BLUE);
    expect(b.text).not.toContain(RED);
  });
  it.each([
    [{ kind: "no_engagement", animals: [RED, BLUE] }],
    [{ kind: "no_contest" }],
    [{ kind: "indeterminate" }],
  ] as unknown as [Outcome][])("gives no knockdown for %j", (o) => {
    const c = callsFor({ outcome: o, factors: [], beats: boutBeats(5, null) });
    expect(c.map((x) => x?.event)).not.toContain("knockdown");
    expect(c.at(-1)).toBeNull();
  });
  it("gives an even finish the too-close-to-call wording, not a knockdown", () => {
    const c = callsFor({ outcome: { kind: "even" }, beats: boutBeats(5, null), factors: [{ name: "Size", value: 0.1, reason: "Scored." }] });
    expect(c.at(-1)?.event).not.toBe("knockdown");
    expect(c.at(-1)?.text).toMatch(/too close to call/i);
  });
  it("gives a favored bout with no score a knockdown but no factor or swing calls", () => {
    const c = callsFor({ factors: [], outcome: favored(BLUE), beats: boutBeats(5, BLUE) });
    expect(c.at(-1)?.event).toBe("knockdown");
    const events = c.map((x) => x?.event);
    expect(events).not.toContain("factor");
    expect(events).not.toContain("swing");
  });
  it("gives no knockdown when the verdict names neither corner, or in a mirror match", () => {
    expect(callsFor({ outcome: favored("Tiger"), factors: [] }).at(-1)).toBeNull();
    expect(callsFor({ red: "Lion", blue: "Lion", outcome: favored("Lion"), factors: [] }).at(-1)).toBeNull();
  });
  it("never names a winner before the finish beat", () => {
    const c = callsFor({ beats: boutBeats(7, RED) });
    expect(c.slice(0, -1).map((x) => x?.event)).not.toContain("knockdown");
    for (const x of c.slice(0, -1)) if (x) expect(x.text).not.toMatch(/knockdown|favored|wins/i);
  });
});

describe("ringCall: copy rules", () => {
  const BANNED = /\d|%|\b(blood|bleed\w*|wound\w*|gore|kill\w*|dead|die|dies|death)\b|\b(speed|fast|faster|teeth|claws?|strength|strong|smart|experience)\b/i;
  const names = ["Lion", "Grizzly bear", "Tiger"];
  const strip = (t: string) => names.reduce((s, n) => s.replaceAll(n, "X"), t);
  const sample: Opts[] = [
    {}, { outcome: favored(BLUE), beats: boutBeats(5, BLUE) }, { outcome: { kind: "even" }, beats: boutBeats(5, null) },
    { factors: [], outcome: favored(RED) }, { beats: boutBeats(9, RED) }, { beats: boutBeats(1, RED) },
    { red: "Lion", blue: "Lion", outcome: { kind: "even" }, beats: boutBeats(5, null), factors: [] },
  ];
  it("is 6 words or fewer, with an animal name counting as one word", () => {
    for (const o of sample) for (const t of texts(o)) expect(strip(t).trim().split(/\s+/).length, t).toBeLessThanOrEqual(6);
  });
  it("uses no digit, percentage, gore word or unscored-reason word", () => {
    for (const o of sample) for (const t of texts(o)) expect(strip(t), t).not.toMatch(BANNED);
  });
  it("shares no 4-word run with the beat text and never equals the meter caption", () => {
    const lines = [
      "The Lion circles in and sizes up the Grizzly bear.", "The Grizzly bear surges forward across the sand.", "The Lion snaps at the flank of the Grizzly bear.",
      "The Grizzly bear twists clear of the next lunge.", "The Lion holds the edge over the Grizzly bear.",
    ];
    const beats: Beat[] = boutBeats(5, RED).map((b, i) => ({ ...b, text: lines[i]! }));
    const runs = (s: string) => { const w = s.toLowerCase().replace(/[^a-z ]/g, "").split(/\s+/); return new Set(w.slice(3).map((_, i) => w.slice(i, i + 4).join(" "))); };
    const ordered = orderFactors(FACTORS);
    callsFor({ beats }).forEach((c, b) => {
      if (!c) return;
      const beatRuns = runs(beats[b]!.text);
      for (const r of runs(c.text)) expect(beatRuns.has(r), `${c.text} vs ${beats[b]!.text}`).toBe(false);
      for (const i of edgeAt(FACTORS, beats.length, b).latest) expect(c.text).not.toBe(factorCaption(ordered[i]!, { red: RED, blue: BLUE, env: "land" }));
    });
  });
  it("says nothing about who acted or was hit in a mirror match", () => {
    const c = callsFor({ red: "Lion", blue: "Lion", outcome: { kind: "even" }, beats: boutBeats(5, null), factors: [] });
    for (const x of c) if (x) expect(x.text).not.toMatch(/\b(attacks?|strikes?|hits?|bites?|lands?|charges?|dodges?|swings?)\b/i);
    expect(c.at(-1)).not.toBeNull();
  });
});
