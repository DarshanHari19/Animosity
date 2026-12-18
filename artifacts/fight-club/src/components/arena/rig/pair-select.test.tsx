// Which pairs the heavy rig tests (sweeps and dense checks) look at: all of them, a narrowed few while working, or one CI shard.
import { describe, expect, it } from "vitest";
import { selectMirrors, selectPairs } from "./pair-select";
import { SPECIES } from "./rigs/registry";

type Pair = readonly [string, string];
const pairsOf = (names: readonly string[]): Pair[] => names.flatMap((a) => names.map((b) => [a, b] as const));
const ALL = pairsOf(SPECIES);
const key = (p: Pair) => `${p[0]}|${p[1]}`;

describe("selectPairs, with nothing set", () => {
  it("returns every pair, in order", () => {
    expect(selectPairs(ALL, {})).toEqual(ALL);
  });
});

describe("RIG_PAIRS, to check a few pairs while working", () => {
  it("takes one ordered pair", () => {
    expect(selectPairs(ALL, { RIG_PAIRS: "Lion|Tiger" })).toEqual([["Lion", "Tiger"]]);
  });

  it("takes every pair with an animal on one side, or on either", () => {
    const red = selectPairs(ALL, { RIG_PAIRS: "Lion|*" });
    expect(red).toHaveLength(SPECIES.length);
    expect(red.every(([a]) => a === "Lion")).toBe(true);
    const blue = selectPairs(ALL, { RIG_PAIRS: "*|Lion" });
    expect(blue.every(([, b]) => b === "Lion")).toBe(true);
    const either = selectPairs(ALL, { RIG_PAIRS: "Grizzly bear" });
    expect(either).toHaveLength(2 * SPECIES.length - 1);
    expect(either.every(([a, b]) => a === "Grizzly bear" || b === "Grizzly bear")).toBe(true);
  });

  it("joins entries with ; and keeps each pair once, in the full list's order", () => {
    const picked = selectPairs(ALL, { RIG_PAIRS: "Polar bear|Orca; Lion|Tiger ;Lion|*" });
    expect(new Set(picked.map(key)).size).toBe(picked.length);
    expect(picked.map(key)).toEqual(ALL.filter((p) => ["Polar bear|Orca", "Lion|Tiger"].includes(key(p)) || p[0] === "Lion").map(key));
  });

  it("fails loudly on CI", () => {
    expect(() => selectPairs(ALL, { RIG_PAIRS: "Lion|Tiger", CI: "true" })).toThrow(/CI/);
  });

  it("fails loudly when an entry matches no pair, naming it, or is empty", () => {
    expect(() => selectPairs(ALL, { RIG_PAIRS: "Lion|Tiger;Lyon|Tiger" })).toThrow(/Lyon\|Tiger/);
    expect(() => selectPairs(ALL, { RIG_PAIRS: "Dragon" })).toThrow(/Dragon/);
    expect(() => selectPairs(ALL, { RIG_PAIRS: "" })).toThrow(/RIG_PAIRS/);
    expect(() => selectPairs(ALL, { RIG_PAIRS: " ; " })).toThrow(/RIG_PAIRS/);
    // An entry that is fine in general but has no pair in the list this test reads.
    expect(() => selectPairs([["Lion", "Tiger"]], { RIG_PAIRS: "Orca" })).toThrow(/Orca/);
  });

  it("rejects an entry with more than one |, or an empty side, rather than quietly dropping part of it", () => {
    // "Lion|Tiger|Polar bear" once read as Lion|Tiger, and the polar bear was never looked at.
    for (const bad of ["Lion|Tiger|Polar bear", "Lion|Tiger;Lion|Tiger|Polar bear", "Lion||Tiger", "Lion|", "|Tiger", "|", "Lion|*|Tiger"]) {
      expect(() => selectPairs(ALL, { RIG_PAIRS: bad }), bad).toThrow(/RIG_PAIRS entry/);
    }
    // The error names the entry, and says what an entry looks like.
    expect(() => selectPairs(ALL, { RIG_PAIRS: "Lion|Tiger|Polar bear" })).toThrow(/"Lion\|Tiger\|Polar bear".*one \|/);
  });

  it("cannot be combined with a shard", () => {
    expect(() => selectPairs(ALL, { RIG_PAIRS: "Lion|Tiger", RIG_SHARD: "1/2" })).toThrow(/RIG_SHARD/);
  });
});

describe("RIG_SHARD, how CI splits the pairs", () => {
  // Today's roster, and twelve animals (the next size).
  const rosters = { [`the real roster (${SPECIES.length} animals)`]: SPECIES, "a synthetic roster (12 animals)": Array.from({ length: 12 }, (_, i) => `Animal ${i}`) };

  it("tests both rosters, under labels that cannot collide", () => {
    expect(Object.keys(rosters)).toHaveLength(2);
  });

  for (const [name, roster] of Object.entries(rosters)) {
    const all = pairsOf(roster);
    it(`gives, for ${name}, shards that together are the full list with no overlap, for every shard count to 16`, () => {
      for (let n = 1; n <= 16; n++) {
        const seen = new Map<string, number>();
        for (let k = 1; k <= n; k++) for (const p of selectPairs(all, { RIG_SHARD: `${k}/${n}` }, roster)) seen.set(key(p), (seen.get(key(p)) ?? 0) + 1);
        expect(seen.size, `${n} shards`).toBe(all.length);
        expect([...seen.values()].every((count) => count === 1), `${n} shards overlap`).toBe(true);
      }
    });

    it(`keeps, for ${name}, the shards even: no shard is more than a quarter over its fair share, for 2 to 8 shards`, () => {
      for (let n = 2; n <= 8; n++) {
        const sizes = Array.from({ length: n }, (_, k) => selectPairs(all, { RIG_SHARD: `${k + 1}/${n}` }, roster).length);
        expect(Math.max(...sizes), `${n} shards: ${sizes}`).toBeLessThanOrEqual(Math.ceil((all.length / n) * 1.25));
        expect(Math.min(...sizes), `${n} shards: ${sizes}`).toBeGreaterThan(0);
      }
    });
  }

  it("keeps the order of the full list inside a shard, and allows a shard on CI", () => {
    const shard = selectPairs(ALL, { RIG_SHARD: "2/4", CI: "true" });
    expect(shard.map(key)).toEqual(ALL.filter((p) => shard.some((q) => key(q) === key(p))).map(key));
  });

  it("fails loudly on a malformed or out-of-range shard", () => {
    for (const bad of ["", "0/4", "5/4", "1/0", "a/4", "1/b", "1.5/4", "2", "1/2/3", "-1/4"]) {
      expect(() => selectPairs(ALL, { RIG_SHARD: bad }), bad).toThrow(/RIG_SHARD/);
    }
  });

  it("fails loudly on an animal that is not in the roster", () => {
    expect(() => selectPairs([["Lion", "Dragon"]], { RIG_SHARD: "1/2" })).toThrow(/Dragon/);
  });
});

describe("selectMirrors, the same-species matches among a shard's pairs", () => {
  const rosters = { [`the real roster (${SPECIES.length} animals)`]: SPECIES, "a synthetic roster (12 animals)": Array.from({ length: 12 }, (_, i) => `Animal ${i}`) };

  it("is every animal with nothing set, and narrows to the mirror pairs RIG_PAIRS names", () => {
    expect(selectMirrors(SPECIES, {})).toEqual(SPECIES);
    expect(selectMirrors(SPECIES, { RIG_PAIRS: "Lion" })).toEqual(["Lion"]);
    expect(selectMirrors(SPECIES, { RIG_PAIRS: "Lion|Lion;Orca|Lion" })).toEqual(["Lion"]);
    expect(selectMirrors(SPECIES, { RIG_PAIRS: "Lion|Tiger" })).toEqual([]);
  });

  for (const [name, roster] of Object.entries(rosters)) {
    it(`gives each of ${name} to exactly one shard, for every shard count to 16`, () => {
      for (let n = 1; n <= 16; n++) {
        const seen = new Map<string, number>();
        for (let k = 1; k <= n; k++) for (const animal of selectMirrors(roster, { RIG_SHARD: `${k}/${n}` }, roster)) seen.set(animal, (seen.get(animal) ?? 0) + 1);
        expect([...seen.keys()].sort(), `${n} shards`).toEqual([...roster].sort());
        expect([...seen.values()].every((count) => count === 1), `${n} shards overlap`).toBe(true);
      }
    });
  }

  it("is the mirror pairs of selectPairs and nothing else: the same shard that looks at a pair looks at its mirror case", () => {
    const all = pairsOf(SPECIES);
    for (let k = 1; k <= 12; k++) {
      const env = { RIG_SHARD: `${k}/12` };
      expect(selectMirrors(SPECIES, env)).toEqual(selectPairs(all, env).filter(([a, b]) => a === b).map(([a]) => a));
    }
  });
});
