import type { Animal } from "@workspace/api-client-react";

export type BiteGap =
  | { kind: "missing"; animals: Animal[] }
  | { kind: "unknown_tier"; animals: Animal[] }
  | { kind: "different_tier" }
  | { kind: "other" };

export function tierNum(a: Animal): 1 | 2 | 3 | null {
  const t = a.field_sources.bite_force_n?.tier;
  return t === 1 || t === 2 || t === 3 ? t : null;
}

/** Why the two bite numbers are shown but not compared, from displayed source metadata. No re-scoring. */
export function biteGap(red: Animal, blue: Animal): BiteGap {
  const unusable = [red, blue].filter((a) => a.bite_force_n === null || !(a.bite_force_n > 0));
  if (unusable.length) return { kind: "missing", animals: unusable };
  const unknown = [red, blue].filter((a) => tierNum(a) === null);
  if (unknown.length) return { kind: "unknown_tier", animals: unknown };
  if (tierNum(red) !== tierNum(blue)) return { kind: "different_tier" };
  return { kind: "other" };
}
