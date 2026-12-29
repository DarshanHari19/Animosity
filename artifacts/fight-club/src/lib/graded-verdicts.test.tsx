import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Animal, FightResponse, MatchupResult } from "@workspace/api-client-react";
// The real engine and roster: these tests only observe them, they never change them.
import { scoreMatchup } from "../../../api-server/server/engine";
import traits from "../../../api-server/server/traits.json";
import { MatchupResultCard } from "@/components/matchup-result";
import { VerdictStage } from "@/components/arena/verdict-stage";
import HowItWorks from "@/pages/how-it-works";
import { responseFixture } from "@/test/fixtures";
import { ENVIRONMENTS, MODES, outcomeTitle, splitFinish, type Selection } from "./arena";
import { boutPosterCopy, dailyPosterCopy, engineSentence } from "./poster-copy";

// Phase 8 of docs/ARENA_SHOW_PLAN.md: scored verdicts say narrowly favored / favored / clearly favored,
// from |advantage_score| at 0.50 / 1.20 / 2.40. The engine's outcome and winner are never recomputed here.
type EngineAnimal = Parameters<typeof scoreMatchup>[0];
const roster = traits as unknown as EngineAnimal[];
const find = (name: string) => roster.find((x) => x.name === name)!;
const asAnimal = (a: EngineAnimal) => a as unknown as Animal;

const scored = (animal: string, advantage_score: number | null, deciding_factor: MatchupResult["deciding_factor"] = "fighting_ability"): MatchupResult => ({
  outcome: { kind: "favored", animal }, deciding_factor, advantage_score, evidence_quality: "mixed", encounter_label: "hypothetical",
  factors: advantage_score === null ? [] : [{ name: "Size", value: advantage_score, reason: `${animal} outweighs the other about 2 to 1.` }],
});

describe("outcomeTitle grades a scored favorite", () => {
  const edges: [number, string][] = [
    [0.5, "narrowly favored"], [0.5000001, "narrowly favored"], [1.1999999, "narrowly favored"],
    [1.2, "favored"], [1.2000001, "favored"], [2.3999999, "favored"],
    [2.4, "clearly favored"], [2.4000001, "clearly favored"], [6.0051, "clearly favored"],
  ];
  it("changes at 0.50, 1.20 and 2.40 of the absolute score, in either corner order", () => {
    for (const [score, phrase] of edges) {
      expect(outcomeTitle(scored("Orca", score)), `+${score}`).toBe(`Orca ${phrase}`);
      expect(outcomeTitle(scored("Orca", -score)), `-${score}`).toBe(`Orca ${phrase}`);
    }
  });

  it("leaves a terrain-gated favorite, an unscored one and every other outcome alone", () => {
    expect(outcomeTitle(scored("Lion", null, "environmental_advantage"))).toBe("Lion favored");
    expect(outcomeTitle(scored("Lion", 3, "environmental_advantage"))).toBe("Lion favored");
    expect(outcomeTitle(scored("Lion", null))).toBe("Lion favored");
    const other = (outcome: MatchupResult["outcome"]): MatchupResult => ({ ...scored("Lion", 3), outcome });
    expect(outcomeTitle(other({ kind: "even" }))).toBe("Too close to call");
    expect(outcomeTitle(other({ kind: "indeterminate" }))).toBe("Indeterminate");
    expect(outcomeTitle(other({ kind: "no_contest" }))).toBe("No contest");
    expect(outcomeTitle(other({ kind: "no_engagement", animals: ["Gorilla"] }))).toBe("No fight: Gorilla backs off");
    expect(outcomeTitle(other({ kind: "no_engagement", animals: ["Lion", "Gorilla"] }))).toBe("No fight: both animals back off");
  });

  it("matches the real engine for every pair, floor and mode, so both corner orders read the same", () => {
    expect.hasAssertions();
    const seen = new Set<string>();
    for (const a of roster) for (const b of roster) for (const environment of ENVIRONMENTS) for (const mode of MODES) {
      const result = scoreMatchup(a, b, { environment, mode, encounter: "face_off" }) as unknown as MatchupResult;
      const title = outcomeTitle(result);
      if (result.outcome.kind !== "favored") continue;
      const size = Math.abs(result.advantage_score ?? 0);
      const phrase = result.deciding_factor === "environmental_advantage" ? "favored"
        : size >= 2.4 ? "clearly favored" : size >= 1.2 ? "favored" : "narrowly favored";
      expect(title, `${a.name} vs ${b.name} ${environment} ${mode}`).toBe(`${result.outcome.animal} ${phrase}`);
      seen.add(phrase);
    }
    expect([...seen].sort()).toEqual(["clearly favored", "favored", "narrowly favored"]);
  });
});

describe("splitFinish recognises every verdict marker", () => {
  const climax = "The Orca drives the African bush elephant off as the African bush elephant retreats hurt.";
  const favored = { kind: "favored", animal: "Orca" } as const;
  it("splits the climax from a narrowly favored, favored, clearly favored or legacy verdict", () => {
    for (const phrase of ["narrowly favored", "favored", "clearly favored"]) {
      const verdict = `The Orca is ${phrase}: the African bush elephant outweighs it about 1.2 to 1 (6000 kg vs 4860 kg).`;
      expect(splitFinish(`${climax} ${verdict}`, favored), phrase).toEqual({ climax, verdict });
    }
    // The legacy suffix is the same sentence as a plain "favored", and it still splits for a result that now grades higher.
    const legacy = "The Orca is favored: it outweighs the Lion about 2.8 to 1 (188 kg vs 66 kg).";
    expect(splitFinish(`${climax} ${legacy}`, favored)).toEqual({ climax, verdict: legacy });
  });

  it("keeps the verdict alone when the finish has no climax, and the whole text when no marker is present", () => {
    const verdict = "The Orca is clearly favored: it outweighs the Lion about 8.1 to 1 (1354 kg vs 168 kg).";
    expect(splitFinish(verdict, favored)).toEqual({ climax: null, verdict });
    expect(splitFinish(climax, favored)).toEqual({ climax, verdict: null });
    // A marker for the other animal is not this result's verdict.
    expect(splitFinish(`${climax} The Lion is clearly favored: x.`, favored)).toEqual({ climax: `${climax} The Lion is clearly favored: x.`, verdict: null });
  });

  it("still splits an even verdict", () => {
    const verdict = "Too close to call. Scored factors (body mass, comparable bite force, environment) don't separate these two.";
    expect(splitFinish(`Both break off. ${verdict}`, { kind: "even" })).toEqual({ climax: "Both break off.", verdict });
  });
});

describe("poster copy says the grade", () => {
  const sel: Selection = { a: "Hippopotamus", b: "Lion", environment: "shallow_water", mode: "forced_fight" };
  it("puts the graded phrase in the headline, the engine sentence, the alt text and the preview description", () => {
    const result = scoreMatchup(find("Hippopotamus"), find("Lion"), { environment: "shallow_water", mode: "forced_fight", encounter: "face_off" }) as unknown as MatchupResult;
    expect(result.advantage_score).toBeGreaterThan(2.4);
    const copy = boutPosterCopy(asAnimal(find("Hippopotamus")), asAnimal(find("Lion")), sel, result);
    expect(copy.headline).toBe("Hippopotamus clearly favored");
    expect(copy.detail).toMatch(/^Hippopotamus is clearly favored on the scored factors\. Hippopotamus outweighs /);
    expect(copy.alt).toContain("Hippopotamus clearly favored.");
    expect(copy.description).toMatch(/^Hippopotamus clearly favored\. Hippopotamus is clearly favored on the scored factors\./);
  });

  it("each grade appears in its sentence, and a terrain-gated poster keeps its plain wording", () => {
    const red = asAnimal(find("Hippopotamus")), blue = asAnimal(find("Lion"));
    for (const [score, phrase] of [[0.6, "narrowly favored"], [1.5, "favored"], [2.5, "clearly favored"]] as const) {
      expect(engineSentence(scored("Hippopotamus", score), red, blue, sel)).toMatch(new RegExp(`^Hippopotamus is ${phrase} on the scored factors\\.`));
    }
    const gated = scoreMatchup(find("Great white shark"), find("Lion"), { environment: "land", mode: "forced_fight", encounter: "face_off" }) as unknown as MatchupResult;
    const copy = boutPosterCopy(asAnimal(find("Great white shark")), blue, { ...sel, a: "Great white shark", environment: "land" }, gated);
    expect(copy.headline).toBe("Lion favored");
    expect(copy.detail).toBe("Lion is favored because the other animal can't function on land; Arena counts this environmental disadvantage.");
  });

  it("never states a probability, a threshold or a mass equivalent on any poster or share description", () => {
    expect.hasAssertions();
    for (const a of roster) for (const b of roster) for (const environment of ENVIRONMENTS) for (const mode of MODES) {
      const result = scoreMatchup(a, b, { environment, mode, encounter: "face_off" }) as unknown as MatchupResult;
      const copy = boutPosterCopy(asAnimal(a), asAnimal(b), { a: a.name, b: b.name, environment, mode }, result);
      const text = [copy.headline, copy.detail ?? "", copy.alt, copy.description].join(" ");
      expect(text, `${a.name} vs ${b.name}`).not.toMatch(/%|probab|chance|odds|threshold|doubling|times (?:heavier|the mass)|\bx mass|1\.54|2\.83/i);
    }
  });

  it("a daily poster stays spoiler-free: no grade word anywhere", () => {
    const copy = dailyPosterCopy(asAnimal(find("Lion")), asAnimal(find("Grizzly bear")), { a: "Lion", b: "Grizzly bear", environment: "land", mode: "forced_fight" });
    expect([copy.headline, copy.detail, copy.alt, copy.description].join(" ")).not.toMatch(/narrowly|clearly|favored/i);
  });
});

describe("MatchupResultCard title", () => {
  it.each([
    [0.9, "narrowly favored"], [-0.9, "narrowly favored"], [1.2, "favored"], [-2.399, "favored"], [2.4, "clearly favored"], [-3, "clearly favored"],
  ])("a scored favorite at %s reads 'Orca %s'", (score, phrase) => {
    render(<MatchupResultCard result={scored("Orca", score)} explanation={null} />);
    expect(screen.getByTestId("text-outcome")).toHaveTextContent(`Orca ${phrase}`);
    expect(screen.getByTestId("text-outcome").textContent).toBe(`Orca ${phrase}`);
  });

  it("keeps a terrain-gated favorite plain", () => {
    render(<MatchupResultCard result={scored("Orca", null, "environmental_advantage")} explanation="Terrain explanation." />);
    expect(screen.getByTestId("text-outcome").textContent).toBe("Orca favored");
  });
});

describe("the verdict page", () => {
  const sel: Selection = { a: "Orca", b: "African bush elephant", environment: "deep_water", mode: "forced_fight" };
  const red = asAnimal(find("Orca")), blue = asAnimal(find("African bush elephant"));
  const real = (a: string, b: string, environment: Selection["environment"]) =>
    scoreMatchup(find(a), find(b), { environment, mode: "forced_fight", encounter: "face_off" }) as unknown as MatchupResult;
  const unavailable = (result: MatchupResult): FightResponse => ({
    result, beats: [], explanation: null, narration_status: "unavailable", narration_reason: "INVALID_NARRATION", narration_source: "model",
  });
  const show = (response: FightResponse, selection = sel, left = red, right = blue) =>
    render(<VerdictStage sel={selection} red={left} blue={right} response={response} call={null} onSwap={() => undefined} onNew={() => undefined} />);

  it("titles a narrowly favored result and says so in the fallback sentence when narration is unavailable", () => {
    const result = real("Orca", "African bush elephant", "deep_water");
    expect(result.advantage_score).toBeGreaterThan(0.5);
    expect(result.advantage_score).toBeLessThan(1.2);
    show(unavailable(result));
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Orca narrowly favored");
    expect(screen.getByTestId("text-explanation").textContent).toMatch(/^Orca is narrowly favored on the scored factors\. /);
    expect(screen.getByTestId("text-narration-unavailable")).toBeInTheDocument();
  });

  it.each([
    ["Lion", "Komodo dragon", "land", "Lion favored", "Lion is favored on the scored factors."],
    ["Hippopotamus", "Gorilla", "land", "Hippopotamus clearly favored", "Hippopotamus is clearly favored on the scored factors."],
  ] as const)("grades %s vs %s (and the reverse corner order) the same", (x, y, floor, title, sentence) => {
    for (const [first, second] of [[x, y], [y, x]] as const) {
      const { unmount } = show(unavailable(real(first, second, floor)),
        { a: first, b: second, environment: floor, mode: "forced_fight" }, asAnimal(find(first)), asAnimal(find(second)));
      expect(screen.getByTestId("text-outcome").textContent, `${first} vs ${second}`).toBe(title);
      expect(screen.getByTestId("text-explanation").textContent).toContain(sentence);
      unmount();
    }
  });

  it("splits a graded server verdict from the narrated climax and shows it as the explanation", () => {
    const result = real("Hippopotamus", "Gorilla", "land");
    const climax = "The Hippopotamus drives the Gorilla off as the Gorilla retreats hurt.";
    const verdict = "The Hippopotamus is clearly favored: it outweighs the Gorilla about 8.1 to 1 (1354 kg vs 168 kg).";
    const base = responseFixture({ kind: "favored", animal: "Hippopotamus" });
    const response: FightResponse = {
      ...base, result,
      beats: base.beats.map((beat, i, all) => i === all.length - 1 ? { ...beat, animal: "Hippopotamus", text: `${climax} ${verdict}` } : beat),
    };
    show(response, { a: "Hippopotamus", b: "Gorilla", environment: "land", mode: "forced_fight" }, asAnimal(find("Hippopotamus")), asAnimal(find("Gorilla")));
    expect(screen.getByTestId("text-outcome").textContent).toBe("Hippopotamus clearly favored");
    expect(screen.getByTestId("text-explanation").textContent).toBe(verdict);
    expect(screen.getByTestId("text-climax").textContent).toBe(climax);
  });

  it("splits a legacy finish from a graded result, shows it under the current grade, and keeps the evidence sentence", () => {
    const result = real("Hippopotamus", "Gorilla", "land"); // clearly favored now
    const climax = "The Hippopotamus drives the Gorilla off as the Gorilla retreats hurt.";
    const evidence = "it outweighs the Gorilla about 8.1 to 1 (1354 kg vs 168 kg).";
    for (const legacy of ["is favored", "is narrowly favored"]) {
      const base = responseFixture({ kind: "favored", animal: "Hippopotamus" });
      const response: FightResponse = {
        ...base, result,
        beats: base.beats.map((beat, i, all) => i === all.length - 1 ? { ...beat, animal: "Hippopotamus", text: `${climax} The Hippopotamus ${legacy}: ${evidence}` } : beat),
      };
      const { unmount } = show(response, { a: "Hippopotamus", b: "Gorilla", environment: "land", mode: "forced_fight" }, asAnimal(find("Hippopotamus")), asAnimal(find("Gorilla")));
      expect(screen.getByTestId("text-climax").textContent, legacy).toBe(climax);
      // The headline says "clearly favored", so the explanation under it must not say anything else.
      expect(screen.getByTestId("text-outcome").textContent).toBe("Hippopotamus clearly favored");
      expect(screen.getByTestId("text-explanation").textContent, legacy).toBe(`The Hippopotamus is clearly favored: ${evidence}`);
      unmount();
    }
  });

  it("keeps a terrain-gated verdict plain and uses the API's terrain explanation", () => {
    const result = real("Great white shark", "Lion", "land");
    const explanation = "Lion is favored because the other animal can't function on land; Arena counts this environmental disadvantage.";
    show({ result, beats: [], explanation, narration_status: "unavailable", narration_reason: "NARRATION_FAILED", narration_source: "model" },
      { a: "Great white shark", b: "Lion", environment: "land", mode: "forced_fight" }, asAnimal(find("Great white shark")), asAnimal(find("Lion")));
    expect(screen.getByTestId("text-outcome").textContent).toBe("Lion favored");
    expect(screen.getByTestId("text-explanation").textContent).toBe(explanation);
  });

  it("names a long animal in full in the title", () => {
    const result = real("African bush elephant", "Komodo dragon", "land");
    expect(result.advantage_score).toBeGreaterThan(2.4);
    show(unavailable(result), { a: "African bush elephant", b: "Komodo dragon", environment: "land", mode: "forced_fight" },
      asAnimal(find("African bush elephant")), asAnimal(find("Komodo dragon")));
    expect(screen.getByTestId("text-outcome").textContent).toBe("African bush elephant clearly favored");
  });
});

describe("How it works explains the grades", () => {
  it("lists the three labels with their score bands and size-only equivalents, and says it is not a probability", () => {
    render(<HowItWorks />);
    const section = screen.getByTestId("section-grades");
    const text = section.textContent!;
    for (const phrase of ["narrowly favored", "favored", "clearly favored"]) expect(text.toLowerCase()).toContain(phrase);
    // The bands are half-open, and the score is the final unrounded one, in absolute value.
    expect(text).toMatch(/0\.5 to under 1\.2/);
    expect(text).toMatch(/1\.2 to under 2\.4/);
    expect(text).toMatch(/2\.4 or more/);
    expect(text).toMatch(/unrounded/i);
    expect(text).toMatch(/absolute|size of the/i);
    // Size-only equivalents belong here and in METHODOLOGY, nowhere else.
    expect(text).toMatch(/1\.54 times as heavy/);
    expect(text).toMatch(/2\.83 times as heavy/);
    expect(text).toMatch(/8 times as heavy/);
    expect(text).not.toMatch(/heavier/i);
    expect(text).toMatch(/not a (?:win )?probability/i);
    expect(text).toMatch(/too close to call/i);
  });

  it("says plain 'favored' also covers an Arena win decided by terrain, and what the other modes do instead", () => {
    render(<HowItWorks />);
    const text = screen.getByTestId("section-grades").textContent!;
    expect(text).toMatch(/Arena win decided by terrain/);
    expect(text).toMatch(/exactly one animal can't function/);
    // In the wild mode there is no contest, and if neither animal can function the result is indeterminate.
    expect(text).toMatch(/In the wild[^.]*no contest/i);
    expect(text).toMatch(/neither[^.]*indeterminate/i);
  });
});
