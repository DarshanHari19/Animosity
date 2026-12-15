/**
 * Authored holds. One hold for each pair of body types, not for each pair of animals: how the one holding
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
  /** The holder rides on the held's back, instead of standing at its front. */
  mount?: true;
};

export type CellKey = `${Body}>${Body}`;
/** How the holder's size compares with the held's, where one pose can't serve both. */
export type Fit = "smaller" | "similar" | "larger";
/** `smaller` is less than 0.6 of the other's scale, `larger` more than 1.6 times it. */
export const fitOf = (mine: number, theirs: number): Fit => (mine < theirs * 0.6 ? "smaller" : mine > theirs * 1.6 ? "larger" : "similar");

/** Every cell, authored. Down is positive for neck and head. */
export const CELLS: Record<string, Cell> = {
  "quad>quad": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["back", "flank"], front: "holder" },
  "quad>long": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["shoulder", "flank"], front: "holder" },
  "quad>heavy": { holder: {}, held: {}, on: ["shoulder", "back"], front: "holder" },
  "quad>upright": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["shoulder", "back"], front: "holder" },
  "long>quad": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["shoulder"], front: "holder" },
  "long>long": { holder: { j: { neck: -12, head: -14 } }, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "long>heavy": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["neck"], front: "holder" },
  "long>swimmer": { holder: { j: { neck: -12, head: -14 } }, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "long>upright": { holder: { j: { neck: -12, head: -14 } }, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["flank"], front: "holder" },
  "heavy>quad": { holder: {}, held: {}, on: ["neck"], front: "held" },
  "heavy>long": { holder: {}, held: { j: { neck: 30, head: 26 } }, on: ["neck"], front: "held" },
  "heavy>upright": { holder: {}, held: {}, on: ["neck"], front: "held" },
  "swimmer>quad": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "held" },
  "swimmer>upright": { holder: {}, held: { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "upright>long": { holder: { rot: -50, j: { neck: -10, head: 6, nh1: 40, fh1: 36 }, lifted: ["nf", "ff"] }, held: {}, on: ["back", "flank"], front: "holder" },
  "upright>heavy": { holder: { rot: -35, j: { neck: -8, head: 4, nh1: 26, fh1: 22 }, lifted: ["nf", "ff"] }, held: {}, on: ["shoulder", "back"], front: "holder" },
  "quad>swimmer": { holder: { rot: -40, lift: 25, j: { neck: -36, head: 0, nh1: 40, fh1: 36 }, lifted: ["nf", "nh", "ff", "fh"] }, held: { rot: 12, j: { neck: 30, head: 26 } }, on: ["back", "flank"], front: "holder" },
  "heavy>heavy": { holder: {}, held: { rot: -14, j: { neck: -40, head: -30 }, lifted: ["nf", "ff"] }, on: ["neck"], front: "holder" },
  "heavy>swimmer": { holder: {}, held: { j: { neck: 16, head: 14 } }, on: ["head"], front: "held" },
  "swimmer>long": { holder: {}, held: { rot: -20, j: { neck: -40, head: -30 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "swimmer>heavy": { holder: {}, held: {}, on: ["face"], front: "holder" },
  "swimmer>swimmer/smaller": { holder: {}, held: { rot: -8, j: { head: -55, neck: -20 } }, on: ["leg"], front: "holder" },
  "swimmer>swimmer": { holder: {}, held: { rot: -20, j: { neck: -40, head: -30 }, lifted: ["nf", "ff"] }, on: ["leg"], front: "holder" },
  "upright>quad": { holder: { rot: -20, j: { neck: -8, head: 4, nh1: 20, fh1: 16 }, lifted: ["nf", "ff"] }, held: { j: { neck: 75, head: 68 } }, on: ["neck", "shoulder"], front: "holder" },
  "upright>swimmer": { holder: { rot: -50, j: { neck: -10, head: 6, nh1: 40, fh1: 36 }, lifted: ["nf", "ff"] }, held: {}, on: ["flank", "leg"], front: "holder" },
  "upright>upright": { holder: { rot: -10, lifted: ["nf", "ff"] }, held: { rot: -14, j: { neck: -30, head: -24 }, lifted: ["nf", "ff"] }, on: ["shoulder", "back"], front: "holder" },
};

/** The hold of `holder` on `held`: the size variant where there is one, else the one for the body types. */
export const cellFor = (holder: Body, held: Body, fit: Fit): Cell => CELLS[`${holder}>${held}/${fit}`] ?? CELLS[`${holder}>${held}`]!;
