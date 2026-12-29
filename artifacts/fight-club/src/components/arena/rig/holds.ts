/**
 * Authored holds. One hold for each ordered pair of body types, not for each pair of animals: how the one holding
 * stands, how the one held braces, which point of the held each gripping anchor takes, and who is painted in
 * front. Nothing is searched. The holder is then placed in closed form: moved until its anchor meets the point.
 * Bodies may overlap in a clinch; what has to stay readable is each face, who grips whom, and the frame.
 *
 * If a hold looks wrong, change the cell of the body types, never a single pair of animals.
 */
import type { Body, Lean } from "./types";

export type Cell = {
  /** The holder's stance: its contact pose turned by this. */
  holder: Lean;
  /** The stance the held braces in. */
  held: Lean;
  /** For each of the holder's gripping anchors, in order, the anchor of the held that it takes. */
  on: string[];
  /** Who is painted over the other. */
  front: "holder" | "held";
  /** How far the holder is backed off its grip, in px, where the default leaves a face covered or a limb past its grip. */
  off?: number;
  /** The holder takes its stance over twice the time, and starts earlier (as the held does): where it throws its head a long way to reach a much smaller or larger partner, and an anchor on it would snap. */
  slow?: boolean;
};

/** Every cell, authored, keyed `holder>held` by body type. Down is positive for neck and head. */
export const CELLS: Record<string, Cell> = {
  // Two of a kind: a lion's forepaws on a lion's face, backed off 8 px (not 6) so the held, painted over it, hides under 40% of the paw in deep water.
  "quad>quad": { holder: { rot: -30, j: { neck: -10 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "held", off: 8 },
  "quad>long": { holder: { rot: -30, j: { neck: -10 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "quad>heavy": { holder: {}, held: {}, on: ["leg", "face"], front: "holder" },
  "quad>upright": { holder: { rot: -10 }, held: { rot: -14, j: { neck: -30, head: -24 }, lifted: ["nf", "ff"] }, on: ["leg", "leg"], front: "holder" },
  "long>quad": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "long>long": { holder: { j: { neck: -12, head: -14 } }, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "long>heavy": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "long>swimmer": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "long>upright": { holder: { j: { neck: -12, head: -14 } }, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "heavy>quad": { holder: {}, held: {}, on: ["neck"], front: "held" },
  // An elephant's trunk reaching down to a crocodile's face, with the crocodile's head lowered to it, lay in the water under the crocodile: it holds
  // its head up a little instead (neck -12) and the crocodile keeps its own, so the trunk takes it from above, in view (polish.test.tsx).
  "heavy>long": { holder: { j: { neck: -12 } }, held: {}, on: ["face"], front: "held" },
  "heavy>upright": { holder: {}, held: {}, on: ["neck"], front: "held" },
  "swimmer>quad": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["face"], front: "held" },
  "swimmer>upright": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "upright>long": { holder: { rot: 0, j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "upright>heavy": { holder: { rot: 0, j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: {}, on: ["leg", "leg"], front: "holder" },
  "quad>swimmer": { holder: {}, held: {}, on: ["face", "face"], front: "holder" },
  "heavy>heavy": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "heavy>swimmer": { holder: {}, held: {}, on: ["face"], front: "held" },
  "swimmer>long": { holder: {}, held: { rot: -20, j: { neck: -40, head: -30 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "swimmer>heavy": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "swimmer>swimmer": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "upright>quad": { holder: { rot: -10, j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: { j: { neck: 15, head: 10 } }, on: ["face", "face"], front: "holder" },
  "upright>swimmer": { holder: { rot: 0, j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "upright>upright": { holder: { rot: -35, j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  // A bear on its hind legs, forepaws reaching: seeded from the upright cells (the gorilla's), which it stands and reaches as.
  "bear>quad": { holder: { rot: -42, j: { neck: -14, head: -6 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "bear>long": { holder: { rot: -44, j: { neck: -14, head: -6 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder", off: 0 },
  "bear>heavy": { holder: { rot: -44, j: { neck: -30, head: -6 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "bear>swimmer": { holder: { rot: -44, j: { neck: -14, head: -6 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "bear>upright": { holder: { rot: -44, j: { neck: -14, head: -6 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "bear>bear": { holder: { rot: -44, j: { neck: -14, head: -6 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "quad>bear": { holder: { rot: -10 }, held: { rot: -30, j: { neck: -30, head: -24 }, lifted: ["nf", "ff"] }, on: ["leg", "leg"], front: "holder" },
  "long>bear": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  // The bear is painted over the elephant, so an elephant's tusk standing at the bear's head showed from behind it (a third of it, for a polar bear): it holds its head up a little.
  "heavy>bear": { holder: { j: { neck: -6 } }, held: { rot: 0, j: { neck: 0, head: 0 } }, on: ["leg"], front: "held" },
  "swimmer>bear": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "upright>bear": { holder: { rot: -35, j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: { rot: 0, j: { neck: 0, head: 0 } }, on: ["face", "face"], front: "holder" },
  // A rhinoceros or a hippopotamus: a barrel with its head low and far forward, which an elephant's cells (a high face, a trunk) do not fit. Seeded from
  // the heavy cells, then authored for the low head: what holds it takes its shoulder, neck or leg, never the face down in front.
  "lowhead>quad": { holder: {}, held: {}, on: ["neck"], front: "held" },
  "lowhead>long": { holder: {}, held: { j: { neck: 30, head: 26 } }, on: ["face"], front: "held" },
  "lowhead>heavy": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "lowhead>swimmer": { holder: { j: { head: 12 } }, held: { rot: -6 }, on: ["face"], front: "held" },
  "lowhead>upright": { holder: {}, held: {}, on: ["face"], front: "held" },
  "lowhead>bear": { holder: {}, held: { rot: 0, j: { neck: 0, head: 0 } }, on: ["head"], front: "held" },
  "lowhead>lowhead": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "quad>lowhead": { holder: { rot: -60, j: { neck: -40 }, lifted: ["nf", "ff"] }, held: { rot: 6, j: { neck: -20, head: -25 } }, on: ["face", "face"], front: "holder", off: 4 },
  "long>lowhead": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "heavy>lowhead": { holder: { rot: -10, j: { neck: 0 } }, held: {}, on: ["face"], front: "held" },
  "swimmer>lowhead": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "upright>lowhead": { holder: { rot: 0, j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "bear>lowhead": { holder: { rot: -44, j: { neck: -30, head: -6 }, lifted: ["nf", "ff"] }, held: { rot: 0, j: { neck: -10 } }, on: ["face", "face"], front: "holder" },
};

/**
 * Where one cell can't serve a held that is much larger or much smaller than the holder, a variant of it for that
 * size, keyed `holder>held/larger` or `holder>held/smaller`. Never for a single pair of animals.
 */
export type Variant = Cell & {
  /** How far off equal height it takes over from the plain cell (a ratio of the held's painted height to the holder's): at least this for a `/larger`, at most this for a `/smaller`; SIZE_SPLIT, or 1 over it, if left out. */
  within?: number;
};
export const VARIANTS: Record<string, Variant> = {
  // A lion on an elephant three times its height: its paw on the face covers a fifth of it in deep water, so it takes the trunk.
  "quad>heavy/larger": { holder: {}, held: {}, on: ["trunk", "leg"], front: "holder" },
  // Against a swimmer that big it stands lower, so its chest and paws leave the face clear.
  "quad>swimmer/larger": { holder: { rot: 0, j: { neck: -30, head: 0 } }, held: {}, on: ["face", "face"], front: "holder" },
  // A long animal that carries its head raised (the Komodo dragon) and is much smaller than what grips it: a cat or a gorilla, over half its height, would
  // cover its face with its own paws and arms, so the small one is painted in front of them; an elephant, which is a fifth of its height, takes it by the head
  // (a trunk can't lift its face), `within` 0.25 so that a crocodile, at 0.29 of an elephant, keeps its own cell; a rhinoceros or a hippopotamus, a third, stoops
  // and takes it by the head.
  // A Komodo dragon on an elephant or an orca over four times its height (a crocodile, at three, is not): by the leg, with its head thrown right back, so it faces them.
  "long>heavy/larger": { holder: {}, held: {}, on: ["leg"], front: "holder", within: 4.5 },
  "long>swimmer/larger": { holder: { j: { neck: -45, head: -70 } }, held: { rot: -10 }, on: ["leg"], front: "holder", within: 4.5, slow: true },
  "bear>long/smaller": { holder: { rot: -44, j: { neck: -14, head: -6 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "held", off: 0 },
  "quad>long/smaller": { holder: { rot: -30, j: { neck: -16 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "held", within: 0.6 },
  "upright>long/smaller": { holder: { j: { neck: -8, head: 4 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "held", within: 0.6 },
  "heavy>long/smaller": { holder: {}, held: { j: { neck: 30, head: 26 } }, on: ["head"], front: "held", within: 0.25 },
  "lowhead>long/smaller": { holder: { rot: -6, j: { head: 64 } }, held: { j: { neck: 30, head: 26 } }, on: ["head"], front: "held", off: 4, slow: true },
};
/** Larger or smaller than the holder, by painted height, at least this many times over. */
export const SIZE_SPLIT = 2;

/** The hold of a `holder` body type on a `held` one, the held's painted height being `ratio` times the holder's. */
export const cellFor = (holder: Body, held: Body, ratio = 1): Cell => {
  const key = `${holder}>${held}`;
  const larger = VARIANTS[`${key}/larger`], smaller = VARIANTS[`${key}/smaller`];
  if (larger && ratio >= (larger.within ?? SIZE_SPLIT)) return larger;
  if (smaller && ratio <= (smaller.within ?? 1 / SIZE_SPLIT)) return smaller;
  return CELLS[key]!;
};

/** A partner's body type, or a body type that is much smaller or larger than the one it clinches with (`LOCK_SPLIT`): the keys of a lock-up's `vs`, `arm` and `low`. */
export type Partner = Body | `${Body}/${"smaller" | "larger"}`;
/** A partner at most this many times as tall as the one standing (by painted height) is `smaller` (a cat or a gorilla clinching a Komodo dragon covers its face), and at least `LOCK_LARGE` times, `larger`. */
export const LOCK_SPLIT = 0.6, LOCK_LARGE = 1.5;
const partnerKeys = (partner: Body, ratio: number): Partner[] =>
  ratio <= LOCK_SPLIT ? [`${partner}/smaller`, partner] : ratio >= LOCK_LARGE ? [`${partner}/larger`, partner] : [partner];

/**
 * Authored lock-ups, for a clinch with no named actor: one stance for each body type, and where another body type
 * does better with a different one, a stance against that body type in `vs`. Both animals take their own and meet
 * at the midpoint with their gripping anchors pressed together: paws, jaws or trunks. Nothing is solved between
 * the two. `depth` is only the paint order of the body types where they overlap, so faces stay clear: the higher
 * is painted over the lower, and two of one body type are painted blue over red. It says nothing about who leads.
 */
export const LOCKS: Record<Body, { stance: Lean; depth: number; vs?: Partial<Record<Partner, Lean>>; /** The share of its full stretch it grips at against a body type, where not the usual. */ arm?: Partial<Record<Partner, number>>; /** Where it likes the meeting held lower than the midpoint of its anchors, in rig units, against a body type. */ low?: Partial<Record<Partner, number>> }> = {
  quad: { stance: { rot: -45, j: { neck: -50, head: 0 }, lifted: ["nf", "ff"] }, depth: 3,
    // Against its own kind it leans forward with its head thrown right back and its arms nearly straight: forepaws together at arm's length, two heads apart, the stage showing between the manes (lockup-heads.test.tsx).
    vs: { quad: { rot: -32, j: { neck: -85, head: -10 }, lifted: ["nf", "ff"] } }, arm: { quad: 0.97 },
    // Against a long animal much smaller than it (a Komodo dragon, over half its height) it holds the meeting lower, so its face stays clear.
    low: { "long/smaller": 20 } },
  // A Komodo dragon clinching a crocodile half as tall again holds the meeting lower, or the crocodile covers its face.
  long: { stance: { j: { neck: -12, head: -14 } }, depth: 2, low: { "long/larger": 15 } },
  heavy: { stance: {}, depth: 1 },
  swimmer: { stance: {}, depth: 0 },
  upright: {
    stance: { rot: -34, j: { neck: -25, head: 20 }, lifted: ["nf", "ff"] }, depth: 4,
    // Against its own kind it stands at the pitch that clears the caption, arms out and fists held low, below the chin.
    // Against a bear it stands taller, its head up, where the two heads would meet in the water.
    vs: { quad: { rot: -10, j: { neck: -10, head: 0 }, lifted: ["nf", "ff"] }, upright: { rot: -32, j: { neck: -20, head: 20 }, lifted: ["nf", "ff"] }, bear: { rot: -64, j: { neck: -40, head: 0 }, lifted: ["nf", "ff"] } },
    arm: { bear: 0.9 },
    low: { upright: 45, "long/smaller": 20 },
  },
  // A bear stands up to lock up and meets the other's paws at its chest, its head up and its face clear above them: shorter than a lion, which
  // rears right back. The same stance against each body type but a swimmer, which it faces lower, a heavy one, which it faces a little taller, a cat,
  // which it faces a little less tall, and a gorilla, whose face it holds higher. The meeting is held a little lower than the midpoint of the paws (`low`, a little for a lion,
  // a gorilla or an elephant, not at all for the rest), where the two faces stay clear; the lower it is, the less the two travel alike, so no more.
  // A rhinoceros or a hippopotamus stands as a heavy body does, its head low: seeded from `heavy`.
  // Against an elephant, which holds its head higher, it tips its head up a little so the two heads are level.
  // Two of them meet 20 units below the midpoint of their jaw anchors: pressed anchor to anchor, two hippopotamuses' open mouths fused into one (polish.test.tsx).
  lowhead: { stance: {}, depth: 1, vs: { heavy: { rot: 8, j: { neck: 40 } }, lowhead: { rot: -8, j: { neck: -20 } } }, low: { lowhead: 20 } },
  bear: { stance: { rot: -38, j: { neck: -38, head: -6 }, lifted: ["nf", "ff"] }, depth: 4,
    vs: {
      quad: { rot: -34, j: { neck: -38, head: -6 }, lifted: ["nf", "ff"] },
      heavy: { rot: -46, j: { neck: -38, head: -6 }, lifted: ["nf", "ff"] },
      swimmer: { rot: -38, j: { neck: -26, head: -6 }, lifted: ["nf", "ff"] },
      upright: { rot: -38, j: { neck: -38, head: 6 }, lifted: ["nf", "ff"] },
    },
    arm: { quad: 0.97, long: 0.97, heavy: 1, upright: 0.97, bear: 0.9 },
    low: { quad: 3, heavy: 8, upright: 5, "long/smaller": 20 } },
};

/** The share of its full stretch a `body` grips at in a lock-up with a `partner`: 1 holds the other at arm's length. */
export const lockArm = (body: Body, partner: Body, ratio = 1): number | undefined => partnerKeys(partner, ratio).map((k) => LOCKS[body].arm?.[k]).find((v) => v !== undefined);

/** How far below the midpoint of the anchors a `body` likes the meeting with a `partner`, in rig units. */
export const lockLow = (body: Body, partner: Body, ratio = 1): number => partnerKeys(partner, ratio).map((k) => LOCKS[body].low?.[k]).find((v) => v !== undefined) ?? 0;

/** How a `body` stands in a lock-up with a `partner`. */
export const lockStance = (body: Body, partner: Body, ratio = 1): Lean => partnerKeys(partner, ratio).map((k) => LOCKS[body].vs?.[k]).find((v) => v !== undefined) ?? LOCKS[body].stance;
