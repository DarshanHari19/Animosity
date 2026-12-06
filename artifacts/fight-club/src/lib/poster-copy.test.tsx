import { describe, expect, it } from "vitest";
// The real engine and roster: this test only observes them, it never changes them.
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";
import type { Animal, MatchupResult } from "@workspace/api-client-react";
import { boutPosterCopy, dailyPosterCopy, engineSentence, type PosterCopy } from "./poster-copy";
import { ENVIRONMENTS, MODES, MODE_COPY, outcomeTitle, TERRAINS, type Selection } from "./arena";

type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const find = (name: string) => roster.find((x) => x.name === name)!;
const asAnimal = (a: EngineAnimal) => a as unknown as Animal;

function bout(a: string, b: string, floor: Selection["environment"], mode: Selection["mode"]) {
  const sel: Selection = { a, b, environment: floor, mode };
  const result = scoreMatchup(find(a), find(b), { environment: floor, mode, encounter: "face_off" }) as unknown as MatchupResult;
  return { sel, result, copy: boutPosterCopy(asAnimal(find(a)), asAnimal(find(b)), sel, result) };
}

function everyBout() {
  const out: ReturnType<typeof bout>[] = [];
  for (const a of roster) for (const b of roster) for (const e of ENVIRONMENTS) for (const m of MODES) out.push(bout(a.name, b.name, e, m));
  return out;
}

const allText = (c: PosterCopy) => [c.eyebrow, c.context, c.headline, c.detail ?? "", c.alt, c.description].join(" ");

describe("poster copy from the real engine", () => {
  it("uses the engine's headline wording for every pair, floor and ruleset", () => {
    expect.hasAssertions();
    for (const { result, copy, sel } of everyBout()) {
      expect(copy.headline, `${sel.a} vs ${sel.b} ${sel.environment} ${sel.mode}`).toBe(outcomeTitle(result.outcome));
    }
  });

  it("gives every bout a sentence, and the sentence reaches the copy unchanged (the API parity test lives in api-server/src)", () => {
    expect.hasAssertions();
    const seen = new Set<string>();
    for (const { result, sel, copy } of everyBout()) {
      seen.add(`${result.outcome.kind}/${result.deciding_factor}`);
      const sentence = engineSentence(result, asAnimal(find(sel.a)), asAnimal(find(sel.b)), sel);
      expect(sentence, `${sel.a} vs ${sel.b} ${sel.environment} ${sel.mode}`).toEqual(expect.any(String));
      expect(copy.detail).toBe(sentence);
    }
    for (const key of ["favored/fighting_ability", "favored/environmental_advantage", "even/null", "no_contest/null", "no_engagement/behavior", "indeterminate/null"]) {
      expect(seen, key).toContain(key);
    }
  });

  it("applies the API's own wording fix to a factor reason, as the API does before it answers", () => {
    const { result, sel } = bout("Hippopotamus", "Lion", "land", "forced_fight");
    const odd: MatchupResult = { ...result, factors: [{ name: "Size", value: 1, reason: "Hippopotamus outweighs Lion in land and shallow_water." }] };
    expect(engineSentence(odd, asAnimal(find("Hippopotamus")), asAnimal(find("Lion")), sel))
      .toBe("Hippopotamus is favored on the scored factors. Hippopotamus outweighs Lion on land and shallow water.");
  });

  it("differs between Arena and In the wild where the engine differs", () => {
    const arena = bout("Gorilla", "Komodo dragon", "land", "forced_fight");
    const wild = bout("Gorilla", "Komodo dragon", "land", "realistic");
    expect(arena.copy.headline).toBe(outcomeTitle(arena.result.outcome));
    expect(wild.copy.headline).toBe(outcomeTitle(wild.result.outcome));
    expect(arena.copy.context).toContain(MODE_COPY.forced_fight.rules);
    expect(wild.copy.context).toContain(MODE_COPY.realistic.rules);
    let differing = 0;
    for (const a of roster) for (const b of roster) for (const e of ENVIRONMENTS) {
      const x = bout(a.name, b.name, e, "forced_fight").copy, y = bout(a.name, b.name, e, "realistic").copy;
      if (x.headline !== y.headline || x.detail !== y.detail) differing += 1;
    }
    expect(differing).toBeGreaterThan(0);
  });

  it("carries no percentage and no number that is not in the engine sentence", () => {
    expect.hasAssertions();
    for (const { copy, sel } of everyBout()) {
      const text = allText(copy);
      expect(text, `${sel.a} vs ${sel.b}`).not.toContain("%");
      const sentenceDigits = new Set(copy.detail?.match(/\d[\d,.]*/g) ?? []);
      for (const run of text.match(/\d[\d,.]*/g) ?? []) expect(sentenceDigits.has(run), `${run} in ${sel.a} vs ${sel.b}`).toBe(true);
    }
  });

  it("describes the matchup and result in the alt text and description", () => {
    const { copy } = bout("Hippopotamus", "Lion", "land", "forced_fight");
    expect(copy.alt).toContain("Hippopotamus vs Lion");
    expect(copy.alt).toContain(TERRAINS.land.name);
    expect(copy.alt).toContain(copy.headline);
    expect(copy.description).toContain(copy.headline);
    expect(copy.eyebrow).toBe("THE JUDGES' CARD");
  });
});

describe("daily poster copy", () => {
  it("never carries a result: no headline from an outcome, no engine sentence, no favored wording", () => {
    expect.hasAssertions();
    for (const e of ENVIRONMENTS) for (const m of MODES) {
      const copy = dailyPosterCopy(asAnimal(find("Lion")), asAnimal(find("Grizzly bear")), { a: "Lion", b: "Grizzly bear", environment: e, mode: m });
      expect(copy.kind).toBe("daily");
      expect(copy.eyebrow).toBe("TODAY'S BOUT");
      expect(copy.headline).toBe("Make your call");
      const text = allText(copy);
      expect(text).not.toMatch(/favored|too close to call|no contest|indeterminate|outweighs|can't function|back off|backs off|\d|%/i);
      expect(copy.alt).toContain("Lion vs Grizzly bear");
      expect(copy.context).toBe(`${TERRAINS[e].name} · ${MODE_COPY[m].rules}`);
    }
  });
});
