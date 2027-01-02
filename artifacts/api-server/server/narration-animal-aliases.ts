/**
 * Short forms narration uses for the roster animals ("the hippo", "the great white").
 *
 * The first five entries are the ones `narration-non-finish.ts` has always known. That file keeps its own private copy (it is
 * one of the pre-Phase-8 checks and is deliberately left byte for byte as it was), so a test reads its source and fails if this map
 * ever knows less than it does. Add new short forms here; the reserved-vocabulary check uses them to recognise "will beat the hippo",
 * and the wrong-winner checks on beats and the climax use them to recognise "The hippo wins." (see `withFullName`).
 */
export const animalAliases: Record<string, string[]> = {
  Lion: ["lioness"],
  "Grizzly bear": ["bear", "grizzly"],
  "Saltwater crocodile": ["crocodile", "croc", "saltwater croc", "saltie"],
  Gorilla: ["silverback", "ape"],
  Hippopotamus: ["hippo"],
  "Great white shark": ["shark", "great white"],
  Rhinoceros: ["rhino"],
  "Polar bear": ["bear"],
  "African bush elephant": ["bush elephant", "elephant"],
  Orca: ["killer whale", "whale"],
  "Komodo dragon": ["komodo", "dragon"],
};

/** The name and every short form of an animal. */
export const namesAndAliases = (name: string): string[] => [name, ...(animalAliases[name] ?? [])];

const escapeSpelling = (spelling: string) => spelling.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const normalise = (text: string) => text.replace(/\s+/g, " ").toLowerCase();

/**
 * Rewrites every mention of `name` by one of its short forms on the list ("the hippo") to its full name, so that a pattern built from
 * the full name ("Hippopotamus wins") recognises "The hippo wins." exactly as it recognises "The Hippopotamus wins.". Nothing else in
 * the clause changes. The list is read on each call, so a short form added to it is covered.
 *
 * Full names are never rewritten or normalised: the pattern that follows matches them exactly as it always has (so "Grizzly  bear"
 * with two spaces is still not "Grizzly bear"). They only take part in the search, to shield what is inside them. `rival` is the
 * other animal of the matchup. Both animals' spellings are searched together, longest first, so "the polar bear" is read as the
 * Polar bear's full name and left alone, never mistaken for the "bear" inside it. A short form both animals answer to ("bear") is
 * `name`'s as well as the rival's, and is rewritten: a claim whose subject is only that word is rejected whichever of the two
 * animals the outcome names (owner decision, 2026-12-29; METHODOLOGY.md). A short form only `rival` answers to is left as written.
 */
export function withFullName(clause: string, name: string, rival: string): string {
  const fullNames = new Set([name, rival].map(normalise));
  const shortForms = new Set((animalAliases[name] ?? []).map(normalise).filter(form => !fullNames.has(form)));
  const spellings = [...new Set([...namesAndAliases(name), ...(rival === name ? [] : namesAndAliases(rival))].map(normalise))]
    .sort((left, right) => right.length - left.length);
  const pattern = new RegExp(`(?<!\\w)(?:${spellings.map(escapeSpelling).join("|")})(?!\\w)`, "gi");
  return clause.replace(pattern, (found) => shortForms.has(normalise(found)) ? name : found);
}
