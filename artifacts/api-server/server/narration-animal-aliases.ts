/**
 * Short forms narration uses for the roster animals ("the hippo", "the great white").
 *
 * The first five entries are the ones `narration-non-finish.ts` has always known. That file keeps its own private copy (it is
 * one of the pre-Phase-8 checks and is deliberately left byte for byte as it was), so a test reads its source and fails if this map
 * ever knows less than it does. Add new short forms here; the reserved-vocabulary check uses them to recognise "will beat the hippo".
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
  // Roster batch 1 (short forms approved by the owner on 2026-12-29).
  "Spotted hyena": ["hyena"],
  "Pantanal jaguar": ["jaguar"],
  "Gray wolf": ["wolf", "grey wolf"],
  "American plains bison": ["bison", "american bison", "plains bison"],
};

/** The name and every short form of an animal. */
export const namesAndAliases = (name: string): string[] => [name, ...(animalAliases[name] ?? [])];
