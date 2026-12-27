import { edged, facet, farCopy, poly } from "../shapes";
import { tracks } from "../clip-tools";
import type { ActionName, Override, Rig } from "../types";

const foreUpper = [
  poly("base", "138,74 166,72 172,90 168,112 142,113"),
  facet("light", "146,78 162,76 166,90 158,104 156,86"),
  facet("shade", "138,74 146,78 148,112 142,113"),
  facet("shade", "168,82 172,90 168,112 160,112 166,94"),
];
const foreLower = [
  poly("base", "142,104 168,104 168,122 172,136 138,136 142,122"),
  facet("shade", "142,104 149,105 148,136 138,136 142,122"),
  facet("cream", "146,136 147,130 152,130 154,136"),
  facet("cream", "156,136 157,129 162,129 164,136"),
  facet("cream", "165,136 166,130 169,130 171,136"),
];
const hindThigh = [
  poly("base", "32,64 58,54 74,70 70,110 44,112 34,90"),
  facet("light", "40,66 56,60 68,72 56,76"),
  facet("shade", "32,64 40,72 46,112 44,112 34,90"),
  facet("shade", "70,66 74,70 70,110 62,111 68,90"),
];
const hindLower = [
  poly("base", "43,102 69,102 66,122 70,136 38,136 44,121"),
  facet("shade", "43,102 50,103 49,136 38,136 44,121"),
  facet("cream", "54,136 55,130 60,130 62,136"),
  facet("cream", "63,136 64,131 68,131 70,136"),
];

/** A dodge with no hop: the heavy family's springs 14 art units off the floor, which on an elephant is a hand-span of daylight under all four feet. It sidesteps, weight low. */
const sidestep: Override = (base) => ({
  ...base,
  keys: base.keys.map((k) => (k.root?.lift ? { ...k, root: { ...k.root, lift: Math.min(k.root.lift, 4) } } : k)),
});

/** The elephant's trunk and ears, one value per family key. Positive trunk curls back under the chin. */
const SIGNATURE: Partial<Record<ActionName, Override>> = {
  approach: tracks({
    ear: [0, 9, -5, 8, 0], trunk1: [0, -8, 8, -7, 0], trunk2: [0, -12, 12, -10, 0], trunk3: [0, -10, 14, -12, 4],
  }),
  retreat: tracks({
    ear: [0, 14, 8, 14, 6], trunk1: [0, -9, -6, -8, -4], trunk2: [0, -11, -7, -10, -4], trunk3: [0, -9, -5, -8, -4],
  }),
  charge: tracks({
    ear: [0, -12, 10, 18, 16, 4], trunk1: [0, 22, 26, -22, -28, -4], trunk2: [0, 32, 36, -24, -28, -3], trunk3: [0, 28, 28, -24, -28],
  }),
  bite: tracks({ ear: [0, 16, -6, 8], trunk1: [0, 40, 22, -20], trunk2: [0, 54, 34, -16], trunk3: [0, 44, 30, -10] }),
  dodge: (base) => sidestep(tracks({ ear: [0, -8, 20, -6, 4], trunk1: [0, 8, -40, -10, -6], trunk2: [0, 10, -44, -8, -4], trunk3: [0, 6, -40] })(base)),
  grapple: tracks({
    ear: [0, 10, 16, 20, 8], trunk1: [0, -34, -30, -52, -20], trunk2: [0, -22, -52, -74, -40], trunk3: [0, -16, -72, -90, -58],
  }),
  grappled: tracks({
    ear: [0, 8, 16, 12, 8, 0], trunk1: [0, 10, 24, 28, 20, 0], trunk2: [0, 18, 40, 46, 32, 0], trunk3: [0, 16, 38, 44, 30, 0],
  }),
  finish: tracks({
    ear: [0, 18, 22, -14, -6, 6, 18], trunk1: [0, -13, -16, 6, 3, -8, -16], trunk2: [0, -27, -33, 16, 10, -6, -32], trunk3: [0, -36, -43, 19, 13, -3, -40],
  }),
  knockdown: tracks({
    ear: [0, 18, 6, -24, -10, -26, -28],
    trunk1: [0, -36, -14, -28, -22, -32, -36],
    trunk2: [0, -30, -6, -28, -18, -30, -32],
    trunk3: [0, -28, 0, -20, -8, -24, -26],
  }),
  hit: tracks({ ear: [0, 18, 10], trunk1: [0, -30, -16], trunk2: [0, -22, -10], trunk3: [0, -14, -6] }),
};

export const ELEPHANT: Rig = {
  species: "African bush elephant",
  family: "heavy",
  palette: {
    base: "#8C9BBE", shade: "#5E6B90", light: "#B7C4E0", far: "#505C7E", farShade: "#3A4463",
    accent: "#9A7096", accentDark: "#6C4A70", cream: "#FFF0C8", ink: "#141522", mouth: "#5A1620", eye: "#FFD85A",
  },
  joints: [
    { id: "body", parent: null, pivot: [104, 72] },
    { id: "neck", parent: "body", pivot: [154, 58] },
    { id: "head", parent: "neck", pivot: [172, 56] },
    { id: "jaw", parent: "head", pivot: [184, 78] },
    { id: "ear", parent: "head", pivot: [170, 36] },
    { id: "trunk1", parent: "head", pivot: [204, 64] },
    { id: "trunk2", parent: "trunk1", pivot: [216, 90] },
    { id: "trunk3", parent: "trunk2", pivot: [216, 112] },
    { id: "tail1", parent: "body", pivot: [32, 52] },
    { id: "tail2", parent: "tail1", pivot: [18, 72] },
    { id: "nf1", parent: "body", pivot: [153, 82] },
    { id: "nf2", parent: "nf1", pivot: [155, 109] },
    { id: "nh1", parent: "body", pivot: [53, 76] },
    { id: "nh2", parent: "nh1", pivot: [56, 107] },
    { id: "ff1", parent: "body", pivot: [129, 80] },
    { id: "ff2", parent: "ff1", pivot: [131, 107] },
    { id: "fh1", parent: "body", pivot: [83, 74] },
    { id: "fh2", parent: "fh1", pivot: [86, 105] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -24, -2) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -24, -2) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 30, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindLower, 30, -2) },
    // Far tusk, peeking past the trunk.
    { joint: "head", layer: "far", shapes: [poly("shade", "202,70 218,82 232,80 242,66 242,82 232,92 214,91 198,80", { limb: "tusk" })] },

    { joint: "tail1", layer: "back", shapes: [poly("base", "34,46 36,56 22,76 13,70")] },
    { joint: "tail2", layer: "back", shapes: [
      poly("shade", "14,68 22,73 18,94 12,92"),
      poly("ink", "11,89 20,90 24,104 18,99 14,108 11,99 6,103"),
    ] },

    { joint: "body", layer: "main", shapes: [
      poly("base", "26,54 42,32 70,20 100,24 126,18 150,28 170,48 172,82 158,102 128,111 96,108 62,111 38,101 24,80"),
      facet("light", "38,40 68,24 100,28 126,22 146,31 134,42 110,35 82,38 54,44 34,56"),
      facet("shade", "38,90 62,99 96,96 128,100 158,90 164,93 158,102 128,111 96,108 62,111 38,101"),
    ] },

    { joint: "neck", layer: "main", shapes: [poly("base", "142,34 174,32 188,76 160,98 144,80")] },

    { joint: "head", layer: "main", shapes: [
      poly("mouth", "186,72 206,74 200,84 188,84", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [edged("shade", "183,73 204,79 200,92 191,95 184,88", { detail: false })] },

    // Trunk: three overlapping segments, drawn behind the face that roots it.
    { joint: "trunk3", layer: "main", shapes: [
      edged("base", "208,108 225,108 226,121 232,126 238,121 239,131 231,136 218,132 208,122", { detail: false }),
      facet("shade", "209,116 225,118 225,121 210,120"),
      facet("light", "219,110 223,110 224,121 220,122"),
    ] },
    { joint: "trunk2", layer: "main", shapes: [
      edged("base", "207,84 226,86 225,113 208,115", { detail: false }),
      facet("shade", "208,93 226,95 226,98 208,96"),
      facet("shade", "208,104 225,106 225,109 208,107"),
      facet("light", "217,87 222,88 222,111 218,112"),
    ] },
    { joint: "trunk1", layer: "main", shapes: [
      edged("base", "194,52 212,48 224,70 227,92 207,95 202,74", { detail: false }),
      facet("shade", "206,70 224,73 225,77 207,74"),
      facet("shade", "208,82 226,85 226,88 208,86"),
      facet("light", "210,56 215,54 222,72 217,72"),
    ] },

    { joint: "head", layer: "main", shapes: [
      edged("base", "156,32 174,18 192,18 206,28 213,44 212,62 202,78 188,82 174,78 162,60", { detail: false }),
      facet("light", "175,22 191,21 204,31 208,40 196,35 181,32"),
      facet("shade", "174,78 188,82 202,78 204,66 192,72 178,66"),
      facet("ink", "186,37 207,44 205,49 187,43", { eyes: "open" }),
      facet("eye", "191,45 203,49 200,54 192,52", { eyes: "open" }),
      facet("ink", "197,47 200,48 199,53 196,52", { eyes: "open" }),
      facet("ink", "190,41 193,40 204,52 201,53", { eyes: "dazed" }),
      facet("ink", "201,40 204,42 193,54 190,52", { eyes: "dazed" }),
      // Near tusk sweeps forward and up past the trunk: the striking point.
      edged("cream", "196,73 207,82 219,87 231,84 240,76 248,62 248,78 240,92 227,99 211,97 195,84", { detail: false, limb: "tusk" }),
      facet("light", "198,75 209,84 221,89 232,86 224,92 210,90"),
    ] },

    // The great African ear: crown to below the jaw, with a ragged trailing edge.
    { joint: "ear", layer: "main", shapes: [
      edged("base", "150,26 172,22 184,38 181,58 186,74 176,94 164,112 153,99 142,101 140,86 130,72 134,62 128,48 136,34", { detail: false }),
      facet("shade", "150,34 170,31 176,42 173,60 176,74 168,90 162,100 154,90 144,90 143,80 136,68 140,58 136,48 142,38"),
      facet("accent", "154,42 168,39 170,52 166,68 168,80 160,90 154,80 146,76 146,64 144,52"),
      facet("accentDark", "154,42 156,58 154,70 160,90 154,80 146,76 146,64 144,52"),
      facet("light", "150,28 170,25 178,36 170,30 152,31 140,38"),
    ] },

    { joint: "nh1", layer: "main", shapes: hindThigh },
    { joint: "nh2", layer: "main", shapes: hindLower },
    { joint: "nf1", layer: "main", shapes: foreUpper },
    { joint: "nf2", layer: "main", shapes: foreLower },
  ],
  limp: [
    { joint: "neck", bend: -1, without: "trunk1" },
    { joint: "head", bend: -1, without: "trunk1" },
    { joint: "jaw", bend: -1 },
    { joint: "trunk1", squash: true },
    { joint: "tail1", bend: 1 },
    { joint: "tail2", bend: 1 },
  ],
  signature: SIGNATURE,
  chains: {
    trunk: { joints: ["trunk1", "trunk2"], bend: 1 },
  },
  anchors: {
    tusk: { joint: "head", at: [246, 68] },
    trunk: { joint: "trunk3", at: [234, 128] },
    face: { joint: "trunk1", at: [216, 94] },
    head: { joint: "head", at: [190, 34] },
    neck: { joint: "neck", at: [160, 52] },
    shoulder: { joint: "body", at: [146, 46] },
    flank: { joint: "body", at: [90, 66] },
    back: { joint: "body", at: [80, 28] },
    leg: { joint: "nf2", at: [155, 112] },
    swim: { joint: "body", at: [104, 66] },
    mark_shoulder: { joint: "body", at: [138, 52] },
    mark_flank: { joint: "body", at: [100, 46] },
    mark_haunch: { joint: "body", at: [58, 54] },
    mark_chest: { joint: "body", at: [142, 84] },
    mark_belly: { joint: "body", at: [96, 88] },
    mark_thigh: { joint: "nh1", at: [52, 84] },
  },
  contacts: {
    charge: { strike: ["tusk"], limb: ["tusk"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
    bite: { strike: ["tusk"], limb: ["tusk"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
    grapple: { strike: ["trunk"], limb: ["trunk1", "trunk2", "trunk3"], clash: ["tusk"], onto: ["face", "neck", "head", "shoulder", "back", "leg"], aim: { trunk1: 1, trunk2: 0.8, trunk3: 0.5, neck: 0.4 } },
    finish: { strike: ["tusk"], limb: ["tusk"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
  },
  regions: {
    face: ["head", "jaw", "trunk1", "trunk2", "trunk3"], trunk: ["trunk2", "trunk3"], head: ["head", "ear"], neck: ["neck", "ear"], shoulder: ["body", "nf1", "ff1"],
    back: ["body"], flank: ["body"], leg: ["nf1", "nf2", "ff1", "ff2"],
  },
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "heavy",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_thigh"] },
  feet: {
    front: [{ joint: "nf2", at: [155, 136] }, { joint: "ff2", at: [131, 134] }],
    hind: [{ joint: "nh2", at: [54, 136] }, { joint: "fh2", at: [84, 134] }],
  },
  float: { draft: 6, swimmer: false },
};
