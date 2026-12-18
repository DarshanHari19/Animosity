/**
 * Which pairs the heavy rig tests (the acceptance sweeps and the dense checks) look at. The default is all of them. Two
 * environment variables change it, and each fails loudly rather than quietly looking at nothing:
 *
 * - RIG_PAIRS, for checking a few pairs while working. Entries are joined with `;`: `Lion|Tiger` (that ordered pair),
 *   `Lion|*` (Lion in the red corner), `*|Lion` (in the blue), or just `Lion` (on either side). It is refused on CI, where
 *   everything must be looked at, and every entry must match at least one pair.
 * - RIG_SHARD, `k/n`, which is how CI splits the work over n jobs: shard k of n. Together the n shards are the full list, with
 *   no pair in two of them.
 */
import { SPECIES } from "./rigs/registry";

type Pair = readonly [string, string];
type Env = Readonly<Record<string, string | undefined>>;

function narrowed<T extends Pair>(pairs: readonly T[], text: string): T[] {
  const entries = text.split(";").map((entry) => entry.trim()).filter(Boolean);
  if (!entries.length) throw new Error("RIG_PAIRS is set but names no pair. Use e.g. RIG_PAIRS=\"Grizzly bear|Polar bear;Lion\".");
  const matchers = entries.map((entry) => {
    const parts = entry.split("|").map((part) => part.trim());
    // More than one | would have been read as its first two parts and the rest dropped without a word.
    if (parts.length > 2 || parts.some((part) => !part)) {
      throw new Error(`RIG_PAIRS entry "${entry}" is malformed: it has one | at most, with a name or * on each side (e.g. "Grizzly bear|Polar bear", "Lion|*"); join entries with ;.`);
    }
    const [a, b] = parts.length === 2 ? parts : [parts[0]!, undefined];
    const test = ([x, y]: Pair) => (b === undefined ? x === a || y === a : (a === "*" || x === a) && (b === "*" || y === b));
    return { entry, test };
  });
  for (const { entry, test } of matchers) {
    if (!pairs.some(test)) throw new Error(`RIG_PAIRS entry "${entry}" matches no pair. Names are exact, e.g. "Grizzly bear|Polar bear", "Lion|*", "*|Lion" or "Lion".`);
  }
  return pairs.filter((pair) => matchers.some(({ test }) => test(pair)));
}

function sharded<T extends Pair>(pairs: readonly T[], text: string, order: readonly string[]): T[] {
  const match = /^(\d+)\/(\d+)$/.exec(text);
  const [k, n] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  if (!match || k < 1 || n < 1 || k > n) throw new Error(`RIG_SHARD must be k/n with 1 <= k <= n, e.g. 2/4; it is "${text}".`);
  const place = (name: string) => {
    const at = order.indexOf(name);
    if (at < 0) throw new Error(`RIG_SHARD cannot place "${name}": it is not in the roster.`);
    return at;
  };
  // The two animals' places added, not the pair's place in the list: a count of shards that divides the roster size would
  // otherwise put every pair with the same second animal together, and the heavy animals can be anywhere.
  const mine = pairs.filter(([a, b]) => (place(a) + place(b)) % n === k - 1);
  if (!mine.length) throw new Error(`RIG_SHARD ${text} has no pair to look at: too many shards for ${pairs.length} pairs.`);
  return mine;
}

/** `pairs`, or the ones RIG_PAIRS or RIG_SHARD pick; `order` is the roster, which places each animal for a shard. */
export function selectPairs<T extends Pair>(pairs: readonly T[], env: Env = process.env, order: readonly string[] = SPECIES): T[] {
  const { RIG_PAIRS, RIG_SHARD } = env;
  if (RIG_PAIRS !== undefined && RIG_SHARD !== undefined) throw new Error("RIG_PAIRS and RIG_SHARD cannot be set together: one narrows a local run, the other splits a CI run.");
  if (RIG_PAIRS !== undefined) {
    if (env.CI) throw new Error("RIG_PAIRS narrows the run and is refused on CI (CI is set): there, every pair must be looked at.");
    return narrowed(pairs, RIG_PAIRS);
  }
  if (RIG_SHARD !== undefined) return sharded(pairs, RIG_SHARD, order);
  return [...pairs];
}

/**
 * The animals whose same-species match (`Lion|Lion`) is among the pairs `selectPairs` picks: the mirror cases of a heavy test, given
 * out by the same rule as every other pair, so that each is looked at by exactly one shard. A shard may have none.
 */
export function selectMirrors<S extends string>(species: readonly S[], env: Env = process.env, order: readonly string[] = SPECIES): S[] {
  const everyPair = species.flatMap((a) => species.map((b) => [a, b] as const));
  return selectPairs(everyPair, env, order).filter(([a, b]) => a === b).map(([a]) => a);
}
