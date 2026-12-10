import type { Beat, Factor, MatchupResult } from "@workspace/api-client-react";
import { formatNumber, isScored } from "./arena";
import { edgeAt, edgeLean, orderFactors, type Lean } from "./edge-meter";

/**
 * Ring-announcer lines. Pure templates over the animal's own data (docs/VOICE.md): framing only,
 * no reasons, no percentages, no number that isn't in the data. A missing or non-positive mass
 * (or one that would round to "0") gets a line without a weight.
 */
export function cornerLine(side: "red" | "blue", animal: { name: string; mass_kg: number }): string {
  const corner = `In the ${side} corner,`;
  const kg = Number.isFinite(animal.mass_kg) && animal.mass_kg > 0 ? formatNumber(animal.mass_kg) : "0";
  return kg === "0"
    ? `${corner} the ${animal.name}!`
    : `${corner} weighing in at ${kg} kg, the ${animal.name}!`;
}

// ---------- Ring calls: the free announcer (no model, no randomness) ----------

/**
 * `bell` covers both the opening call and the closing "too close to call" call; `intro` names the two
 * corners on the first quiet beats.
 */
export type CallEvent = "intro" | "factor" | "swing" | "knockdown" | "bell";
export type RingCall = { event: CallEvent; text: string };

/** Family words come only from the engine's exact factor names (engine.ts), never from free text. */
const FAMILY: Record<string, string> = { Size: "size", "Bite force": "bite", Environment: "floor" };
const GENERIC_FAMILY = "another factor";

// Every template is 6 words or fewer (an animal name counts as one). No numbers, no reasons the
// engine didn't score, no gore. Tokens: {fam} {Fam} {side} {Side} {N} (the favored animal), {red} {blue}.
const POOLS = {
  "bell-open": ["Seconds out! Fight night!", "And we're underway!", "Bell's rung! Here we go!", "It's fight night!", "Fight night! Let's go!"],
  "bell-close": ["Final bell! Too close to call!", "Too close to call, folks!", "The bell sounds! Too close!", "Nothing between them! Final bell!", "All even at the bell!"],
  "intro-red": ["Red corner: {red}!", "In red, {red}!", "{red}, in the red corner!", "Representing red, {red}!", "Fighting out of red, {red}!"],
  "intro-blue": ["Blue corner: {blue}!", "In blue, {blue}!", "{blue}, in the blue corner!", "Representing blue, {blue}!", "Fighting out of blue, {blue}!"],
  "factor-sided": [
    "{Fam} tells! Edge to {side}!", "{Fam} counts! {Side} edges ahead!", "{Fam} matters! {Side} leads!",
    "{Fam} lands! {Side} pulls ahead!", "Edge to {side}! {Fam} shows!", "{Fam} adds up! {Side} leads!",
  ],
  "factor-still": [
    "{Fam} answers! {Side} still leads!", "{Fam} pushes back! {Side} leads!", "{Fam} cuts in! {Side} holds!",
    "{Fam} chips away! {Side} leads!", "{Fam} closes in! {Side} leads!", "Not over! {Side} still leads!",
  ],
  "factor-tight": [
    "{Fam} tells! Still too close!", "{Fam} counts! Nothing in it!", "{Fam} lands! Still tight!",
    "{Fam} matters! Still level!", "{Fam} shows! Neither pulls clear!", "{Fam} registers! All square!",
  ],
  "swing-side": [
    "Momentum swings to {side}!", "{Side} takes the lead!", "Edge to {side}! Momentum shift!",
    "And {side} moves ahead!", "The tide turns! {Side} leads!", "{Side} surges in front!",
  ],
  "swing-even": ["Back to level!", "All square again!", "Neck and neck!", "The gap closes! Level again!", "Nothing in it now!", "Back in the balance!"],
  knockdown: [
    "Knockdown! {N} is favored!", "{N} stands tall! Knockdown!", "Bout's over! {N} favored!",
    "That's the call! {N} favored!", "Knockdown! The card says {N}!", "Lights out! {N} favored!",
  ],
} as const;
type PoolId = keyof typeof POOLS;

/** FNV-1a: a small, stable string hash. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export type RingCallArgs = {
  red: string; blue: string; environment: string;
  beats: readonly Beat[]; factors: readonly Factor[]; outcome: MatchupResult["outcome"];
  beatIndex: number;
};

type Vars = Partial<Record<string, string>>;
type Slot = { event: CallEvent; pool: PoolId; vars: Vars };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sideOf = (lean: Lean) => (lean === "blue" ? "blue" : "red");

/** Which call (if any) each beat gets. One slot per beat, by priority: finish, factor or swing, bell, intro. */
function planSlots({ red, blue, beats, factors, outcome }: RingCallArgs): (Slot | null)[] {
  const n = beats.length;
  const ordered = orderFactors(factors);
  const mirror = red === blue;
  let prev: Lean = "even";
  return beats.map((beat, b) => {
    const edge = edgeAt(factors, n, b);
    const lean = edgeLean(edge.sum);
    const changed = lean !== prev;
    prev = lean;

    if (b === n - 1 && beat.action === "finish") {
      if (outcome.kind === "favored" && !mirror && (outcome.animal === red || outcome.animal === blue)) {
        return { event: "knockdown", pool: "knockdown", vars: { N: outcome.animal } };
      }
      if (outcome.kind === "even") return { event: "bell", pool: "bell-close", vars: {} };
    }

    // The last landing factor that moves the meter on this beat (the meter caption shows the same ones).
    const movers = edge.landed.map((i) => ordered[i]!).filter((f) => isScored(f) && f.value !== 0);
    const mover = movers.at(-1);
    if (mover) {
      const fam = FAMILY[mover.name] ?? GENERIC_FAMILY;
      const vars = { fam, Fam: cap(fam), side: sideOf(lean), Side: cap(sideOf(lean)) };
      if (changed) return lean === "even" ? { event: "swing", pool: "swing-even", vars } : { event: "swing", pool: "swing-side", vars };
      if (lean === "even") return { event: "factor", pool: "factor-tight", vars };
      const factorSide: Lean = mover.value > 0 ? "red" : "blue";
      return { event: "factor", pool: factorSide === lean ? "factor-sided" : "factor-still", vars };
    }

    if (b === 0) return { event: "bell", pool: "bell-open", vars: {} };
    if (b === 1 && n > 2) return { event: "intro", pool: "intro-red", vars: { red } };
    if (b === 2 && n > 3) return { event: "intro", pool: "intro-blue", vars: { blue } };
    return null;
  });
}

const fill = (tpl: string, vars: Vars) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");

/**
 * The ring announcer's call for one beat, or null when the beat has no event. A pure function of the
 * bout: the template comes from a seeded hash of the sorted pair, the floor, the pool and its occurrence
 * index, so a replay or a step back gives the same call. No template repeats within a bout (and a pool
 * that runs out never repeats the one before it). Calls are keyed to events, never to beat text.
 */
export function ringCall(args: RingCallArgs): RingCall | null {
  const { beatIndex } = args;
  if (!Number.isInteger(beatIndex) || beatIndex < 0 || beatIndex >= args.beats.length) return null;
  const slots = planSlots(args);
  const seed = [...[args.red, args.blue].sort(), args.environment].join("|");
  const used = new Map<PoolId, number[]>();
  for (let b = 0; b <= beatIndex; b++) {
    const slot = slots[b];
    if (!slot) continue;
    const pool = POOLS[slot.pool];
    const taken = used.get(slot.pool) ?? [];
    // Pool exhausted: start a fresh round, but never reuse the template just before.
    if (taken.length >= pool.length) taken.splice(0, taken.length - 1);
    let pick = hash(`${seed}|${slot.pool}|${taken.length}`) % pool.length;
    while (taken.includes(pick)) pick = (pick + 1) % pool.length;
    taken.push(pick);
    used.set(slot.pool, taken);
    if (b === beatIndex) return { event: slot.event, text: fill(pool[pick]!, slot.vars) };
  }
  return null;
}
