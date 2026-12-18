/** How a clip is written down, shared by the family clips and by each animal's own. */
import type { Clip, Override } from "./types";

type Angles = [number, number?, number?];
/** Leg angles, upper to paw: near front, near hind, then the far pair. */
export function legs(nf: Angles = [0], nh: Angles = [0], ff: Angles = [0], fh: Angles = [0]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [leg, angles] of [["nf", nf], ["nh", nh], ["ff", ff], ["fh", fh]] as const) {
    angles.forEach((a, i) => { if (a) out[`${leg}${i + 1}`] = a; });
  }
  return out;
}

/** Adds joint tracks to a family clip, one value per key. */
function withTracks(base: Clip, tracks: Record<string, number[]>): Clip {
  return {
    ...base,
    keys: base.keys.map((key, i) => {
      const j = { ...key.j };
      // A written 0 counts: it is how an override cancels an inherited angle.
      for (const [id, values] of Object.entries(tracks)) if (values[i] !== undefined) j[id] = values[i];
      return { ...key, j };
    }),
  };
}

export const tracks = (t: Record<string, number[]>): Override => (base) => withTracks(base, t);
