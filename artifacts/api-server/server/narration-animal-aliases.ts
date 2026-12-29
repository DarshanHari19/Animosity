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
 * Rewrites every mention of `name` in `clause`, by its full name or by any short form on the list, to its full name, so that a pattern
 * built from the full name ("Hippopotamus wins") recognises "The hippo wins." exactly as it recognises "The Hippopotamus wins.". Nothing
 * else in the clause changes. Read from the alias list on each call, so a short form added to the list is covered.
 *
 * `rival` is the other animal of the matchup. Both animals' spellings are searched together, longest first, so "the polar bear" is the
 * Polar bear, never the "bear" inside it that the Grizzly bear also answers to. A spelling both animals answer to ("bear") is the
 * animal only when `sharedIsName` is true (an even outcome, where either could be the one named). Otherwise it is left as written,
 * because it may be the other animal, the one the outcome names, and a correct winner must not be rejected for it.
 */
export function withFullName(clause: string, name: string, rival: string, sharedIsName: boolean): string {
  const own = new Set(namesAndAliases(name).map(normalise));
  const others = new Set(rival === name ? [] : namesAndAliases(rival).map(normalise));
  const spellings = [...new Set([...own, ...others])].sort((left, right) => right.length - left.length);
  const pattern = new RegExp(`(?<!\\w)(?:${spellings.map(escapeSpelling).join("|")})(?!\\w)`, "gi");
  return clause.replace(pattern, (found) => {
    const spelling = normalise(found);
    return own.has(spelling) && (sharedIsName || !others.has(spelling)) ? name : found;
  });
}
