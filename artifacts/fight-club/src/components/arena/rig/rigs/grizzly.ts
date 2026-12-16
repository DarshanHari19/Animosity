import { edged, facet, farCopy, poly } from "../shapes";
import type { Rig, Shape, Vec } from "../types";
// Shortens a head's muzzle toward its hinge: the swiped paw must reach past the nose, or the nose paints over what it strikes.
const shorter = (shapes: Shape[], hinge: number, k: number): Shape[] => shapes.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => [x <= hinge ? x : hinge + (x - hinge) * k, y] as Vec) }));


// A grizzly's silhouette is its shoulder hump: the highest point of the animal sits over the forelegs, and the back falls away
// to a lower rump. The face is dished (a high brow, a dip, then a straight muzzle), the ears are small and round, the paws are
// huge and the claws are long and pale. Brown fur with a lighter, grizzled tip along the hump, the back and the cheeks.
// Its joints are the lion's names, so the bear clips (clips.ts) move it; it has no tail worth drawing.

// Near-side legs. The far pair is a shifted, darker copy.
const foreUpper = [
  poly("base", "140,58 168,62 178,86 170,108 148,110 136,88"),
  facet("light", "146,62 166,66 170,80 156,78"),
  facet("shade", "140,60 146,64 142,90 150,110 148,110 136,88"),
  facet("accent", "142,92 164,94 166,104 146,108"),
];
const foreLower = [
  poly("base", "146,100 170,101 168,127 148,128"),
  facet("shade", "146,100 152,101 152,127 148,128"),
  facet("accent", "147,108 169,109 168,126 148,127"),
];
const forePaw = [
  poly("base", "142,122 168,120 180,127 182,136 142,136"),
  facet("accent", "142,128 176,128 182,136 142,136"),
  // Long pale claws, fanned from the toes.
  poly("cream", "176,127 200,131 177,132"),
  poly("cream", "174,131 200,136 175,136"),
  poly("cream", "168,124 184,124 169,129"),
  facet("ink", "196,131 200,131 200,133 196,132"),
];
// The hind legs: a heavy thigh and a long flat foot, claws shorter than the fore.
const hindThigh = [
  poly("base", "46,62 74,54 96,64 98,90 88,108 64,108 48,92"),
  facet("light", "54,64 74,57 90,66 70,72"),
  facet("shade", "88,66 96,66 98,90 88,108 80,108 90,88"),
  facet("accent", "50,84 68,86 70,106 58,100"),
];
const hindShin = [
  poly("base", "62,100 84,102 74,124 56,122"),
  facet("shade", "62,100 70,102 62,124 56,122"),
  facet("accent", "62,106 82,108 74,124 58,122"),
];
const hindFoot = [
  poly("base", "52,118 76,116 82,124 98,130 98,136 50,136"),
  facet("accent", "52,128 94,130 98,136 50,136"),
  poly("cream", "94,129 104,132 94,134"),
  poly("cream", "92,133 104,136 92,136"),
];

export const GRIZZLY: Rig = {
  species: "Grizzly bear",
  family: "bear",
  palette: {
    base: "#7A4E2B", shade: "#4C2D18", light: "#C0925E", far: "#5E3A20", farShade: "#3A2012",
    accent: "#3A2214", accentDark: "#1E100A", cream: "#EDE0C4", ink: "#1C0F09", mouth: "#5A1812", eye: "#EAB84C",
  },
  joints: [
    { id: "body", parent: null, pivot: [108, 84] },
    { id: "neck", parent: "body", pivot: [158, 70] },
    { id: "head", parent: "neck", pivot: [178, 62] },
    { id: "jaw", parent: "head", pivot: [192, 72] },
    { id: "tail1", parent: "body", pivot: [44, 66] },
    { id: "tail2", parent: "tail1", pivot: [38, 70] },
    { id: "nf1", parent: "body", pivot: [155, 80] },
    { id: "nf2", parent: "nf1", pivot: [158, 104] },
    { id: "nf3", parent: "nf2", pivot: [157, 124] },
    { id: "nh1", parent: "body", pivot: [70, 82] },
    { id: "nh2", parent: "nh1", pivot: [72, 104] },
    { id: "nh3", parent: "nh2", pivot: [64, 120] },
    { id: "ff1", parent: "body", pivot: [137, 77] },
    { id: "ff2", parent: "ff1", pivot: [140, 101] },
    { id: "ff3", parent: "ff2", pivot: [139, 121] },
    { id: "fh1", parent: "body", pivot: [90, 80] },
    { id: "fh2", parent: "fh1", pivot: [94, 102] },
    { id: "fh3", parent: "fh2", pivot: [86, 118] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -18, -3) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -18, -3) },
    { joint: "ff3", layer: "far", shapes: farCopy(forePaw, -18, -3) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 22, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindShin, 22, -2) },
    { joint: "fh3", layer: "far", shapes: farCopy(hindFoot, 22, -2) },

    // A stub of a tail.
    { joint: "tail1", layer: "back", shapes: [poly("base", "52,62 50,76 36,74 34,64 44,58")] },
    { joint: "tail2", layer: "back", shapes: [poly("shade", "40,66 36,72 30,72 30,66")] },

    // The body: a hump over the shoulders, a back that falls away to the rump, a deep chest.
    { joint: "body", layer: "main", shapes: [
      poly("base", "38,76 44,60 64,50 94,48 120,40 138,28 158,30 172,44 180,66 180,90 168,102 142,106 112,102 86,103 58,102 42,92"),
      facet("light", "64,52 94,50 120,42 138,30 150,31 128,48 100,56 72,58"),
      facet("light", "140,34 156,34 168,44 150,46"),
      facet("shade", "38,78 44,92 60,102 66,92 52,84"),
      facet("shade", "100,100 142,105 168,100 160,94 118,94"),
      // Grizzled tips: little pale flecks that catch the light along the back.
      facet("light", "76,60 84,58 82,64"),
      facet("light", "104,54 112,52 110,58"),
      facet("light", "126,46 134,42 133,50"),
      facet("light", "92,70 98,68 97,74"),
      facet("light", "130,60 138,58 136,66"),
    ] },

    // A short, thick neck that carries the head low and forward.
    { joint: "neck", layer: "main", shapes: [
      poly("base", "146,36 168,38 186,50 190,74 178,94 156,94 142,72 140,48"),
      facet("light", "150,38 168,40 180,50 160,52"),
      facet("shade", "158,88 178,92 188,78 176,80"),
      facet("light", "172,60 180,58 179,66"),
    ] },

    // Mouth interior: hinge and palate on the head, floor on the jaw.
    { joint: "head", layer: "main", shapes: shorter([
      poly("mouth", "192,72 230,72 230,81 194,83", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ], 178, 0.78) },
    { joint: "jaw", layer: "main", shapes: shorter([
      edged("base", "190,72 214,76 232,76 228,85 216,90 200,89 191,81", { detail: false }),
      facet("shade", "198,80 228,78 224,85 214,89 202,88"),
      facet("cream", "212,76 215,70 218,76"),
    ], 178, 0.78) },
    { joint: "head", layer: "main", shapes: shorter([
      facet("cream", "206,71 209,79 212,71"),
      facet("cream", "220,71 223,78 226,71"),
      // A dished face: a high brow, a dip over the eyes, then a straight muzzle to a broad nose.
      edged("base", "178,52 186,42 200,40 210,44 216,52 228,56 240,60 244,68 240,74 226,76 208,76 194,78 184,86 176,78 174,64", { detail: false }),
      facet("light", "184,46 198,42 208,46 196,50 184,54"),
      facet("light", "180,68 194,70 192,78 184,84 176,78"),
      facet("light", "208,64 230,62 240,68 236,74 220,75 210,72"),
      facet("shade", "176,56 184,66 178,70 174,64"),
      facet("ink", "234,58 245,64 245,71 236,71"),
      facet("ink", "214,72 216,72 216,74 214,74"),
      facet("ink", "219,72 221,72 221,74 219,74"),
      facet("ink", "194,50 212,56 210,60 195,56", { eyes: "open" }),
      facet("eye", "198,56 208,59 205,63 199,61", { eyes: "open" }),
      facet("ink", "203,57 206,58 205,62 202,61", { eyes: "open" }),
      facet("ink", "196,52 199,51 210,62 207,63", { eyes: "dazed" }),
      facet("ink", "207,51 210,53 199,64 196,62", { eyes: "dazed" }),
      // Near ear: small and round.
      edged("base", "178,48 178,36 190,34 194,46", { detail: false }),
      facet("accentDark", "181,45 181,39 188,38 190,45"),
    ], 178, 0.78) },

    { joint: "nh1", layer: "main", shapes: hindThigh },
    { joint: "nh2", layer: "near", shapes: hindShin },
    { joint: "nh3", layer: "near", shapes: hindFoot },
    { joint: "nf1", layer: "main", shapes: foreUpper },
    { joint: "nf2", layer: "near", shapes: foreLower },
    { joint: "nf3", layer: "near", shapes: forePaw },
  ],
  limp: [
    { joint: "neck", bend: -1 },
    { joint: "head", bend: -1 },
    { joint: "jaw", bend: -1 },
    { joint: "tail1", bend: 1 },
    { joint: "tail2", bend: 1 },
  ],
  chains: {
    paw_r: { joints: ["nf1", "nf2"], bend: 1 },
    paw_l: { joints: ["ff1", "ff2"], bend: 1 },
  },
  anchors: {
    jaw: { joint: "head", at: [229, 69] },
    paw_r: { joint: "nf3", at: [200, 132] },
    paw_l: { joint: "ff3", at: [182, 129] },
    face: { joint: "head", at: [224, 66] },
    head: { joint: "head", at: [200, 52] },
    neck: { joint: "neck", at: [172, 58] },
    shoulder: { joint: "body", at: [150, 56] },
    flank: { joint: "body", at: [104, 80] },
    back: { joint: "body", at: [100, 56] },
    leg: { joint: "nf2", at: [158, 112] },
    swim: { joint: "body", at: [108, 80] },
    mark_shoulder: { joint: "body", at: [148, 66] },
    mark_flank: { joint: "body", at: [108, 78] },
    mark_haunch: { joint: "body", at: [68, 74] },
    mark_chest: { joint: "body", at: [156, 92] },
    mark_belly: { joint: "body", at: [108, 92] },
    mark_thigh: { joint: "nh1", at: [60, 94] },
  },
  contacts: {
    // A paw swung in for the blow, a bite, a two-handed clinch, and the paw again for the finish.
    charge: { strike: ["paw_r"], limb: ["nf2", "nf3"], onto: ["face", "head", "neck", "shoulder", "back", "leg"], aim: { nf1: 1 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw", "neck"], onto: ["face", "neck", "shoulder", "head", "leg"], aim: { neck: 1 } },
    grapple: { strike: ["paw_r", "paw_l"], limb: ["nf2", "nf3", "ff2", "ff3"], onto: ["face", "neck", "shoulder", "head", "back", "leg"], spare: ["trunk"], aim: { nf1: 1 },
      // It clings with its head and neck against the body: the muzzle and the neck may lie on the other's neck, shoulder, back, leg, or
      // a trunk hanging there, each within its own reach of its own anchor; never on the other's face or head, and the paws may not grip a trunk.
      also: [
        { at: "jaw", limb: ["head", "jaw"], onto: ["neck", "shoulder", "back", "leg", "trunk"], reach: 70 },
        { at: "neck", limb: ["neck"], onto: ["neck", "shoulder", "back", "leg", "trunk"], reach: 90 },
      ] },
    finish: { strike: ["jaw"], limb: ["head", "jaw", "neck", "nf1", "nf2", "nf3", "ff1", "ff2", "ff3"], onto: ["face", "neck", "shoulder", "back", "head", "leg"], aim: { neck: 1 } },
  },
  regions: {
    face: ["head", "jaw"], head: ["head", "jaw"], neck: ["neck"], shoulder: ["body", "nf1", "ff1"],
    back: ["body"], flank: ["body"], leg: ["nf1", "nf2", "nf3", "ff1", "ff2", "ff3", "nh1", "nh2", "nh3", "fh1", "fh2", "fh3"],
  },
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "quad",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_thigh"] },
  feet: {
    front: [{ joint: "nf3", at: [162, 136] }, { joint: "ff3", at: [144, 133] }],
    hind: [{ joint: "nh3", at: [70, 136] }, { joint: "fh3", at: [92, 134] }],
  },
  float: { draft: 12, swimmer: false },
};
