/** Rigged arcade figures: shared types. Presentation only; nothing here reads or changes a verdict. */

export type Species = "Lion" | "Saltwater crocodile" | "African bush elephant";
export type Family = "feline" | "reptile" | "heavy";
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
};

export type Part = { joint: string; layer: Layer; shapes: Shape[] };
export type Anchor = { joint: string; at: Vec };

export type Rig = {
  species: Species;
  family: Family;
  joints: Joint[];
  parts: Part[];
  palette: Record<Color, string>;
  /** The striking point, and the feet that raise dust. */
  weapon: Anchor;
  feet: { front: Anchor[]; hind: Anchor[] };
  /** Joints that may pitch a little further so the weapon reaches a shorter target. */
  aim: string;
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
export type Key = { t: number; ease?: Ease; root?: Partial<Root>; j?: Record<string, number>; eyes?: Eyes };
export type Pose = { root: Root; j: Record<string, number>; eyes: Eyes };

export type ContactKind = "hit" | "plant" | "land" | "ground";
export type Clip = {
  name: string;
  duration: number;
  contact: { t: number; kind: ContactKind };
  /** The clip time where the follow-through is over and the way home starts. */
  recover: number;
  keys: Key[];
};

export type ActionName =
  | "approach" | "charge" | "bite" | "dodge" | "grapple" | "retreat" | "finish" | "knockdown" | "hit";
