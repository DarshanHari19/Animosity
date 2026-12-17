/**
 * Pose data. One clip per action per body family, with sparse per-species overrides.
 *
 * Angles are degrees, positive clockwise on screen for a figure facing right: a positive neck or head
 * drops the nose, a positive jaw opens, a positive leg swings the foot back, a positive tail lifts.
 * Times are milliseconds. A channel a key leaves out is neutral.
 */
import { legs } from "./clip-tools";
import { RIGS } from "./rigs/registry";
import type { ActionName, Clip, Family, Foot, Key, Lift, Move, Quick, Role, Species } from "./types";

export const ACTIONS: ActionName[] = [
  "approach", "charge", "bite", "dodge", "grapple", "retreat", "finish", "knockdown", "hit", "grappled", "threat", "flee",
];

const clip = (name: ActionName, duration: number, t: number, kind: Clip["contact"]["kind"], recover: number, keys: Key[], lifts?: Lift[]): Clip =>
  ({ name, duration, contact: { t, kind }, recover, keys, lifts });

/** A foot, or several, off the ground from `from` to `to` (clip ms); no `to`, and they stay up. */
const up = (why: Lift["why"], feet: Foot[], from: number, to?: number): Lift => ({ why, feet, from, to });
const FRONT: Foot[] = ["nf", "ff"], HIND: Foot[] = ["nh", "fh"], ALL: Foot[] = ["nf", "nh", "ff", "fh"];

const FELINE: Record<ActionName, Clip> = {
  approach: clip("approach", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 220, root: { advance: 0.1, lift: 3 }, j: { ...legs([-30, 46, 12], [16, -4], [14], [-22, 16, -6]), head: 6, tail1: 10 } },
    { t: 450, root: { advance: 0.22 }, j: { ...legs([-18, 6], [-26, 28, -12], [-30, 46, 12], [20]), tail1: 2, tail2: 10 } },
    { t: 680, root: { advance: 0.34, lift: 3 }, j: { ...legs([16], [-12, 34, -16], [-18, 8], [12]), head: 4, tail1: 12 } },
    { t: 900, root: { advance: 0.45 }, j: { ...legs([-8], [8]), neck: 6, head: 6 } },
    { t: 1200, root: { advance: 0.45 } },
  ], [up("stride", ["nf", "fh"], 0, 450), up("stride", ["ff"], 220, 680), up("stride", ["nh"], 220, 900)]),
  retreat: clip("retreat", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 220, root: { shift: -8, lift: 4 }, j: { ...legs([18, 10], [24, -8], [-12, 24, 8], [-16, 14]), neck: 14, head: -10, tail1: -16 } },
    { t: 450, root: { shift: -18 }, j: { ...legs([-14, 18], [-16, 22], [20], [22]), neck: 14, head: -10, tail1: -20 } },
    { t: 700, root: { shift: -28, lift: 4 }, j: { ...legs([20, 10], [26, -10], [-12, 18], [-12, 16]), neck: 12, head: -8, tail1: -14 } },
    { t: 900, root: { shift: -34 }, j: { neck: 8, head: -6 } },
    { t: 1200, root: { shift: -34 } },
  ], [up("stride", ["ff", "fh"], 0, 450), up("stride", ["nf", "nh"], 220, 700), up("stride", ["ff", "fh"], 450, 900)]),
  charge: clip("charge", 1300, 720, "hit", 900, [
    { t: 0 },
    { t: 280, root: { advance: -0.06, sx: 1.06, sy: 0.88 }, j: { ...legs([-24, 38, 10], [32, -56, 28], [-18, 30], [28, -48, 22]), neck: 14, head: -8, jaw: 8, tail1: 24, tail2: 20, tail3: 12 } },
    { t: 520, ease: "out", root: { advance: 0.6, lift: 26, rot: -11, sx: 1.1, sy: 0.95 }, j: { ...legs([-66, -8, -12], [46, -8, 12], [-52, -4], [36, -4]), neck: -6, head: -8, jaw: 28, tail1: -8, tail2: 8, tail3: 16 } },
    { t: 720, ease: "in", root: { advance: 1, lift: 10, rot: 8 }, j: { ...legs([-50, -4], [34, 10], [-36], [24, 8]), neck: 8, head: 6, jaw: 36, tail1: 4, tail2: 20 } },
    { t: 900, ease: "out", root: { advance: 0.98, rot: 3 }, j: { ...legs([-18, 6], [-6, 18, -8], [-6]), neck: 12, head: 2, jaw: 10, tail1: -6 } },
    { t: 1100, root: { advance: 0.45, lift: 9 }, j: { ...legs([12, 26], [-22, 36, -12], [-14, 20], [14]), tail1: 8 } },
    { t: 1300 },
  ], [up("leap", FRONT, 190, 990), up("leap", HIND, 190, 1300), up("leap", FRONT, 810, 1300)]),
  bite: clip("bite", 1200, 620, "hit", 850, [
    { t: 0 },
    { t: 300, root: { advance: 0.12, sx: 0.97, sy: 1.02, rot: -5 }, j: { ...legs([-32, 48, 14], [10]), neck: -18, head: -12, jaw: 42, tail1: 20, tail2: 14 } },
    { t: 520, root: { advance: 0.8, lift: 8, rot: -3 }, j: { ...legs([-54, 22], [26, -12], [-22], [18, -8]), neck: -8, head: -8, jaw: 40 } },
    { t: 620, ease: "snap", root: { advance: 1 }, j: { ...legs([-38, 10], [22, -6], [-10]), neck: 10, head: 10, jaw: 4, tail1: -8 } },
    { t: 740, root: { advance: 1 }, j: { ...legs([-36, 12], [22, -6]), neck: 6, head: -7, jaw: 6, tail1: -4 } },
    { t: 850, root: { advance: 0.98 }, j: { ...legs([-30, 14], [18]), neck: 11, head: 9, jaw: 8 } },
    { t: 1200 },
  ], [up("rear", ["nf"], 0, 1200), up("leap", ALL, 210, 710)]),
  dodge: clip("dodge", 1100, 700, "land", 870, [
    { t: 0 },
    { t: 180, root: { sx: 1.09, sy: 0.85 }, j: { ...legs([-22, 36], [28, -50, 24], [-16, 28], [24, -44, 20]), neck: 16, head: 4 } },
    { t: 420, ease: "out", root: { shift: -30, lift: 40, rot: -18 }, j: { ...legs([-54, 70, 22], [-36, 56, -22], [-40, 56], [-26, 44]), neck: -6, head: 8, jaw: 16, tail1: -32, tail2: -22 } },
    { t: 700, ease: "in", root: { shift: -40, sx: 1.06, sy: 0.89 }, j: { ...legs([-30, 22], [18, -32, 16], [-22, 14], [14, -26]), neck: 10, head: -6, tail1: 22, tail2: 12 } },
    { t: 870, root: { shift: -36 }, j: { neck: 4, head: -2, tail1: 8 } },
    { t: 990, root: { shift: -16, lift: 7 }, j: { ...legs([-20, 30], [-14, 22]) } },
    { t: 1100 },
  ], [up("leap", ALL, 90, 790), up("leap", ALL, 790, 1100)]),
  grapple: clip("grapple", 1400, 520, "hit", 1000, [
    { t: 0 },
    { t: 220, root: { advance: 0.25, sy: 0.9 }, j: { ...legs([-10, 20], [26, -42, 22], [-6], [22, -36]), neck: 12 } },
    { t: 520, ease: "in", root: { advance: 1, rot: -22 }, j: { ...legs([-70, -6, 14], [16, -26, 12], [-58, -10], [10, -16]), neck: 18, head: 10, jaw: 28, tail1: 26, tail2: 18 } },
    { t: 760, root: { advance: 1.03, rot: -15 }, j: { ...legs([-52, 12], [20, -30, 12], [-74, -4], [12, -16]), neck: 14, head: -6, jaw: 10, tail1: 10 } },
    { t: 1000, root: { advance: 0.95, rot: -24 }, j: { ...legs([-76, -6], [14, -22, 10], [-52, 8], [10, -14]), neck: 18, head: 12, jaw: 22, tail1: 28, tail2: 16 } },
    { t: 1400 },
  ], [up("rear", FRONT, 220, 1400)]),
  finish: clip("finish", 1800, 800, "hit", 1050, [
    { t: 0 },
    { t: 400, root: { advance: 0.15, rot: -32 }, j: { ...legs([-98, -30, 22], [22, -38, 20], [-72, -20], [16, -30]), neck: -8, head: -18, jaw: 44, tail1: 32, tail2: 28, tail3: 16 } },
    { t: 620, ease: "out", root: { advance: 0.72, lift: 32, rot: -20 }, j: { ...legs([-114, -10], [38, -10], [-94, -6], [30]), neck: -4, head: -8, jaw: 42, tail1: 6 } },
    { t: 800, ease: "in", root: { advance: 1, lift: 4, rot: 11 }, j: { ...legs([-42, -4], [28], [-32], [20]), neck: 10, head: 12, jaw: 20, tail1: 18, tail2: 16 } },
    { t: 1050, root: { advance: 1 }, j: { ...legs([-30, 10], [10]), neck: 6, head: 8, jaw: 6 } },
    { t: 1400, root: { advance: 0.62, lift: 7 }, j: { ...legs([10, 22], [-18, 30, -10]), tail1: 10 } },
    { t: 1800, root: { advance: 0.45 }, j: { ...legs([-14], [8], [6]), neck: -20, head: -18, jaw: 42, tail1: 28, tail2: 24, tail3: 12 } },
  ], [up("rear", FRONT, 0, 1050), up("leap", HIND, 310, 1140), up("leap", ALL, 960, 1800)]),
  knockdown: clip("knockdown", 1400, 720, "ground", 1400, [
    { t: 0 },
    { t: 120, ease: "out", root: { shift: -10, rot: -10 }, j: { ...legs([-28, 32], [8], [-20, 20]), neck: -20, head: -18, jaw: 26, tail1: 22 } },
    { t: 420, ease: "out", root: { shift: -24, lift: 20, rot: -96, sx: 0.8 }, j: { ...legs([-62, 42], [-42, 42], [-42, 32], [-30, 32]), neck: -10, head: -6, jaw: 30, tail1: 30, tail2: 16 }, eyes: "dazed" },
    { t: 720, ease: "in", root: { shift: -34, rot: -180 }, j: { ...legs([-36, 52], [-32, 48], [12, 32], [16, 22]), neck: 4, head: 8, jaw: 18, tail1: -14, tail2: -10 }, eyes: "dazed" },
    { t: 880, ease: "out", root: { shift: -37, lift: 8, rot: -180 }, j: { ...legs([-48, 40], [-20, 36], [2, 22], [24, 14]), neck: -4, jaw: 24, tail1: -4 }, eyes: "dazed" },
    { t: 1040, ease: "in", root: { shift: -38, rot: -180 }, j: { ...legs([-26, 58], [-38, 52], [18, 30], [10, 26]), neck: 8, head: 10, jaw: 22, tail1: -16, tail2: -10 }, eyes: "dazed" },
    { t: 1400, root: { shift: -38, rot: -180 }, j: { ...legs([-18, 62], [-44, 50], [24, 28], [4, 30]), neck: 14, head: 14, jaw: 26, tail1: -20, tail2: -12 }, eyes: "dazed" },
  ], [up("fall", ALL, 0)]),
  hit: clip("hit", 520, 110, "hit", 230, [
    { t: 0 },
    { t: 110, ease: "out", root: { shift: -10, rot: -8, sx: 0.93, sy: 1.04 }, j: { ...legs([-20, 26], [-8], [-14, 18]), neck: -18, head: -15, jaw: 22, tail1: 26, tail2: 18 } },
    { t: 230, root: { shift: -13, rot: -6 }, j: { ...legs([-12, 14], [-6]), neck: -12, head: -8, jaw: 14, tail1: 16 } },
    { t: 520 },
  ], [up("recoil", FRONT, 0, 520)]),
  // Held: braced against the grip, head wrenched away.
  grappled: clip("grappled", 1400, 500, "hit", 1040, [
    { t: 0 },
    { t: 250, root: { advance: 0.4, sy: 0.95 }, j: { ...legs([-8], [14, -18]), neck: -6 } },
    { t: 500, root: { advance: 1, rot: 5 }, j: { ...legs([14, 20], [22, -30, 16], [10, 16], [18, -24]), neck: -16, head: -14, jaw: 24, tail1: 20 } },
    { t: 760, root: { advance: 0.98, rot: 8 }, j: { ...legs([20, 26], [26, -34, 18]), neck: -6, head: 8, jaw: 30, tail1: -10, tail2: 14 } },
    { t: 1040, root: { advance: 1, rot: 4 }, j: { ...legs([12, 18], [20, -26, 14]), neck: -18, head: -12, jaw: 20, tail1: 18 } },
    { t: 1400 },
  ]),
  // Stands its ground and roars the other off. No blow.
  threat: clip("threat", 1800, 620, "plant", 1400, [
    { t: 0 },
    { t: 320, root: { advance: 0.14, sy: 0.93 }, j: { ...legs([-10, 16], [20, -30, 14]), neck: 10, head: 6 } },
    { t: 620, ease: "out", root: { advance: 0.3, rot: -5 }, j: { neck: -14, head: -16, jaw: 44, tail1: 30, tail2: 20 } },
    { t: 1000, root: { advance: 0.3, rot: -4 }, j: { neck: -8, head: -10, jaw: 28, tail1: 10, tail2: -8 } },
    { t: 1400, root: { advance: 0.32, rot: -5 }, j: { neck: -15, head: -15, jaw: 42, tail1: 26, tail2: 18 } },
    { t: 1800, root: { advance: 0.3 }, j: { neck: -4, head: -4, jaw: 8, tail1: 16 } },
  ]),
  // Turns tail and limps away: the body flips, then favours a foreleg.
  flee: clip("flee", 1700, 140, "plant", 1700, [
    { t: 0 },
    { t: 140, root: { shift: -4, sy: 0.93 }, j: { neck: 12, head: 10, tail1: -20 } },
    { t: 250, ease: "linear", root: { shift: -8, sx: 0.08 }, j: { neck: 12, head: 10, tail1: -22 } },
    { t: 390, ease: "linear", root: { shift: -14, sx: -1 }, j: { neck: 16, head: 12, tail1: -24 } },
    { t: 620, root: { shift: -28, sx: -1, lift: 4 }, j: { ...legs([-30, 50, 20], [14], [20], [-16]), neck: 18, head: 14, tail1: -28 } },
    { t: 900, root: { shift: -38, sx: -1 }, j: { ...legs([-14, 44, 24], [-18, 20], [-20], [18]), neck: 20, head: 16, tail1: -26 } },
    { t: 1180, root: { shift: -52, sx: -1, lift: 4 }, j: { ...legs([-30, 50, 20], [16], [18], [-14]), neck: 16, head: 12, tail1: -28 } },
    { t: 1450, root: { shift: -62, sx: -1 }, j: { ...legs([-12, 42, 24], [-16, 18]), neck: 20, head: 16, tail1: -30 } },
    { t: 1700, root: { shift: -68, sx: -1 }, j: { ...legs([-20, 46, 22]), neck: 18, head: 14, tail1: -30 } },
  ], [up("stride", ["nh"], 620, 1180), up("stride", ["nh"], 1180, 1700)]),
};

const REPTILE: Record<ActionName, Clip> = {
  approach: clip("approach", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 250, root: { advance: 0.12, lift: 2 }, j: { ...legs([-34, 24], [18], [18], [-28, 20]), head: -5, tail1: 6, tail2: -10, tail3: -14 } },
    { t: 500, root: { advance: 0.25 }, j: { ...legs([10], [-28, 20], [-32, 22], [16]), tail1: -7, tail2: 10, tail3: 14 } },
    { t: 750, root: { advance: 0.37, lift: 2 }, j: { ...legs([-30, 20], [14], [16], [-26, 18]), head: -4, tail1: 6, tail2: -8, tail3: -10 } },
    { t: 900, root: { advance: 0.45 }, j: { ...legs([-10], [8]), tail3: 6 } },
    { t: 1200, root: { advance: 0.45 } },
  ], [up("stride", ["nf", "fh"], 0, 500), up("stride", ["nh", "ff"], 250, 750), up("stride", ["nf", "fh"], 500, 900)]),
  retreat: clip("retreat", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 250, root: { shift: -9, lift: 2 }, j: { ...legs([24], [28, -16], [-20, 16], [-18, 12]), head: -12, jaw: 22, tail1: -6, tail2: 10 } },
    { t: 500, root: { shift: -18 }, j: { ...legs([-22, 18], [-20, 14], [24], [26, -14]), head: -12, jaw: 26, tail1: 7, tail2: -10 } },
    { t: 750, root: { shift: -27, lift: 2 }, j: { ...legs([22], [24, -12], [-18, 14], [-16, 10]), head: -10, jaw: 18, tail1: -5, tail2: 8 } },
    { t: 900, root: { shift: -32 }, j: { head: -8, jaw: 12 } },
    { t: 1200, root: { shift: -32 } },
  ], [up("stride", ["ff", "fh"], 0, 500), up("stride", ["nf", "nh"], 250, 750), up("stride", ["ff", "fh"], 500, 900)]),
  charge: clip("charge", 1300, 700, "hit", 860, [
    { t: 0 },
    { t: 280, root: { advance: -0.05, sx: 1.04, sy: 0.9 }, j: { ...legs([22, -12], [38, -34], [18, -8], [32, -28]), head: -6, jaw: 16, tail1: 16, tail2: 24, tail3: 32 } },
    { t: 500, ease: "out", root: { advance: 0.66, lift: 6, rot: -4, sx: 1.08 }, j: { ...legs([-58, 14], [50, -12], [-46, 10], [40, -8]), head: -12, jaw: 44, tail1: -8, tail2: -12, tail3: -8 } },
    { t: 700, ease: "in", root: { advance: 1, lift: 3, rot: 3 }, j: { ...legs([-34, 10], [34], [-28], [26]), head: 2, jaw: 22, tail1: 5, tail2: 12, tail3: 18 } },
    { t: 860, root: { advance: 0.98 }, j: { ...legs([-14], [8]), head: 7, jaw: 6, tail1: -10, tail2: -16, tail3: -14 } },
    { t: 1100, root: { advance: 0.4, lift: 3 }, j: { ...legs([16], [-16, 12], [-14, 10], [12]), tail2: 8 } },
    { t: 1300 },
  ], [up("leap", ALL, 190, 950), up("leap", ALL, 770, 1300)]),
  bite: clip("bite", 1300, 640, "hit", 1010, [
    { t: 0 },
    { t: 320, root: { advance: 0.12, rot: -6 }, j: { ...legs([-20, 16], [10]), neck: -10, head: -16, jaw: 52, tail1: 10, tail2: 16, tail3: 20 } },
    { t: 540, root: { advance: 0.86, lift: 5, rot: -3 }, j: { ...legs([-44, 14], [30, -8], [-30], [22]), neck: -6, head: -9, jaw: 48 } },
    { t: 640, ease: "snap", root: { advance: 1 }, j: { ...legs([-30, 8], [26], [-18]), neck: 4, head: 4, jaw: 2, tail1: -4 } },
    { t: 760, root: { advance: 1, rot: -3 }, j: { ...legs([-26, 8], [22]), head: -10, jaw: 2, tail1: -10, tail2: -16, tail3: -18 } },
    { t: 890, root: { advance: 0.94, rot: 3 }, j: { ...legs([-28, 8], [24]), head: 11, jaw: 3, tail1: 10, tail2: 16, tail3: 18 } },
    { t: 1010, root: { advance: 0.68 }, j: { head: -5, jaw: 2, tail2: -8 } },
    { t: 1300 },
  ], [up("leap", ALL, 230, 730), up("rear", ["nf"], 0, 1300)]),
  dodge: clip("dodge", 1100, 700, "land", 870, [
    { t: 0 },
    { t: 180, root: { sx: 1.05, sy: 0.84 }, j: { ...legs([20, -20], [30, -30], [16, -16], [26, -26]), head: -4, tail1: -6 } },
    { t: 420, ease: "out", root: { shift: -30, lift: 34, rot: -14 }, j: { ...legs([-46, 40], [-34, 36], [-36, 32], [-26, 30]), head: -8, jaw: 30, tail1: -18, tail2: -22, tail3: -16 } },
    { t: 700, ease: "in", root: { shift: -38, sx: 1.04, sy: 0.9 }, j: { ...legs([-24, 12], [22, -20], [-18], [16]), head: -6, jaw: 14, tail1: 12, tail2: 14 } },
    { t: 870, root: { shift: -34 }, j: { jaw: 6, tail2: -6 } },
    { t: 990, root: { shift: -15, lift: 5 }, j: { ...legs([-20, 16], [-16, 12]) } },
    { t: 1100 },
  ], [up("leap", ALL, 90, 790), up("leap", ALL, 790, 1100)]),
  grapple: clip("grapple", 1500, 500, "hit", 1040, [
    { t: 0 },
    { t: 260, root: { advance: 0.4 }, j: { ...legs([-20, 10]), head: -10, jaw: 46, tail1: 10 } },
    { t: 500, ease: "snap", root: { advance: 1 }, j: { ...legs([-32, 10], [24]), head: 4, jaw: 4, tail1: -6 } },
    { t: 760, root: { advance: 1.04, rot: -6 }, j: { ...legs([-14], [34, -16]), head: -12, jaw: 4, tail2: 16, tail3: 18 } },
    { t: 1040, root: { advance: 0.96, rot: 4 }, j: { ...legs([-36, 12], [16]), head: 10, jaw: 4, tail2: -14, tail3: -16 } },
    { t: 1500 },
  ]),
  finish: clip("finish", 1800, 760, "hit", 1240, [
    { t: 0 },
    { t: 320, root: { advance: 0.1, rot: -10 }, j: { ...legs([-30, 24], [14]), neck: -10, head: -18, jaw: 54, tail1: 14, tail2: 22, tail3: 26 } },
    { t: 580, ease: "out", root: { advance: 0.8, lift: 24, rot: -12 }, j: { ...legs([-56, 20], [44, -8], [-44, 14], [34]), neck: -6, head: -10, jaw: 52, tail1: -10, tail2: -12 } },
    { t: 760, ease: "snap", root: { advance: 1, rot: 4 }, j: { ...legs([-30, 8], [26], [-20]), neck: 4, head: 4, jaw: 4, tail1: 8, tail2: 14 } },
    { t: 1000, root: { advance: 1, rot: -4 }, j: { head: -12, jaw: 3, tail1: -18, tail2: -24, tail3: -20 } },
    { t: 1240, root: { advance: 0.96, rot: 4 }, j: { head: 12, jaw: 3, tail1: 18, tail2: 24, tail3: 20 } },
    { t: 1500, root: { advance: 0.6, lift: 4 }, j: { ...legs([18], [-18, 14], [-16, 12], [14]), jaw: 8 } },
    { t: 1800, root: { advance: 0.45, rot: -7 }, j: { ...legs([-14], [10]), neck: -10, head: -20, jaw: 48, tail1: 18, tail2: 24, tail3: 20 } },
  ], [up("leap", ALL, 230, 850), up("rear", FRONT, 0, 760), up("leap", ALL, 1240, 1800), up("rear", FRONT, 1500)]),
  // Rolls over sideways and ends belly-up, legs in the air. A long animal cartwheeling would read as flying.
  knockdown: clip("knockdown", 1400, 720, "ground", 1400, [
    { t: 0 },
    { t: 120, ease: "out", root: { shift: -9, rot: -8 }, j: { ...legs([-20, 20]), head: -20, jaw: 34, tail1: -12 } },
    { t: 380, ease: "out", root: { shift: -18, lift: 14, rot: -10, sy: 0.5 }, j: { ...legs([-50, 30], [-30, 30], [-30, 20], [-20, 20]), head: -10, jaw: 38, tail1: -16, tail2: -20 }, eyes: "dazed" },
    { t: 500, ease: "linear", root: { shift: -23, lift: 14, rot: -6, sy: -0.5 }, j: { ...legs([-44, 28], [-20, 20], [-20, 16], [-14, 14]), head: -4, jaw: 36, tail1: -8, tail2: -10 }, eyes: "dazed" },
    { t: 720, ease: "in", root: { shift: -28, sy: -1 }, j: { ...legs([-30, 26], [24, -20], [6, 10], [-6, 8]), head: 8, jaw: 18, tail1: 10, tail2: 14, tail3: 12 }, eyes: "dazed" },
    { t: 880, ease: "out", root: { shift: -30, lift: 8, sy: -1 }, j: { ...legs([-44, 20], [36, -16], [18, 6], [-18, 6]), head: 2, jaw: 24, tail1: 4, tail2: 6 }, eyes: "dazed" },
    { t: 1040, ease: "in", root: { shift: -31, sy: -1 }, j: { ...legs([-24, 34], [18, -26], [2, 14], [-2, 10]), head: 8, jaw: 20, tail1: 12, tail2: 16, tail3: 14 }, eyes: "dazed" },
    { t: 1400, root: { shift: -31, sy: -1 }, j: { ...legs([-16, 40], [12, -32], [10, 18], [-8, 16]), head: 10, jaw: 24, tail1: 14, tail2: 18, tail3: 16 }, eyes: "dazed" },
  ], [up("fall", ALL, 0)]),
  hit: clip("hit", 520, 110, "hit", 230, [
    { t: 0 },
    { t: 110, ease: "out", root: { shift: -10, rot: -7, sx: 0.95, sy: 1.05 }, j: { ...legs([-20, 16], [-10]), head: -18, jaw: 30, tail1: -16, tail2: -12 } },
    { t: 230, root: { shift: -13, rot: -4 }, j: { head: -10, jaw: 18, tail1: 8, tail2: 12 } },
    { t: 520 },
  ], [up("recoil", FRONT, 0, 520)]),
  grappled: clip("grappled", 1500, 500, "hit", 1040, [
    { t: 0 },
    { t: 250, root: { advance: 0.4, sy: 0.93 }, j: { head: -6, jaw: 14 } },
    { t: 500, root: { advance: 1, rot: 4 }, j: { ...legs([26, -16], [20, -14], [20], [16]), neck: -6, head: -16, jaw: 40, tail1: 14, tail2: 18 } },
    { t: 760, root: { advance: 0.98, rot: 6 }, j: { ...legs([-10], [30, -20]), head: -6, jaw: 28, tail1: -16, tail2: -20, tail3: -18 } },
    { t: 1040, root: { advance: 1, rot: 3 }, j: { ...legs([22, -12], [12]), neck: -6, head: -18, jaw: 36, tail1: 14, tail2: 16, tail3: 14 } },
    { t: 1500 },
  ]),
  // Jaws wide, tail lashing.
  threat: clip("threat", 1800, 620, "plant", 1400, [
    { t: 0 },
    { t: 320, root: { advance: 0.14, sy: 0.92 }, j: { head: 4, tail1: -10, tail2: -14 } },
    { t: 620, ease: "out", root: { advance: 0.3, rot: -5 }, j: { neck: -10, head: -18, jaw: 56, tail1: 16, tail2: 22, tail3: 24 } },
    { t: 1000, root: { advance: 0.3, rot: -4 }, j: { neck: -8, head: -14, jaw: 44, tail1: -14, tail2: -18, tail3: -16 } },
    { t: 1400, root: { advance: 0.32, rot: -5 }, j: { neck: -10, head: -18, jaw: 54, tail1: 14, tail2: 18, tail3: 20 } },
    { t: 1800, root: { advance: 0.3 }, j: { neck: -4, head: -6, jaw: 14 } },
  ]),
  flee: clip("flee", 1700, 140, "plant", 1700, [
    { t: 0 },
    { t: 140, root: { shift: -4, sy: 0.9 }, j: { head: 4, tail1: 8 } },
    { t: 240, ease: "linear", root: { shift: -8, sx: 0.08 }, j: { head: 4 } },
    { t: 340, ease: "linear", root: { shift: -14, sx: -1 }, j: { head: 6, tail1: -8 } },
    { t: 620, root: { shift: -28, sx: -1, lift: 2 }, j: { ...legs([-30, 36], [16], [18], [-22, 18]), head: 8, tail1: 8, tail2: -12 } },
    { t: 900, root: { shift: -38, sx: -1 }, j: { ...legs([-10, 34], [-26, 20], [-28, 18], [18]), head: 10, tail1: -8, tail2: 12 } },
    { t: 1180, root: { shift: -52, sx: -1, lift: 2 }, j: { ...legs([-30, 36], [16], [18], [-22, 18]), head: 8, tail1: 8, tail2: -10 } },
    { t: 1450, root: { shift: -62, sx: -1 }, j: { ...legs([-8, 32], [-20, 14]), head: 10, tail1: -6, tail2: 8 } },
    { t: 1700, root: { shift: -68, sx: -1 }, j: { ...legs([-16, 34]), head: 9 } },
  ], [up("stride", ["nf", "fh"], 340, 900), up("stride", ["nh", "ff"], 620, 1180), up("stride", ["nf", "fh"], 900, 1450), up("stride", ["nh", "ff"], 1180, 1700)]),
};

/** Heavy gait and inertia, shared by elephant, rhino and hippo: only joints all three have. */
const HEAVY: Record<ActionName, Clip> = {
  approach: clip("approach", 1400, 1100, "plant", 1400, [
    { t: 0 },
    { t: 280, root: { advance: 0.1, lift: 2 }, j: { ...legs([-20, 30], [12], [10], [-12, 14]), head: 3, tail1: 8 } },
    { t: 560, root: { advance: 0.22 }, j: { ...legs([-10], [-16, 22], [-22, 32], [12]), head: -2, tail1: -6 } },
    { t: 840, root: { advance: 0.34, lift: 2 }, j: { ...legs([10], [-6, 14], [-8], [8]), head: 3, tail1: 8 } },
    { t: 1100, ease: "in", root: { advance: 0.45 }, j: { head: 8 } },
    { t: 1400, root: { advance: 0.45 } },
  ], [up("stride", ["nf", "fh"], 0, 560), up("stride", ["ff"], 280, 840), up("stride", ["nh"], 280, 1100)]),
  retreat: clip("retreat", 1400, 1100, "plant", 1400, [
    { t: 0 },
    { t: 280, ease: "linear", root: { shift: -7, lift: 2 }, j: { ...legs([14, 8], [18], [-10, 18], [-10, 12]), neck: -6, head: -6, tail1: 14 } },
    { t: 560, root: { shift: -14 }, j: { ...legs([-10, 14], [-12, 16], [16], [16]), neck: -6, head: -4, tail1: 6 } },
    { t: 840, root: { shift: -21, lift: 2 }, j: { ...legs([12, 8], [16], [-10, 14], [-8, 10]), neck: -4, head: -5, tail1: 14 } },
    { t: 1100, root: { shift: -26 }, j: { head: -3 } },
    { t: 1400, root: { shift: -26 } },
  ], [up("stride", ["ff", "fh"], 0, 560), up("stride", ["nf", "nh"], 280, 840), up("stride", ["ff", "fh"], 560, 1100)]),
  charge: clip("charge", 1500, 850, "hit", 1030, [
    { t: 0 },
    { t: 320, root: { advance: -0.04, sy: 0.96 }, j: { ...legs([-8, 8], [14, -10]), neck: 16, head: 12, tail1: 24, tail2: 10 } },
    { t: 580, ease: "in", root: { advance: 0.5, lift: 4 }, j: { ...legs([-34, 46], [18], [18], [-24, 24]), neck: 18, head: 10, tail1: 34, tail2: 14 } },
    { t: 850, ease: "out", root: { advance: 1, rot: -4 }, j: { ...legs([-24, 6], [18], [-12], [10]), neck: -6, head: -16, jaw: 14, tail1: 40, tail2: 18 } },
    { t: 1030, root: { advance: 1, rot: -5 }, j: { ...legs([-20, 6], [16], [-10], [8]), neck: -10, head: -18, jaw: 14, tail1: 26 } },
    { t: 1300, ease: "linear", root: { advance: 0.35, lift: 3 }, j: { ...legs([14], [-10, 18], [-10, 16], [10]), tail1: 8 } },
    { t: 1500, ease: "linear" },
  ], [up("stride", ["nf", "fh"], 320, 850), up("stride", ["nh", "ff"], 1030, 1500)]),
  bite: clip("bite", 1200, 620, "hit", 780, [
    { t: 0 },
    { t: 300, root: { advance: 0.1, rot: -3 }, j: { ...legs([-14, 22]), neck: -14, head: -12, jaw: 20, tail1: 18 } },
    { t: 620, ease: "snap", root: { advance: 1 }, j: { ...legs([-18, 4], [14]), neck: 10, head: 6, jaw: 4 } },
    { t: 780, root: { advance: 0.99 }, j: { ...legs([-14, 4], [12]), neck: -6, head: -10, jaw: 6, tail1: 20 } },
    { t: 1200 },
  ]),
  dodge: clip("dodge", 1100, 700, "land", 700, [
    { t: 0 },
    { t: 220, root: { sx: 1.04, sy: 0.93 }, j: { ...legs([-6, 16], [12, -18]), neck: 8 } },
    { t: 480, ease: "out", root: { shift: -24, lift: 14, rot: -7 }, j: { ...legs([-30, 42], [-18, 28], [-20, 30], [-12, 20]), neck: -10, head: -12, tail1: 30, tail2: 16 } },
    { t: 700, ease: "in", root: { shift: -32, sx: 1.04, sy: 0.94 }, j: { ...legs([-12, 8], [12, -12]), neck: 6, head: 4, tail1: 10 } },
    { t: 920, root: { shift: -15, lift: 4 }, j: { ...legs([-10, 16], [-10, 14]) } },
    { t: 1100 },
  ], [up("leap", ALL, 130, 790), up("leap", ALL, 610, 1100)]),
  grapple: clip("grapple", 1500, 600, "hit", 1120, [
    { t: 0 },
    { t: 260, root: { advance: 0.4 }, j: { ...legs([-14, 20]), neck: -6, head: -8 } },
    { t: 600, root: { advance: 1, rot: -3 }, j: { ...legs([-18, 4], [20, -4], [-8], [14]), neck: 8, head: 4, jaw: 12, tail1: 26 } },
    { t: 860, root: { advance: 1.03, rot: -7 }, j: { ...legs([-28, 26], [24, -8]), neck: -8, head: -12, jaw: 16, tail1: 38 } },
    { t: 1120, root: { advance: 0.97, rot: 2 }, j: { ...legs([-10, 2], [16]), neck: 10, head: 8, jaw: 8, tail1: 16 } },
    { t: 1500 },
  ]),
  finish: clip("finish", 2000, 950, "hit", 1200, [
    { t: 0 },
    { t: 420, root: { rot: -11 }, j: { ...legs([-50, 74], [8, -8], [-30, 52], [4]), neck: -14, head: -12, jaw: 22, tail1: 34, tail2: 16 } },
    { t: 660, root: { advance: 0.36, lift: 2, rot: -14 }, j: { ...legs([-64, 80], [12, -12], [-44, 62], [8]), neck: -16, head: -14, jaw: 24, tail1: 40 } },
    { t: 950, ease: "in", root: { advance: 1, rot: 6, sx: 1.03, sy: 0.95 }, j: { ...legs([-14, 4], [14], [-6], [8]), neck: 8, head: 6, jaw: 10, tail1: 10 } },
    { t: 1200, root: { advance: 1 }, j: { ...legs([-12, 2], [10]), neck: 4, head: 2 } },
    { t: 1600, root: { advance: 0.55, lift: 3 }, j: { ...legs([14], [-12, 18], [-12, 18], [10]) } },
    { t: 2000, root: { advance: 0.45, rot: -5 }, j: { ...legs([-10], [6]), neck: -14, head: -16, jaw: 20, tail1: 36, tail2: 18 } },
  ], [up("rear", FRONT, 0, 950), up("stride", ["nh", "ff"], 1200, 2000)]),
  // Too heavy to tumble: the knees give and it lands flat on its belly, legs splayed.
  knockdown: clip("knockdown", 1600, 820, "ground", 1600, [
    { t: 0 },
    { t: 140, ease: "out", root: { shift: -6, rot: -6 }, j: { ...legs([-20, 30]), neck: -16, head: -14, jaw: 20, tail1: 30 } },
    { t: 460, root: { shift: -10, rot: 7 }, j: { ...legs([-30, 84], [20, -10], [-20, 66], [16, -8]), neck: 2, head: 4, jaw: 14, tail1: 40 }, eyes: "dazed" },
    { t: 820, ease: "in", root: { shift: -12, rot: 2, sx: 1.06, sy: 0.9 }, j: { ...legs([-56, -26], [56, 22], [-48, -30], [48, 26]), neck: 20, head: 16, jaw: 14, tail1: -20 }, eyes: "dazed" },
    { t: 970, ease: "out", root: { shift: -13, lift: 6, rot: 2 }, j: { ...legs([-50, -24], [50, 20], [-42, -28], [42, 24]), neck: 12, head: 8, jaw: 16, tail1: -6 }, eyes: "dazed" },
    { t: 1120, ease: "in", root: { shift: -13, rot: 2, sx: 1.03, sy: 0.93 }, j: { ...legs([-58, -26], [58, 22], [-50, -30], [50, 26]), neck: 22, head: 18, jaw: 16, tail1: -24, tail2: -12 }, eyes: "dazed" },
    { t: 1600, root: { shift: -13, rot: 2, sx: 1.03, sy: 0.93 }, j: { ...legs([-60, -26], [60, 22], [-52, -30], [52, 26]), neck: 24, head: 20, jaw: 18, tail1: -28, tail2: -14 }, eyes: "dazed" },
  ], [up("fall", ALL, 0)]),
  hit: clip("hit", 520, 110, "hit", 230, [
    { t: 0 },
    { t: 110, ease: "out", root: { shift: -6, rot: -4, sx: 0.97, sy: 1.02 }, j: { ...legs([-12, 18]), neck: -12, head: -10, jaw: 16, tail1: 30 } },
    { t: 230, root: { shift: -8, rot: -3 }, j: { neck: -8, head: -6, jaw: 10, tail1: 18 } },
    { t: 520 },
  ]),
  grappled: clip("grappled", 1500, 600, "hit", 1120, [
    { t: 0 },
    { t: 280, root: { advance: 0.4, sy: 0.97 }, j: { neck: -4 } },
    { t: 600, root: { advance: 1, rot: 2 }, j: { ...legs([12, 14], [16, -14], [8, 10], [12, -10]), neck: -12, head: -12, jaw: 18, tail1: 30 } },
    { t: 860, root: { advance: 0.98, rot: 4 }, j: { ...legs([16, 20], [20, -18]), neck: -4, head: 6, jaw: 20, tail1: 12 } },
    { t: 1120, root: { advance: 1, rot: 2 }, j: { ...legs([10, 12], [14, -12]), neck: -12, head: -10, jaw: 14, tail1: 28 } },
    { t: 1500 },
  ]),
  threat: clip("threat", 2000, 700, "plant", 1500, [
    { t: 0 },
    { t: 360, root: { advance: 0.14 }, j: { ...legs([-10, 16]), neck: 8, head: 6, tail1: 14 } },
    { t: 700, ease: "linear", root: { advance: 0.3, rot: -8 }, j: { ...legs([-30, 46], [8, -8]), neck: -16, head: -18, jaw: 24, tail1: 36, tail2: 16 } },
    { t: 1100, root: { advance: 0.32 }, j: { neck: -8, head: -10, jaw: 16, tail1: 20 } },
    { t: 1500, root: { advance: 0.32, rot: -5 }, j: { ...legs([-18, 28]), neck: -16, head: -16, jaw: 22, tail1: 34, tail2: 14 } },
    { t: 2000, root: { advance: 0.3 }, j: { neck: -6, head: -6, jaw: 8, tail1: 18 } },
  ], [up("rear", ["nf"], 360, 1100), up("rear", ["nf"], 1100, 2000)]),
  flee: clip("flee", 1900, 160, "plant", 1900, [
    { t: 0 },
    { t: 160, root: { shift: -3, sy: 0.96 }, j: { neck: 10, head: 8 } },
    { t: 280, ease: "linear", root: { shift: -6, sx: 0.08 }, j: { neck: 10, head: 8 } },
    { t: 400, ease: "linear", root: { shift: -10, sx: -1 }, j: { neck: 14, head: 10, tail1: -16 } },
    { t: 720, root: { shift: -20, sx: -1, lift: 3 }, j: { ...legs([-22, 34], [12], [14], [-14, 14]), neck: 16, head: 12, tail1: -18 } },
    { t: 1040, root: { shift: -28, sx: -1 }, j: { ...legs([-10, 30], [-14, 16], [-16, 20], [12]), neck: 18, head: 14, tail1: -16 } },
    { t: 1360, root: { shift: -38, sx: -1, lift: 3 }, j: { ...legs([-22, 34], [12], [14], [-14, 14]), neck: 14, head: 10, tail1: -18 } },
    { t: 1650, root: { shift: -46, sx: -1 }, j: { ...legs([-8, 28], [-12, 14]), neck: 18, head: 14, tail1: -20 } },
    { t: 1900, root: { shift: -52, sx: -1 }, j: { ...legs([-14, 30]), neck: 16, head: 12, tail1: -20 } },
  ], [up("stride", ["nf"], 400), up("stride", ["fh"], 400, 1040), up("stride", ["nh", "ff"], 720, 1360), up("stride", ["fh"], 1040, 1650), up("stride", ["nh", "ff"], 1360, 1900)]),
};

/**
 * The orca's family: no legs, so everything is the tail beating, the fins and the body's pitch.
 * A negative lift dives; a positive one breaches.
 */
function wave(amp: number, phase: number): Record<string, number> {
  return { tail1: amp * Math.sin(phase), tail2: amp * 1.3 * Math.sin(phase - 1), tail3: amp * 1.5 * Math.sin(phase - 2), fin: amp * 0.6 * Math.cos(phase), farfin: amp * 0.6 * Math.cos(phase) };
}

const SWIMMER: Record<ActionName, Clip> = {
  approach: clip("approach", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 240, root: { advance: 0.1 }, j: wave(14, 0.8) },
    { t: 480, root: { advance: 0.23 }, j: wave(14, 2.6) },
    { t: 720, root: { advance: 0.37 }, j: wave(14, 4.4) },
    { t: 900, root: { advance: 0.45 }, j: wave(8, 6) },
    { t: 1200, root: { advance: 0.45 } },
  ]),
  retreat: clip("retreat", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 250, root: { shift: -9, rot: -5 }, j: { ...wave(14, 1), head: -8 } },
    { t: 550, root: { shift: -20, rot: -4 }, j: { ...wave(14, 3), head: -8 } },
    { t: 900, root: { shift: -32 }, j: { ...wave(8, 5), head: -5 } },
    { t: 1200, root: { shift: -32 } },
  ]),
  charge: clip("charge", 1300, 700, "hit", 860, [
    { t: 0 },
    { t: 280, root: { advance: -0.05, sx: 0.97 }, j: { ...wave(22, 1.2), head: 8 } },
    { t: 500, ease: "out", root: { advance: 0.66, lift: 5, sx: 1.08 }, j: { ...wave(18, 3), head: 4, jaw: 14 } },
    { t: 700, ease: "in", root: { advance: 1, rot: 4 }, j: { ...wave(10, 5), neck: 4, head: 8, jaw: 10 } },
    { t: 860, root: { advance: 0.98 }, j: { head: -4, jaw: 6, tail1: 8 } },
    { t: 1100, root: { advance: 0.4 }, j: wave(14, 2) },
    { t: 1300 },
  ]),
  bite: clip("bite", 1300, 640, "hit", 1010, [
    { t: 0 },
    { t: 320, root: { advance: 0.14, rot: -7 }, j: { ...wave(12, 1), neck: -8, head: -12, jaw: 34 } },
    { t: 540, root: { advance: 0.86, lift: 4 }, j: { ...wave(14, 3), head: -6, jaw: 32 } },
    { t: 640, ease: "snap", root: { advance: 1 }, j: { neck: 4, head: 4, jaw: 2, tail1: -6 } },
    { t: 760, root: { advance: 1, rot: -4 }, j: { ...wave(10, 2), head: -10, jaw: 2 } },
    { t: 890, root: { advance: 1, rot: 4 }, j: { ...wave(10, 5), head: 10, jaw: 3 } },
    { t: 1010, root: { advance: 0.98 }, j: { head: -4, jaw: 2 } },
    { t: 1300 },
  ]),
  dodge: clip("dodge", 1100, 700, "land", 870, [
    { t: 0 },
    { t: 180, root: { sy: 0.92 }, j: wave(12, 1) },
    { t: 420, ease: "out", root: { shift: -30, lift: 36, rot: -24 }, j: { ...wave(24, 2), head: -8, jaw: 18 } },
    { t: 700, ease: "in", root: { shift: -40, rot: 14, sy: 0.95 }, j: wave(18, 4) },
    { t: 870, root: { shift: -36 }, j: wave(8, 5) },
    { t: 1100 },
  ]),
  grapple: clip("grapple", 1500, 500, "hit", 1040, [
    { t: 0 },
    { t: 260, root: { advance: 0.4 }, j: { ...wave(14, 1), head: -8, jaw: 32 } },
    { t: 500, ease: "snap", root: { advance: 1 }, j: { head: 4, jaw: 4 } },
    { t: 760, root: { advance: 1.03, rot: -7 }, j: { ...wave(20, 2), head: -12, jaw: 4 } },
    { t: 1040, root: { advance: 0.97, rot: 5 }, j: { ...wave(20, 5), head: 10, jaw: 4 } },
    { t: 1500 },
  ]),
  finish: clip("finish", 1800, 760, "hit", 1240, [
    { t: 0 },
    { t: 320, root: { advance: 0.08, lift: -10, rot: -14 }, j: { ...wave(22, 1), jaw: 20 } },
    { t: 580, ease: "out", root: { advance: 0.7, lift: 40, rot: -30 }, j: { ...wave(18, 3), head: -8, jaw: 36 } },
    { t: 760, ease: "snap", root: { advance: 1, rot: 10 }, j: { neck: 4, head: 6, jaw: 6, tail1: 14 } },
    { t: 1000, root: { advance: 1, rot: -6 }, j: { ...wave(12, 2), head: -12, jaw: 3 } },
    { t: 1240, root: { advance: 0.96, rot: 6 }, j: { ...wave(12, 5), head: 10, jaw: 3 } },
    { t: 1500, root: { advance: 0.6, lift: 14, rot: -12 }, j: wave(18, 3) },
    { t: 1800, root: { advance: 0.45, rot: -10 }, j: { head: -10, jaw: 30, tail1: 16, tail2: 20 } },
  ]),
  knockdown: clip("knockdown", 1400, 720, "ground", 1400, [
    { t: 0 },
    { t: 120, ease: "out", root: { shift: -10, rot: -9 }, j: { head: -14, jaw: 26, tail1: -14 } },
    { t: 380, ease: "out", root: { shift: -18, lift: 14, rot: -10, sy: 0.5 }, j: { ...wave(16, 1), jaw: 30 }, eyes: "dazed" },
    { t: 500, ease: "linear", root: { shift: -23, lift: 14, sy: -0.5 }, j: { ...wave(14, 2), jaw: 28 }, eyes: "dazed" },
    { t: 720, ease: "in", root: { shift: -28, sy: -1 }, j: { ...wave(12, 3), jaw: 18 }, eyes: "dazed" },
    { t: 1040, ease: "in", root: { shift: -31, sy: -1 }, j: { ...wave(8, 4), jaw: 20 }, eyes: "dazed" },
    { t: 1400, root: { shift: -31, sy: -1 }, j: { head: 8, jaw: 22, tail1: 10, tail2: 14, tail3: 12 }, eyes: "dazed" },
  ]),
  hit: clip("hit", 520, 110, "hit", 230, [
    { t: 0 },
    { t: 110, ease: "out", root: { shift: -10, rot: -7, sx: 0.95, sy: 1.05 }, j: { ...wave(18, 1), head: -14, jaw: 24 } },
    { t: 230, root: { shift: -13, rot: -4 }, j: { ...wave(10, 3), head: -8, jaw: 14 } },
    { t: 520 },
  ]),
  grappled: clip("grappled", 1500, 500, "hit", 1040, [
    { t: 0 },
    { t: 250, root: { advance: 0.4 }, j: { head: -6, jaw: 12 } },
    { t: 500, root: { advance: 1, rot: 5 }, j: { ...wave(20, 1), head: -14, jaw: 30 } },
    { t: 760, root: { advance: 0.98, rot: 7 }, j: { ...wave(22, 3), head: -4, jaw: 22 } },
    { t: 1040, root: { advance: 1, rot: 4 }, j: { ...wave(20, 5), head: -14, jaw: 28 } },
    { t: 1500 },
  ]),
  threat: clip("threat", 1800, 620, "plant", 1400, [
    { t: 0 },
    { t: 320, root: { advance: 0.14, lift: -8 }, j: wave(16, 1) },
    { t: 620, ease: "out", root: { advance: 0.3, lift: 18, rot: -20 }, j: { ...wave(18, 3), head: -10, jaw: 34 } },
    { t: 1000, root: { advance: 0.3, rot: 6 }, j: { ...wave(24, 5), jaw: 16 } },
    { t: 1400, root: { advance: 0.32, lift: 6, rot: -10 }, j: { ...wave(16, 7), head: -8, jaw: 30 } },
    { t: 1800, root: { advance: 0.3 }, j: { jaw: 8 } },
  ]),
  flee: clip("flee", 1700, 140, "plant", 1700, [
    { t: 0 },
    { t: 140, root: { shift: -4, sy: 0.92 }, j: { head: 8 } },
    { t: 240, ease: "linear", root: { shift: -8, sx: 0.08 }, j: { head: 8 } },
    { t: 340, ease: "linear", root: { shift: -14, sx: -1 }, j: { ...wave(10, 1), head: 10 } },
    { t: 700, root: { shift: -30, sx: -1, lift: -6 }, j: { ...wave(14, 3), head: 12 } },
    { t: 1100, root: { shift: -46, sx: -1, lift: -10 }, j: { ...wave(14, 5), head: 14 } },
    { t: 1700, root: { shift: -68, sx: -1, lift: -12 }, j: { ...wave(10, 7), head: 12 } },
  ]),
};

/**
 * A knuckle-walker: the forelimbs are arms, the hands are fists, and the figure can come up onto its hind legs.
 * Negative arm angles swing the hand forward and up; the family reads as a big ape, with the same four limbs
 * and timings as the others so the feet, grips and stances need nothing of their own.
 */
const PRIMATE: Record<ActionName, Clip> = {
  approach: clip("approach", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 220, root: { advance: 0.1, lift: 3, rot: -3 }, j: { ...legs([-24, 10], [14, -8], [12], [-16, 10]), neck: 6, head: -2 } },
    { t: 450, root: { advance: 0.22, rot: -2 }, j: { ...legs([-10, 6], [-12, 8], [-24, 10], [12]), neck: 4 } },
    { t: 680, root: { advance: 0.34, lift: 3, rot: -3 }, j: { ...legs([12], [-14, 10], [-12, 6], [10]), neck: 6, head: -2 } },
    { t: 900, root: { advance: 0.45 }, j: { ...legs([-6], [6]), neck: 4 } },
    { t: 1200, root: { advance: 0.45 } },
  ], [up("stride", ["nf", "fh"], 0, 450), up("stride", ["ff"], 220, 680), up("stride", ["nh"], 220, 900)]),
  retreat: clip("retreat", 1200, 900, "plant", 1200, [
    { t: 0 },
    { t: 220, root: { shift: -8, lift: 3 }, j: { ...legs([16, 8], [18, -8], [-10, 14], [-12]), neck: 12, head: -8 } },
    { t: 450, root: { shift: -18 }, j: { ...legs([-12, 10], [-12, 12], [16], [16]), neck: 12, head: -8 } },
    { t: 700, root: { shift: -28, lift: 3 }, j: { ...legs([16, 8], [18, -8], [-10, 12], [-10]), neck: 10, head: -6 } },
    { t: 900, root: { shift: -34 }, j: { neck: 6, head: -4 } },
    { t: 1200, root: { shift: -34 } },
  ], [up("stride", ["ff", "fh"], 0, 450), up("stride", ["nf", "nh"], 220, 700), up("stride", ["ff", "fh"], 450, 900)]),
  // A swinging knuckle: it gathers low, throws itself up and forward, and the near fist leads.
  charge: clip("charge", 1300, 720, "hit", 900, [
    { t: 0 },
    { t: 280, root: { advance: -0.04, sx: 1.04, sy: 0.9, rot: 4 }, j: { ...legs([34, -16], [22, -30, 14], [-10, 10], [20, -26, 12]), neck: 12, head: -6, jaw: 12 } },
    { t: 520, ease: "out", root: { advance: 0.6, lift: 12, rot: -16, sx: 1.06, sy: 0.96 }, j: { ...legs([-70, -20], [30, -10], [-30, 8], [20, -6]), neck: -4, head: -8, jaw: 30 } },
    { t: 720, ease: "in", root: { advance: 1, lift: 4, rot: -4 }, j: { ...legs([-84, -26, -8], [20, 6], [-24, 6], [14, 6]), neck: 34, head: 26, jaw: 16 } },
    { t: 900, ease: "out", root: { advance: 0.98, rot: 0 }, j: { ...legs([-40, -10], [-6, 12], [-10, 6]), neck: 10, head: 2, jaw: 10 } },
    { t: 1100, ease: "linear", root: { advance: 0.45, lift: 3 }, j: { ...legs([10, 8], [-14, 14], [-10, 8], [10]) } },
    { t: 1300 },
  ], [up("leap", FRONT, 190, 990), up("leap", HIND, 380, 620)]),
  bite: clip("bite", 1200, 620, "hit", 850, [
    { t: 0 },
    { t: 300, root: { advance: 0.12, sy: 1.02, rot: -10 }, j: { ...legs([-10, 8], [12, -10], [-10, 6]), neck: -22, head: -14, jaw: 44 } },
    { t: 520, root: { advance: 0.8, lift: 3, rot: -6 }, j: { ...legs([-14, 8], [14, -10], [-12], [10, -8]), neck: -10, head: -8, jaw: 42 } },
    { t: 620, ease: "snap", root: { advance: 1, rot: 2 }, j: { ...legs([-10, 6], [10, -6], [-8]), neck: 12, head: 10, jaw: 4 } },
    { t: 740, root: { advance: 1 }, j: { ...legs([-10, 6], [10, -6]), neck: 8, head: -6, jaw: 6 } },
    { t: 850, root: { advance: 0.98 }, j: { ...legs([-8, 6], [8]), neck: 10, head: 8, jaw: 8 } },
    { t: 1200 },
  ]),
  dodge: clip("dodge", 1100, 700, "land", 870, [
    { t: 0 },
    { t: 180, root: { sx: 1.07, sy: 0.88 }, j: { ...legs([20, -10], [26, -40, 20], [14], [22, -36, 18]), neck: 14, head: 4 } },
    { t: 420, ease: "out", root: { shift: -30, lift: 34, rot: -14 }, j: { ...legs([-40, 30], [-30, 44, -18], [-30, 20], [-22, 36]), neck: -6, head: 8, jaw: 16 } },
    { t: 700, ease: "in", root: { shift: -40, sx: 1.05, sy: 0.9 }, j: { ...legs([-22, 12], [16, -28, 14], [-16, 10], [12, -22]), neck: 10, head: -6 } },
    { t: 870, root: { shift: -36 }, j: { neck: 4, head: -2 } },
    { t: 990, root: { shift: -16, lift: 5 }, j: { ...legs([-16, 20], [-12, 18]) } },
    { t: 1100 },
  ], [up("leap", ALL, 90, 790), up("leap", ALL, 790, 1100)]),
  // Up on its hind legs, both arms out in front to close on whatever is there.
  grapple: clip("grapple", 1400, 520, "hit", 1000, [
    { t: 0 },
    { t: 220, root: { advance: 0.25, sy: 0.94, rot: -8 }, j: { ...legs([-30, -10], [22, -36, 18], [-30, -10], [18, -30, 14]), neck: 8 } },
    { t: 520, ease: "in", root: { advance: 1, rot: -50 }, j: { ...legs([-86, -22, 6], [40, -20], [-92, -24, 6], [36, -18]), neck: -6, head: 8, jaw: 22 } },
    { t: 760, root: { advance: 1.03, rot: -46 }, j: { ...legs([-78, -26], [38, -22], [-84, -28], [34, -20]), neck: -4, head: 4, jaw: 14 } },
    { t: 1000, root: { advance: 0.95, rot: -52 }, j: { ...legs([-90, -20], [42, -20], [-86, -24], [38, -18]), neck: -8, head: 8, jaw: 20 } },
    { t: 1400 },
  ], [up("rear", FRONT, 220, 1400)]),
  // Both fists high over its head, then brought down together.
  finish: clip("finish", 1800, 800, "hit", 1050, [
    { t: 0 },
    { t: 400, root: { advance: 0.15, rot: -44 }, j: { ...legs([-140, -20, 10], [34, -20], [-146, -16, 10], [30, -18]), neck: -14, head: -16, jaw: 40 } },
    { t: 620, ease: "out", root: { advance: 0.7, lift: 12, rot: -40 }, j: { ...legs([-156, -14], [30, -8], [-158, -12], [26, -8]), neck: -16, head: -14, jaw: 44 } },
    { t: 800, ease: "in", root: { advance: 1, lift: 2, rot: -24 }, j: { ...legs([-88, -16], [24, 6], [-94, -14], [22, 6]), neck: -10, head: -8, jaw: 24 } },
    { t: 1050, root: { advance: 1, rot: -18 }, j: { ...legs([-44, -8], [16], [-50, -8], [14]), neck: 10, head: 8, jaw: 8 } },
    { t: 1400, root: { advance: 0.62, lift: 3, rot: -8 }, j: { ...legs([-14, 8], [-12, 14], [-16], [-10, 12]), neck: 4 } },
    { t: 1800, root: { advance: 0.45 }, j: { ...legs([-10], [8], [-8]), neck: -10, head: -8, jaw: 30 } },
  ], [up("rear", FRONT, 0, 1400), up("leap", HIND, 480, 1100)]),
  // Knocked back on its heels and over onto its back, arms and legs in the air.
  knockdown: clip("knockdown", 1400, 720, "ground", 1400, [
    { t: 0 },
    { t: 120, ease: "out", root: { shift: -10, rot: -10 }, j: { ...legs([-24, 20], [8], [-20, 16]), neck: -20, head: -16, jaw: 26 } },
    { t: 420, ease: "out", root: { shift: -24, lift: 18, rot: -96, sx: 0.85 }, j: { ...legs([-70, 30], [-40, 40], [-60, 24], [-30, 30]), neck: -10, head: -6, jaw: 30 }, eyes: "dazed" },
    { t: 720, ease: "in", root: { shift: -34, rot: -180 }, j: { ...legs([-40, 40], [-30, 44], [10, 30], [14, 20]), neck: 4, head: 8, jaw: 18 }, eyes: "dazed" },
    { t: 880, ease: "out", root: { shift: -37, lift: 6, rot: -180 }, j: { ...legs([-52, 34], [-20, 34], [4, 22], [22, 14]), neck: -4, jaw: 24 }, eyes: "dazed" },
    { t: 1040, ease: "in", root: { shift: -38, rot: -180 }, j: { ...legs([-28, 50], [-36, 48], [16, 28], [10, 24]), neck: 8, head: 10, jaw: 22 }, eyes: "dazed" },
    { t: 1400, root: { shift: -38, rot: -180 }, j: { ...legs([-20, 54], [-42, 46], [22, 26], [4, 28]), neck: 14, head: 14, jaw: 26 }, eyes: "dazed" },
  ], [up("fall", ALL, 0)]),
  hit: clip("hit", 520, 110, "hit", 230, [
    { t: 0 },
    { t: 110, ease: "out", root: { shift: -10, rot: -9, sx: 0.94, sy: 1.04 }, j: { ...legs([-18, 22], [-8], [-12, 16]), neck: -18, head: -15, jaw: 22 } },
    { t: 230, root: { shift: -13, rot: -6 }, j: { ...legs([-10, 12], [-6]), neck: -12, head: -8, jaw: 14 } },
    { t: 520 },
  ], [up("recoil", FRONT, 0, 520)]),
  // Held: braced against the grip, both arms pushing, head wrenched away.
  grappled: clip("grappled", 1400, 500, "hit", 1040, [
    { t: 0 },
    { t: 250, root: { advance: 0.4, sy: 0.96 }, j: { ...legs([-10], [12, -16]), neck: -6 } },
    { t: 500, root: { advance: 1, rot: 5 }, j: { ...legs([-40, 12], [20, -26, 14], [-36, 10], [16, -20]), neck: -16, head: -14, jaw: 24 } },
    { t: 760, root: { advance: 0.98, rot: 8 }, j: { ...legs([-46, 16], [24, -30, 16]), neck: -6, head: 8, jaw: 30 } },
    { t: 1040, root: { advance: 1, rot: 4 }, j: { ...legs([-36, 10], [18, -24, 12]), neck: -18, head: -12, jaw: 20 } },
    { t: 1400 },
  ]),
  // Rises on its hind legs, roars and beats its chest with both fists. No blow.
  threat: clip("threat", 1800, 620, "plant", 1400, [
    { t: 0 },
    { t: 320, root: { advance: 0.14, sy: 0.94, rot: -10 }, j: { ...legs([-10, 8], [22, -34, 16], [-10], [18, -28, 12]), neck: 8, head: 6 } },
    { t: 620, ease: "out", root: { advance: 0.3, rot: -56 }, j: { ...legs([-70, -86, -30], [38, -18], [-64, -80, -30], [34, -16]), neck: -14, head: -16, jaw: 44 } },
    { t: 800, root: { advance: 0.3, rot: -54 }, j: { ...legs([-30, -96, -40], [38, -18], [-66, -84, -34], [34, -16]), neck: -10, head: -12, jaw: 36 } },
    { t: 1000, root: { advance: 0.3, rot: -56 }, j: { ...legs([-70, -84, -30], [38, -18], [-26, -100, -42], [34, -16]), neck: -14, head: -16, jaw: 44 } },
    { t: 1200, root: { advance: 0.3, rot: -54 }, j: { ...legs([-32, -96, -40], [38, -18], [-66, -84, -34], [34, -16]), neck: -10, head: -12, jaw: 36 } },
    { t: 1400, root: { advance: 0.3, rot: -56 }, j: { ...legs([-70, -84, -30], [38, -18], [-26, -100, -42], [34, -16]), neck: -14, head: -16, jaw: 44 } },
    { t: 1800, root: { advance: 0.3, rot: -10 }, j: { neck: -4, head: -4, jaw: 8 } },
  ], [up("rear", FRONT, 320, 1700)]),
  // Turns and knuckle-runs away.
  flee: clip("flee", 1700, 140, "plant", 1700, [
    { t: 0 },
    { t: 140, root: { shift: -4, sy: 0.94 }, j: { neck: 12, head: 10 } },
    { t: 300, ease: "linear", root: { shift: -8, sx: 0.08 }, j: { neck: 12, head: 10 } },
    // Turning about takes 220 ms: against its back wall in deep water the head end swings into the wall as it turns, and the stage pushes the body forward as fast.
    { t: 520, ease: "linear", root: { shift: -14, sx: -1 }, j: { neck: 16, head: 12 } },
    { t: 620, root: { shift: -28, sx: -1, lift: 3 }, j: { ...legs([-24, 12], [14, -10], [14], [-14, 10]), neck: 16, head: 12 } },
    { t: 900, root: { shift: -38, sx: -1 }, j: { ...legs([14], [-14, 10], [-24, 12], [14, -10]), neck: 18, head: 14 } },
    { t: 1180, root: { shift: -52, sx: -1, lift: 3 }, j: { ...legs([-24, 12], [14, -10], [14], [-14, 10]), neck: 16, head: 12 } },
    { t: 1450, root: { shift: -62, sx: -1 }, j: { ...legs([14], [-14, 10], [-24, 12], [14, -10]), neck: 18, head: 14 } },
    { t: 1700, root: { shift: -68, sx: -1 }, j: { ...legs([-20, 10]), neck: 18, head: 14 } },
  ], [up("stride", ["nh"], 620, 1180), up("stride", ["nh"], 1180, 1700)]),
};

/**
 * The bears' family: the primate's swing and its two-armed grip, a paw swung in for the blow, but its own threat.
 * It rears on planted hind feet, forepaws hanging in front and roaring, and sways its weight from side to side.
 */
/** A bear that rears keeps its hind feet on the floor: the same angles on both, no hop. */
const levelHind = (c: Clip): Clip => ({
  ...c,
  keys: c.keys.map((k) => {
    const root = k.root?.lift ? { ...k.root, lift: 0 } : k.root;
    if (!k.j) return { ...k, root };
    const j = { ...k.j };
    for (const n of [1, 2, 3]) { const v = j[`nh${n}`]; if (v !== undefined) j[`fh${n}`] = v; else delete j[`fh${n}`]; }
    return { ...k, root, j };
  }),
  // Only the forepaws leave the ground: it rears and comes down on planted hind feet.
  lifts: c.lifts?.filter((l) => l.why !== "leap"),
});

const BEAR: Record<ActionName, Clip> = {
  ...PRIMATE,
  // A swipe: weight back on the hind legs and the near paw cocked high behind the shoulder, then the front of the body comes up and the
  // paw is thrown forward, claws leading. The head stays up and the muzzle forward; the paw is what touches.
  charge: levelHind(clip("charge", 1300, 720, "hit", 900, [
    { t: 0 },
    { t: 280, root: { advance: -0.04, sx: 1.03, sy: 0.92, rot: -10 }, j: { ...legs([64, -34, 8], [26, -30, 14], [22, -24], [26, -30, 14]), neck: -12, head: -8, jaw: 14 } },
    { t: 520, ease: "out", root: { advance: 0.55, rot: -30, sx: 1.03, sy: 0.98 }, j: { ...legs([112, -40, 6], [30, -26, 12], [40, -20], [30, -26, 12]), neck: -18, head: -10, jaw: 30 } },
    { t: 720, ease: "in", root: { advance: 1, rot: -24 }, j: { ...legs([-78, -8, 4], [24, -22, 10], [30, -12], [24, -22, 10]), neck: -14, head: -8, jaw: 26 } },
    { t: 900, ease: "out", root: { advance: 0.98, rot: -16 }, j: { ...legs([-58, -10, 2], [14, -10], [20, -8], [14, -10]), neck: -8, head: -4, jaw: 12 } },
    { t: 1100, ease: "linear", root: { advance: 0.45, rot: -4 }, j: { ...legs([-14, 8], [6], [-8, 6]) } },
    { t: 1300 },
  ], [up("rear", FRONT, 190, 1000)])),
  // Up on its hind legs, forepaws reaching out and down in front to clamp what is there, the head high and the face clear above them.
  grapple: levelHind(clip("grapple", 1400, 520, "hit", 1000, [
    { t: 0 },
    { t: 220, root: { advance: 0.25, sy: 0.94, rot: -12 }, j: { ...legs([-18, -12], [22, -34, 16], [-24, -12], [22, -34, 16]), neck: -6, head: -4 } },
    { t: 520, ease: "inOut", root: { advance: 1, rot: -46 }, j: { ...legs([-30, -20, 4], [34, -22, 6], [-40, -24, 4], [34, -22, 6]), neck: -14, head: -8, jaw: 20 } },
    { t: 760, root: { advance: 1.03, rot: -44 }, j: { ...legs([-28, -24], [34, -22, 6], [-34, -26], [34, -22, 6]), neck: -12, head: -6, jaw: 12 } },
    { t: 1000, root: { advance: 0.95, rot: -48 }, j: { ...legs([-32, -18], [36, -22, 6], [-36, -22], [36, -22, 6]), neck: -14, head: -8, jaw: 18 } },
    { t: 1400 },
  ], [up("rear", FRONT, 220, 1400)])),
  finish: levelHind(PRIMATE.finish),
  // Rears on planted hind feet, forepaws hanging in front and roaring, and sways its weight from side to side. It comes down over 500 ms, slowly
  // enough that a paw on a long arm never moves faster than the stage allows.
  threat: clip("threat", 1800, 620, "plant", 1300, [
    { t: 0 },
    { t: 320, root: { advance: 0.14, sy: 0.94, rot: -10 }, j: { ...legs([-10, 8], [22, -34, 16], [-10], [18, -28, 12]), neck: 8, head: 6 } },
    { t: 620, ease: "out", root: { advance: 0.3, rot: -52 }, j: { ...legs([-62, -44, -16], [38, -18], [-70, -36, -14], [34, -16]), neck: -12, head: -14, jaw: 44 } },
    { t: 960, root: { advance: 0.3, rot: -50 }, j: { ...legs([-50, -54, -20], [38, -18], [-76, -30, -10], [34, -16]), neck: -6, head: -8, jaw: 24 } },
    { t: 1300, root: { advance: 0.3, rot: -52 }, j: { ...legs([-68, -40, -14], [38, -18], [-58, -50, -18], [34, -16]), neck: -12, head: -14, jaw: 42 } },
    { t: 1800, root: { advance: 0.3, rot: -10 }, j: { neck: -4, head: -4, jaw: 8 } },
  ], [up("rear", FRONT, 320, 1700)]),
  // Turns over a little more slowly than an ape: a bear's hips swing a long way.
  flee: { ...PRIMATE.flee, keys: PRIMATE.flee.keys.map((k) => (k.t === 300 ? { ...k, t: 320 } : k.t === 460 ? { ...k, t: 520 } : k)) },
};

const FAMILY: Record<Family, Record<ActionName, Clip>> = { feline: FELINE, reptile: REPTILE, heavy: HEAVY, swimmer: SWIMMER, primate: PRIMATE, bear: BEAR };

/**
 * The fast stretches of each action, in clip time, as measured on the bouts the stage plays: the joints that
 * really move faster than 1% of the stage per 5 ms, and when, with about 50 ms to spare either side. A blow
 * and its wind-up carry the whole figure ("body"); a turn to run, the same; a leap or a snapping jaw only the
 * head. What isn't listed for a species never moves that fast. A reaction starts at clip time 0 and waits
 * there until the blow lands, so its windows start just after it.
 */
const BODY = ["body"] as const, HEAD = ["head"] as const;
const quick = (why: Quick["why"], from: number, to: number, joints: readonly string[] = BODY): Quick => ({ from, to, why, joints });
const QUICK: Record<Family, Partial<Record<ActionName, Quick[]>>> = {
  feline: {
    charge: [quick("strike", 222, 772)],
    bite: [quick("strike", 322, 670)],
    finish: [quick("strike", 130, 850)],
    grapple: [quick("strike", 255, 440)],
    dodge: [quick("leap", 130, 240, HEAD)],
    flee: [quick("turn", 90, 200, HEAD)],
    hit: [quick("impact", 1, 50, HEAD)],
    knockdown: [quick("impact", 1, 760)],
  },
  reptile: {
    charge: [quick("strike", 218, 402)],
    bite: [quick("strike", 342, 690)],
    finish: [quick("strike", 273, 810)],
    dodge: [quick("leap", 146, 263, HEAD)],
    flee: [quick("turn", 85, 385)],
    hit: [quick("impact", 1, 40, HEAD)],
  },
  swimmer: {
    charge: [quick("strike", 218, 402)],
    bite: [quick("strike", 342, 510)],
    finish: [quick("strike", 273, 810)],
    dodge: [quick("leap", 122, 755, HEAD)],
    flee: [quick("turn", 85, 385)],
  },
  primate: {
    charge: [quick("strike", 222, 780)],
    bite: [quick("strike", 322, 670)],
    finish: [quick("strike", 76, 850)],
    // Rearing up swings the whole body round its hips; the chest-beat swings are blows of a sort.
    grapple: [quick("strike", 272, 440)],
    threat: [quick("leap", 272, 475)],
    dodge: [quick("leap", 138, 272, HEAD)],
    hit: [quick("impact", 1, 50, HEAD)],
    knockdown: [quick("impact", 1, 760)],
  },
  bear: {
    charge: [quick("strike", 222, 780)],
    bite: [quick("strike", 322, 670)],
    finish: [quick("strike", 76, 850)],
    grapple: [quick("strike", 255, 440)],
    threat: [quick("leap", 272, 560)],
    dodge: [quick("leap", 138, 272, HEAD)],
    hit: [quick("impact", 1, 50, HEAD)],
    knockdown: [quick("impact", 1, 760)],
  },
  heavy: {
    charge: [quick("strike", 84, 770)],
    bite: [quick("strike", 505, 800)],
    finish: [quick("strike", 121, 1000)],
    grapple: [quick("strike", 35, 195, ["trunk1"])],
    dodge: [quick("leap", 165, 750, HEAD)],
    flee: [quick("turn", 102, 452)],
    hit: [quick("impact", 1, 230)],
    knockdown: [quick("impact", 1, 400, HEAD)],
  },
};

/** A roll, from the last key before the figure starts to turn over to the first where it is upright again. */
function rolling(clip: Clip): Quick[] {
  const upright = clip.keys.map((k) => (k.root?.sy ?? 1) >= 1);
  const first = upright.indexOf(false);
  if (first < 0 || !clip.keys.some((k) => (k.root?.sy ?? 1) < 0)) return [];
  const after = upright.indexOf(true, first);
  return [{ from: clip.keys[Math.max(0, first - 1)]!.t, to: after < 0 ? clip.duration : clip.keys[after]!.t, why: "roll", joints: BODY }];
}

const cache = new Map<string, Clip>();

/** Which clip each side of a move plays. The target gets its own, never a copy of the attacker's. */
const CAST: Partial<Record<Move | ActionName, Record<Role, ActionName>>> = {
  charge: { actor: "charge", target: "hit" },
  bite: { actor: "bite", target: "hit" },
  grapple: { actor: "grapple", target: "grappled" },
  finish: { actor: "finish", target: "knockdown" },
  drive_off: { actor: "threat", target: "flee" },
  // The dodger is the actor; the one they dodge lunges at them.
  dodge: { actor: "dodge", target: "charge" },
  breakoff: { actor: "retreat", target: "retreat" },
};

/**
 * Afloat, legs paddle or trail instead of striding, the tail sculls and jumps are half as high. The ends
 * stay neutral so beats still join up.
 */
function swim(base: Clip, family: Family): Clip {
  if (family === "swimmer") return base;
  return {
    ...base,
    keys: base.keys.map((key, i) => {
      if (i === 0 || i === base.keys.length - 1) return key;
      const j = Object.fromEntries(Object.entries(key.j ?? {}).filter(([id]) => !/^(nf|nh|ff|fh)\d/.test(id)));
      // A heavy animal wades and paddles with half the swing, legs and tail: they would otherwise swing back through its own wall.
      const beat = Math.sin(key.t / 130) * (family === "heavy" ? 0.5 : 1);
      // A crocodile tucks its legs back and drives with its tail; the others paddle.
      const tuck = family === "reptile";
      Object.assign(j, legs(
        tuck ? [34, 10] : [-18 + 24 * beat, 26 - 14 * beat], tuck ? [44, -8] : [14 - 22 * beat, -16],
        tuck ? [30, 10] : [-18 - 24 * beat, 26 + 14 * beat], tuck ? [40, -8] : [14 + 22 * beat, -16],
      ));
      j.tail1 = (j.tail1 ?? 0) + 12 * beat;
      j.tail2 = (j.tail2 ?? 0) + 14 * Math.sin(key.t / 130 - 1) * (family === "heavy" ? 0.5 : 1);
      const root = key.root?.lift ? { ...key.root, lift: key.root.lift / 2 } : key.root;
      return { ...key, j, root };
    }),
  };
}

export function getClip(species: Species, move: Move | ActionName, role: Role = "actor", afloat = false, mutual = false): Clip {
  const action = CAST[move]?.[role] ?? (move as ActionName);
  const key = `${species}:${action}:${afloat}:${mutual}`;
  let found = cache.get(key);
  if (!found) {
    const { family, signature, oneSided } = RIGS[species];
    const base = FAMILY[family][action];
    const own = mutual && oneSided?.includes(action) ? undefined : signature?.[action];
    found = own ? own(base) : base;
    // A fallen animal floats as it fell.
    if (afloat && action !== "knockdown") found = swim(found, family);
    found = { ...found, quick: [...rolling(found), ...(QUICK[family][action] ?? [])] };
    cache.set(key, found);
  }
  return found;
}
