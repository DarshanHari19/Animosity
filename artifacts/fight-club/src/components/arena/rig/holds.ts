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
};

/** Every cell, authored, keyed `holder>held` by body type. Down is positive for neck and head. */
export const CELLS: Record<string, Cell> = {
  "quad>quad": { holder: { rot: -30, j: { neck: -10 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "held" },
  "quad>long": { holder: { rot: -30, j: { neck: -10 }, lifted: ["nf", "ff"] }, held: {}, on: ["face", "face"], front: "holder" },
  "quad>heavy": { holder: {}, held: {}, on: ["leg", "face"], front: "holder" },
  "quad>upright": { holder: { rot: -10 }, held: { rot: -14, j: { neck: -30, head: -24 }, lifted: ["nf", "ff"] }, on: ["leg", "leg"], front: "holder" },
  "long>quad": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["shoulder"], front: "holder" },
  "long>long": { holder: { j: { neck: -12, head: -14 } }, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "long>heavy": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["neck"], front: "holder" },
  "long>swimmer": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "long>upright": { holder: { j: { neck: -12, head: -14 } }, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["flank"], front: "holder" },
  "heavy>quad": { holder: {}, held: {}, on: ["neck"], front: "held" },
  "heavy>long": { holder: {}, held: { j: { neck: 30, head: 26 } }, on: ["neck"], front: "held" },
  "heavy>upright": { holder: {}, held: {}, on: ["neck"], front: "held" },
  "swimmer>quad": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "held" },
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
};

/** The hold of a `holder` body type on a `held` one. */
export const cellFor = (holder: Body, held: Body): Cell => CELLS[`${holder}>${held}`]!;

/**
 * Authored lock-ups, for a clinch with no named actor: one stance for each body type, and where another body type
 * does better with a different one, a stance against that body type in `vs`. Both animals take their own and meet
 * at the midpoint with their gripping anchors pressed together: paws, jaws or trunks. Nothing is solved between
 * the two. `depth` is only the paint order of the body types where they overlap, so faces stay clear: the higher
 * is painted over the lower, and two of one body type are painted blue over red. It says nothing about who leads.
 */
export const LOCKS: Record<Body, { stance: Lean; depth: number; vs?: Partial<Record<Body, Lean>>; /** Where it likes the meeting held lower than the midpoint of its anchors, in rig units, against a body type. */ low?: Partial<Record<Body, number>> }> = {
  quad: { stance: { rot: -45, j: { neck: -50, head: 0 }, lifted: ["nf", "ff"] }, depth: 3 },
  long: { stance: { j: { neck: -12, head: -14 } }, depth: 2 },
  heavy: { stance: {}, depth: 1 },
  swimmer: { stance: {}, depth: 0 },
  upright: {
    stance: { rot: -34, j: { neck: -25, head: 20 }, lifted: ["nf", "ff"] }, depth: 4,
    // Against its own kind it stands at the pitch that clears the caption, arms out and fists held low, below the chin.
    vs: { quad: { rot: -10, j: { neck: -10, head: 0 }, lifted: ["nf", "ff"] }, upright: { rot: -32, j: { neck: -20, head: 20 }, lifted: ["nf", "ff"] } },
    low: { upright: 45 },
  },
};

/** How far below the midpoint of the anchors a `body` likes the meeting with a `partner`, in rig units. */
export const lockLow = (body: Body, partner: Body): number => LOCKS[body].low?.[partner] ?? 0;

/** How a `body` stands in a lock-up with a `partner`. */
export const lockStance = (body: Body, partner: Body): Lean => LOCKS[body].vs?.[partner] ?? LOCKS[body].stance;
