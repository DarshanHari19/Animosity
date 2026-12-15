/** Rigged arcade figures: shared types. Presentation only; nothing here reads or changes a verdict. */

export type Species = "Lion" | "Saltwater crocodile" | "African bush elephant" | "Orca" | "Gorilla" | "Great white shark";
/** The arena floor, as named by TERRAINS. */
export type Terrain = "sand" | "shallows" | "ocean";
/** How a body clinches: what holds what, and from where. */
export type Body = "long" | "quad" | "heavy" | "swimmer" | "upright";
export type Family = "feline" | "reptile" | "heavy" | "swimmer" | "primate";
export type Side = "red" | "blue";
export type Vec = [number, number];

/** A pivot in neutral-art coordinates (viewBox 240 x 140, facing right). */
export type Joint = { id: string; parent: string | null; pivot: Vec };

/** Draw order back to front. Each layer gets one shared silhouette outline, so its joints don't seam. */
export type Layer = "far" | "back" | "main" | "near";

export type Color =
  | "base" | "shade" | "light" | "far" | "farShade" | "accent" | "accentDark" | "cream" | "ink" | "mouth" | "eye";

export type Shape = {
  /** Polygon vertices in neutral-art coordinates. */
  pts: Vec[];
  fill: Color;
  /** Per-vertex joints, for skin that stretches between two bones (a mouth interior). */
  bind?: string[];
  /** Facets and facial details sit inside the silhouette and add nothing to the outline. */
  detail?: boolean;
  /** A crisp line of its own, for features that must read against same-colour art. */
  edge?: boolean;
  eyes?: "open" | "dazed";
  /** The limb this outline is, for contact: its joint's name unless it is something of its own, like a tusk. */
  limb?: string;
};

export type Part = { joint: string; layer: Layer; shapes: Shape[] };
export type Anchor = { joint: string; at: Vec };

/** Degrees each joint turns for one degree of aim. */
export type AimWeights = Record<string, number>;
/**
 * A strike: the anchors that do it (first one leads), the limbs that carry them, the target regions it is meant
 * for, and how to pitch to reach. Ink may only meet between one of `limb` and a part of a region in `onto`.
 */
export type Contact = {
  strike: string[]; limb: string[]; onto: string[]; aim: AimWeights;
  /**
   * Limbs that only take part when both animals fight the same way and neither is shown winning: they may meet
   * the other's `limb` and `clash`, and nothing else.
   */
  clash?: string[];
  /** Regions of the other this strike may not take hold of, even where a region in `onto` includes them. */
  spare?: string[];
  /**
   * Another limb that takes part while the strike holds, with its own anchor and its own targets: a lion's head
   * pressed to the body it clings to, say. It excuses nothing else, and nothing of the strike's own.
   */
  also?: { at: string; limb: string[]; onto: string[]; /** How far from `at` it may lie on the other, in art units. */ reach: number }[];
};
export type Attack = "charge" | "bite" | "grapple" | "finish";
export type MarkKind = "scratch" | "scuff";

/** Rewrites a family clip into an animal's own version of the move. */
export type Override = (base: Clip) => Clip;

/**
 * A part that never bears the animal's weight. Over sand it either turns one way about its joint until it lies
 * along the floor, or, for one that swings under it from either side, foreshortens up toward the joint.
 */
export type Limp = { joint: string; without?: string } & ({ bend: 1 | -1 } | { squash: true });

/** A stance for holding on: angles that replace the clip's own as the grip takes. */
export type Lean = { rot?: number; lift?: number; j?: Record<string, number>; /** Feet this stance takes off the ground. */ lifted?: Foot[] };

export type Rig = {
  species: Species;
  family: Family;
  joints: Joint[];
  parts: Part[];
  palette: Record<Color, string>;
  /** Parts that bend rather than bear weight, parents first. `bend` is the turn that raises the part. */
  limp: Limp[];
  /** The moves this animal makes its own way; the rest are its family's. */
  signature?: Partial<Record<ActionName, Override>>;
  /** Signature moves that only make sense done to someone: skipped when both act the move and neither wins it. */
  oneSided?: ActionName[];
  /**
   * The limb that holds with each gripping anchor: one joint, or two with `bend` choosing which way the
   * middle one points. Every name in a grapple's `strike` needs one.
   */
  chains: Partial<Record<string, { joints: [string] | [string, string]; bend: 1 | -1 }>>;
  /** Named points bound to joints: weapons, target regions and hit-mark slots. */
  anchors: Record<string, Anchor>;
  contacts: Record<Attack, Contact>;
  /** The limbs that make up each target region another animal's `onto` can name. */
  regions: Record<string, string[]>;
  /** The kind of body it holds and is held with. */
  body: Body;
  /** Ways to carry itself as a blow comes in, so the blow meets it where it is meant to and not on the way. */
  guards?: Lean[];
  /** Where the kth hit mark of a kind sits. */
  marks: Record<MarkKind, string[]>;
  /** The feet or fins that raise dust on sand and splashes in water. */
  feet: { front: Anchor[]; hind: Anchor[] };
  /**
   * Afloat, the `swim` anchor rides `draft` art units under the surface. A swimmer floats in the shallows
   * too; anything else wades there and floats only in deep water.
   */
  float: { draft: number; swimmer: boolean };
};

export type Ease = "linear" | "in" | "out" | "inOut" | "snap";

export type Root = {
  /** 0 = own stance, 1 = the solved contact position. Scale independent. */
  advance: number;
  /** Extra forward travel in art units (negative = backwards). */
  shift: number;
  /** Height above the pose's own resting place on the ground line. */
  lift: number;
  rot: number;
  sx: number;
  sy: number;
};

export type Eyes = "open" | "dazed";

/** A leg, named by the joints it is made of: `nf1` is the hip of `nf`. Near or far, front or hind. */
export type Foot = "nf" | "nh" | "ff" | "fh";
/**
 * Feet a clip means to be off the ground, from one clip time to another, and why. Every other foot is planted:
 * its leg is lengthened or shortened so its own sole stays on the ground. The weight comes in from `from` and
 * is back down by `to`; with no `to` the feet stay up to the end.
 */
export type Lift = { feet: Foot[]; from: number; to?: number; why: "stride" | "leap" | "rear" | "recoil" | "fall" | "roll" };
export type Key = { t: number; ease?: Ease; root?: Partial<Root>; j?: Record<string, number>; eyes?: Eyes };
export type Pose = { root: Root; j: Record<string, number>; eyes: Eyes; /** How far off the ground each declared foot is let be: 0 planted, 1 free. */ free?: Partial<Record<Foot, number>> };

export type ContactKind = "hit" | "plant" | "land" | "ground";
export type Clip = {
  name: string;
  duration: number;
  contact: { t: number; kind: ContactKind };
  /** The clip time where the follow-through is over and the way home starts. */
  recover: number;
  keys: Key[];
  lifts?: Lift[];
  /**
   * Stretches of the clip that are meant to be fast, and why. Everywhere else a figure moves no more than
   * 1% of the stage in 5 ms. Each names the joints that may move fast, with whatever hangs off them ("body"
   * is the whole figure), and only for its own stretch.
   */
  quick?: Quick[];
};

/** A stretch of a clip, in clip time, in which these joints and what hangs off them may move fast. */
export type Quick = { from: number; to: number; why: "strike" | "leap" | "turn" | "impact" | "roll"; joints: readonly string[] };

/** A clip in a rig's repertoire. */
export type ActionName =
  | "approach" | "charge" | "bite" | "dodge" | "grapple" | "retreat" | "finish" | "knockdown" | "hit"
  | "grappled" | "threat" | "flee";

/** What a beat does on screen. `drive_off` and `breakoff` are the endings without a knockdown. */
export type Move =
  | "approach" | "charge" | "bite" | "dodge" | "grapple" | "retreat" | "finish" | "knockdown" | "drive_off" | "breakoff";
export type Role = "actor" | "target";

/** One beat to act out. A null actor means the narration cannot say who: both act, and nobody wins it. */
export type SegmentSpec = { action: Move; actor: Side | null; both?: boolean; seed?: number };
