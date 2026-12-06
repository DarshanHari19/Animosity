import type { Animal, MatchupResult } from "@workspace/api-client-react";
import { findFactor, MODE_COPY, outcomeTitle, TERRAINS, type Selection } from "@/lib/arena";

/**
 * Words for a share poster (docs/VOICE.md). Presentation only: nothing here scores anything. A bout
 * poster restates the engine's headline and its own one-line explanation; it never reads narration.
 * A daily poster is built without a result at all, so it cannot leak one.
 */
export type PosterAnimal = Pick<Animal, "name" | "primary_weapon" | "mass_kg" | "environments">;

export type PosterCopy = {
  kind: "bout" | "daily";
  eyebrow: string;
  /** Floor and rules, e.g. "Open Savannah · Arena rules". */
  context: string;
  headline: string;
  /** The engine's sentence on a bout poster, a prompt on a daily poster. */
  detail: string | null;
  alt: string;
  description: string;
};

/** Mirrors the API's `environmentPhrase` (server/wording.ts). */
const place = (environment: Selection["environment"]) =>
  environment === "land" ? "on land" : `in ${environment.replaceAll("_", " ")}`;

/**
 * The one-line engine explanation, matching the API's `explanation` for gated and floor-decided
 * results, and the verdict page's own line otherwise (verdict-stage.tsx).
 */
export function engineSentence(result: MatchupResult, red: PosterAnimal, blue: PosterAnimal, sel: Selection): string | null {
  const { outcome } = result;
  const where = place(sel.environment);
  switch (outcome.kind) {
    case "no_engagement":
      return outcome.animals.length === 2 ? "In the wild, both animals back off." : `In the wild, the ${outcome.animals[0]} backs off.`;
    case "indeterminate":
      return `Neither animal can function ${where}; no numerical factors were scored.`;
    case "no_contest": {
      const unable = [red, blue].filter((x) => x.environments[sel.environment] === "cannot");
      const names = `${unable.length === 1 ? "a " : ""}${unable.map((x) => x.name).join(" and ")}`;
      return `In the wild, ${names} can't function ${where}, so there's no fight.`;
    }
    case "even":
      return "Scored factors (body mass, comparable bite force, environment) don't separate these two.";
    case "favored": {
      if (result.deciding_factor === "environmental_advantage") {
        return `${outcome.animal} is favored because the other animal can't function ${where}; Arena counts this environmental disadvantage.`;
      }
      const size = findFactor(result, "Size");
      return `${outcome.animal} is favored on the scored factors.${size ? ` ${size.reason}` : ""}`;
    }
  }
}

const versus = (red: PosterAnimal, blue: PosterAnimal) => `${red.name} vs ${blue.name}`;
const context = (sel: Selection) => `${TERRAINS[sel.environment].name} · ${MODE_COPY[sel.mode].rules}`;

export function boutPosterCopy(red: PosterAnimal, blue: PosterAnimal, sel: Selection, result: MatchupResult): PosterCopy {
  const headline = outcomeTitle(result.outcome);
  const detail = engineSentence(result, red, blue, sel);
  const ctx = context(sel);
  return {
    kind: "bout",
    eyebrow: "THE JUDGES' CARD",
    context: ctx,
    headline,
    detail,
    alt: `Fight poster: ${versus(red, blue)}, ${ctx}. ${headline}.${detail ? ` ${detail}` : ""}`,
    description: `${headline}.${detail ? ` ${detail}` : ""}`,
  };
}

export function dailyPosterCopy(red: PosterAnimal, blue: PosterAnimal, sel: Selection): PosterCopy {
  const ctx = context(sel);
  const detail = "Pick a corner, or call it too close.";
  return {
    kind: "daily",
    eyebrow: "TODAY'S BOUT",
    context: ctx,
    headline: "Make your call",
    detail,
    alt: `Fight poster: today's bout, ${versus(red, blue)}, ${ctx}. Make your call.`,
    description: `Make your call on today's bout, ${versus(red, blue)}. ${detail}`,
  };
}
