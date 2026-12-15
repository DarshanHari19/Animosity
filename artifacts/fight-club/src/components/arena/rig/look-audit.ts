/**
 * The visual rules for a clinch, read off the frames a bout plays: both faces and eyes in view, the grip
 * showing and on what it holds, and both animals on the stage clear of the caption.
 */
import { mass } from "./contact-bouts";
import { cellFor, fitOf } from "./holds";
import { facesCovered, FACE_VISIBLE, gripCovered, gripGaps, GRIP_REACH, GRIP_VISIBLE, outOfFrame, placed } from "./look";
import { RIGS, SPECIES } from "./rigs";
import { fighterPolygons, layoutScene, type Scene } from "./scene";
import { buildTimeline, frameAt, leader } from "./timeline";
import type { Side, Species, Terrain } from "./types";

export const SIZES = { phone: { width: 358, height: 340 }, desktop: { width: 920, height: 440 } } as const;
export const TERRAINS: readonly Terrain[] = ["sand", "shallows", "ocean"];
/** Every ordered pair of every rig. */
export const ALL: readonly (readonly [Species, Species])[] = SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as const));
/** The moments of a hold that are looked at, in beat time: just held, mid-hold, about to let go. */
export const HOLD_AT = [900, 1500, 2100] as const;

export type Worst = { face: number; eye: number; grip: number; gap: number; frame: number; past: number; away: number; mount: number; tilt: number };

/** The worst each rule is broken by in a hold of `holder` on the other at `wall`; 0 or less is a pass. */
export function lookAt(scene: Scene, holder: Side, wall: number, tl: ReturnType<typeof buildTimeline>): Worst {
  const f = frameAt(tl, wall);
  const sides: readonly Side[] = ["red", "blue"];
  const worst: Worst = { face: -1, eye: -1, grip: -1, gap: -Infinity, frame: 0, past: -Infinity, away: -Infinity, mount: -Infinity, tilt: -Infinity };
  // Only the one in front can cover the other; with no front, blue is painted over red.
  const front: Side = f.front ?? "blue";
  for (const side of sides) {
    const covered = side === front ? { face: 0, eye: 0 } : facesCovered(scene, side, f.fighters[side], f.fighters[front]);
    worst.face = Math.max(worst.face, covered.face - (1 - FACE_VISIBLE));
    worst.eye = Math.max(worst.eye, covered.eye);
    if (side === holder) {
      const hidden = side === front ? 0 : gripCovered(scene, side, f.fighters[side], f.fighters[front]);
      worst.grip = Math.max(worst.grip, hidden - (1 - GRIP_VISIBLE));
      const other = side === "red" ? "blue" : "red";
      worst.gap = Math.max(worst.gap, ...gripGaps(scene, side, f.fighters[side], f.fighters[other]).map((g) => g - GRIP_REACH));
    }
  }
  const them: Side = holder === "red" ? "blue" : "red";
  const cell = cellFor(RIGS[scene[holder].species].body, RIGS[scene[them].species].body, fitOf(scene[holder].scale, scene[them].scale));
  const at = placed(scene, holder, f.fighters[holder], f.fighters[them], !!cell.mount);
  Object.assign(worst, { past: at.past, away: at.away, mount: at.mount, tilt: at.tilt });
  worst.frame = outOfFrame(scene, sides.flatMap((side) => fighterPolygons(scene, side, f.fighters[side])));
  return worst;
}

/** Every broken rule of every pair's hold, as `pair floor size mode @ms rule by`. */
export function holdFaults(sizes: readonly (keyof typeof SIZES)[], terrains: readonly Terrain[] = TERRAINS,
  pairs: readonly (readonly [Species, Species])[] = ALL, at: readonly number[] = HOLD_AT): string[] {
  const out: string[] = [];
  for (const size of sizes) for (const terrain of terrains) for (const [a, b] of pairs) {
    const scene = layoutScene(SIZES[size], { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
    for (const actor of ["red", null] as const) {
      const tl = buildTimeline(scene, [{ action: "grapple", actor }], 4);
      for (const wall of at) {
        const w = lookAt(scene, actor ?? leader(scene), wall, tl);
        const where = `${a} v ${b} ${terrain} ${size} ${actor ?? "neutral"} @${wall}`;
        if (w.face > 0) out.push(`${where}: ${Math.round((w.face + 0.2) * 100)}% of a face covered`);
        if (w.eye > 0) out.push(`${where}: an eye covered ${Math.round(w.eye * 100)}%`);
        if (w.grip > 0) out.push(`${where}: a grip ${Math.round((w.grip + 0.4) * 100)}% hidden`);
        if (w.gap > 0) out.push(`${where}: a grip ${w.gap.toFixed(1)}px past its reach`);
        if (w.past > 0) out.push(`${where}: the holder's eye ${w.past.toFixed(0)}px past the held's shoulder`);
        if (w.away > 0) out.push(`${where}: the holder faces away from the held's body`);
        if (w.mount > 0) out.push(`${where}: a mount ${w.mount.toFixed(0)}px off the held's back`);
        if (w.tilt > 0) out.push(`${where}: a held swimmer ${w.tilt.toFixed(0)} degrees past level`);
        if (w.frame > 0) out.push(`${where}: ${w.frame.toFixed(0)}px outside the stage or under the caption`);
      }
    }
  }
  return out;
}
