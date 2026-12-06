import type { Animal, MatchupResult } from "@workspace/api-client-react";
import { findFactor, isScored, TERRAINS, type Selection } from "@/lib/arena";
import { biteGap } from "@/lib/bite-gap";

export type Explanation = { key: "reluctant" | "bites" | "size-gate"; text: string };

const names = (list: Animal[]) => list.map((a) => a.name).join(" and ");

/**
 * One-line plain explanations for results that can look like bugs. UI copy only: these never
 * change or restate the outcome, are never appended to the engine's sentence and never go to
 * the narrator. They read the response and the two animals; they do not score anything.
 */
export function explain(result: MatchupResult, sel: Selection, red: Animal, blue: Animal): Explanation[] {
  const lines: Explanation[] = [];
  const { outcome } = result;
  const fought = (outcome.kind === "favored" || outcome.kind === "even") && result.advantage_score !== null;

  // a) In the wild, a reluctant animal still fought because its opponent is aggressive.
  if (sel.mode === "realistic" && fought) {
    for (const [self, other] of [[red, blue], [blue, red]] as const) {
      const avoids = self.temperament === "avoids";
      if ((avoids || self.fighting_style === "bluff") && other.temperament === "aggressive") {
        lines.push({
          key: "reluctant",
          text: `The ${self.name} usually ${avoids ? "avoids fights" : "bluffs instead of fighting"}, but the ${other.name} is aggressive, so it can't back off.`,
        });
      }
    }
  }

  // b) Bites are shown but the engine did not compare them.
  const bite = findFactor(result, "Bite force");
  if (bite && !isScored(bite)) {
    const gap = biteGap(red, blue);
    const why = gap.kind === "missing" ? `there is no usable bite force value for ${names(gap.animals)}`
      : gap.kind === "unknown_tier" ? `the study type behind ${names(gap.animals)}'s number isn't known`
        : gap.kind === "different_tier" ? "the two numbers come from different kinds of study"
          : "the numbers were measured at different teeth, or the tooth is unknown";
    lines.push({ key: "bites", text: `Bites not compared: ${why}.` });
  }

  // c) An environment gate decided the bout before size was weighed (Arena only).
  if (sel.mode === "forced_fight" && outcome.kind === "favored" && result.deciding_factor === "environmental_advantage") {
    const cannot = [red, blue].filter((a) => a.environments[sel.environment] === "cannot");
    if (cannot.length) {
      lines.push({
        key: "size-gate",
        text: `Size wasn't weighed: the ${names(cannot)} can't fight ${TERRAINS[sel.environment].short.toLowerCase()}, so the bout was settled first.`,
      });
    }
  }
  return lines;
}
