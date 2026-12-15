import { edged, facet, farCopy, poly } from "../shapes";
import type { Rig } from "../types";

// Near-side legs. The far pair is a shifted, darker copy.
const foreUpper = [
  poly("base", "146,68 164,72 170,86 165,106 151,108 143,92"),
  facet("light", "150,72 163,76 166,88 158,86"),
  facet("shade", "146,70 150,70 146,90 154,108 151,108 143,92"),
  facet("shade", "151,100 165,101 165,106 151,108"),
];
const foreLower = [
  poly("base", "151,100 165,101 163,126 151,127"),
  facet("shade", "151,100 156,101 155,126 151,127"),
];
const forePaw = [
  poly("base", "149,123 164,122 173,129 174,136 148,136"),
  facet("light", "152,124 163,124 169,129 154,129"),
  facet("ink", "161,131 163,131 163,136 161,136"),
  facet("ink", "167,131 169,131 169,136 167,136"),
];
const hindThigh = [
  poly("base", "58,72 76,62 94,72 96,90 88,108 72,108 60,92"),
  facet("light", "66,72 78,66 90,74 76,78"),
  facet("shade", "90,71 94,72 96,90 88,108 80,108 90,90"),
  facet("shade", "60,92 70,98 80,108 72,108"),
];
const hindShin = [
  poly("base", "74,98 90,100 76,122 66,117"),
  facet("shade", "74,98 80,100 70,119 66,117"),
];
const hindFoot = [
  poly("base", "65,115 77,118 76,128 86,131 86,136 62,136 63,124"),
  facet("light", "66,128 80,129 82,132 66,132"),
  facet("ink", "73,132 75,132 75,136 73,136"),
  facet("ink", "79,132 81,132 81,136 79,136"),
];

export const LION: Rig = {
  species: "Lion",
  family: "feline",
  palette: {
    base: "#F2A62E", shade: "#C9701C", light: "#FFCB52", far: "#B36A1C", farShade: "#8C4C12",
    accent: "#B4461B", accentDark: "#6E2712", cream: "#FFE9B5", ink: "#1B0F08", mouth: "#57130F", eye: "#FFF27A",
  },
  joints: [
    { id: "body", parent: null, pivot: [112, 84] },
    { id: "neck", parent: "body", pivot: [158, 76] },
    { id: "head", parent: "neck", pivot: [178, 62] },
    { id: "jaw", parent: "head", pivot: [192, 72] },
    { id: "tail1", parent: "body", pivot: [60, 70] },
    { id: "tail2", parent: "tail1", pivot: [34, 76] },
    { id: "tail3", parent: "tail2", pivot: [19, 65] },
    { id: "nf1", parent: "body", pivot: [155, 80] },
    { id: "nf2", parent: "nf1", pivot: [158, 104] },
    { id: "nf3", parent: "nf2", pivot: [157, 124] },
    { id: "nh1", parent: "body", pivot: [78, 80] },
    { id: "nh2", parent: "nh1", pivot: [82, 102] },
    { id: "nh3", parent: "nh2", pivot: [71, 118] },
    { id: "ff1", parent: "body", pivot: [137, 77] },
    { id: "ff2", parent: "ff1", pivot: [140, 101] },
    { id: "ff3", parent: "ff2", pivot: [139, 121] },
    { id: "fh1", parent: "body", pivot: [100, 78] },
    { id: "fh2", parent: "fh1", pivot: [104, 100] },
    { id: "fh3", parent: "fh2", pivot: [93, 116] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -18, -3) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -18, -3) },
    { joint: "ff3", layer: "far", shapes: farCopy(forePaw, -18, -3) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 22, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindShin, 22, -2) },
    { joint: "fh3", layer: "far", shapes: farCopy(hindFoot, 22, -2) },

    // Tail, behind the body.
    { joint: "tail1", layer: "back", shapes: [poly("base", "66,64 68,76 42,84 30,80 32,71 46,73"), facet("light", "58,66 44,74 46,76 62,70")] },
    { joint: "tail2", layer: "back", shapes: [poly("base", "38,72 38,83 22,76 14,64 22,60 28,70")] },
    { joint: "tail3", layer: "back", shapes: [
      poly("base", "24,69 15,69 12,56 20,54"),
      poly("accentDark", "22,60 12,62 4,50 10,50 6,34 16,44 20,34 24,46 30,44 26,58"),
      facet("accent", "18,56 12,48 17,49 19,42 22,50 22,56"),
    ] },

    { joint: "body", layer: "main", shapes: [
      poly("base", "56,66 72,57 96,60 126,54 156,50 176,62 180,84 168,100 144,104 114,94 90,95 68,96 54,84"),
      facet("light", "62,66 74,60 96,63 126,57 154,53 146,62 124,64 98,69 72,68"),
      facet("shade", "68,96 90,95 114,94 144,104 168,100 166,91 140,94 114,85 88,87 62,85"),
    ] },

    // Mane: two tones of angular locks on the neck, so it lags the face.
    { joint: "neck", layer: "main", shapes: [
      poly("accentDark", "146,44 160,38 158,22 174,30 185,13 194,29 211,22 209,40 224,46 212,57 222,70 209,77 212,96 196,91 195,113 180,101 166,115 160,100 143,103 148,89 134,84 148,73 136,59 150,56"),
      facet("accent", "154,48 165,42 164,31 176,38 186,24 193,37 204,33 201,47 212,52 202,60 208,70 198,74 200,86 188,83 186,100 176,91 166,101 163,89 152,89 158,79 148,75 158,66 149,60 158,57"),
      facet("light", "166,43 176,45 184,33 189,42 176,52 164,52"),
    ] },

    // Mouth interior: hinge and palate on the head, floor on the jaw.
    { joint: "head", layer: "main", shapes: [
      poly("mouth", "190,70 226,71 226,81 192,82", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [
      edged("base", "188,71 210,75 228,75 224,84 214,89 198,88 189,80", { detail: false }),
      facet("cream", "197,78 226,76 222,83 213,87 201,86"),
      facet("cream", "214,76 217,70 220,76"),
      facet("accent", "196,88 205,89 200,96 192,85"),
    ] },
    { joint: "head", layer: "main", shapes: [
      facet("cream", "207,70 210,79 213,71"),
      facet("cream", "220,70 223,78 226,70"),
      edged("base", "181,44 196,39 208,45 216,55 229,60 235,68 230,74 214,74 196,73 190,78 179,70 176,56", { detail: false }),
      facet("light", "186,45 196,42 206,47 213,55 200,53 188,54"),
      facet("shade", "179,70 190,78 196,73 192,66 182,62"),
      facet("cream", "212,62 228,62 235,68 230,74 214,74 208,68"),
      facet("ink", "222,58 233,60 235,67 228,68 222,63"),
      facet("ink", "212,69 214,69 214,71 212,71"),
      facet("ink", "217,70 219,70 219,72 217,72"),
      facet("ink", "192,48 212,56 210,60 193,55", { eyes: "open" }),
      facet("eye", "196,55 208,59 204,63 197,61", { eyes: "open" }),
      facet("ink", "202,57 205,58 204,62 201,61", { eyes: "open" }),
      facet("ink", "195,51 198,50 209,61 206,62", { eyes: "dazed" }),
      facet("ink", "206,50 209,52 198,63 195,61", { eyes: "dazed" }),
      // Near ear, in front of the mane.
      edged("base", "178,48 180,30 193,42", { detail: false }),
      facet("accentDark", "181,44 182,35 189,42"),
    ] },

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
    { joint: "tail3", bend: 1 },
  ],
  chains: {
    paw_r: { joints: ["nf1", "nf2"], bend: 1 },
    paw_l: { joints: ["ff1", "ff2"], bend: 1 },
  },
  anchors: {
    jaw: { joint: "head", at: [232, 69] },
    paw_r: { joint: "nf3", at: [172, 132] },
    paw_l: { joint: "ff3", at: [154, 129] },
    face: { joint: "head", at: [228, 66] },
    head: { joint: "head", at: [205, 52] },
    neck: { joint: "neck", at: [172, 58] },
    shoulder: { joint: "body", at: [158, 72] },
    flank: { joint: "body", at: [106, 80] },
    back: { joint: "body", at: [104, 58] },
    leg: { joint: "nf2", at: [158, 112] },
    swim: { joint: "body", at: [112, 80] },
    mark_shoulder: { joint: "body", at: [148, 74] },
    mark_flank: { joint: "body", at: [110, 76] },
    mark_haunch: { joint: "body", at: [80, 72] },
    mark_chest: { joint: "body", at: [154, 92] },
    mark_belly: { joint: "body", at: [112, 88] },
    mark_thigh: { joint: "nh1", at: [78, 92] },
  },
  contacts: {
    charge: { strike: ["jaw"], limb: ["head", "jaw", "neck"], onto: ["face", "neck", "shoulder", "head", "leg"], aim: { neck: 1 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw", "neck"], onto: ["face", "neck", "shoulder", "head", "leg"], aim: { neck: 1 } },
    grapple: { strike: ["paw_r", "paw_l"], limb: ["nf2", "nf3", "ff2", "ff3"], onto: ["face", "neck", "shoulder", "head", "back", "leg"], spare: ["trunk"], aim: { nf1: 1 },
      // It clings with its head and mane against the body: the muzzle and the mane may lie on the other's neck,
      // shoulder, back, leg, or a trunk hanging there, each within its own reach of its own anchor; never on the
      // other's face or head (an orca's snout), and the paws may not grip a trunk.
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
  // Rears so the paws lead and the face stays out of the other's way, braces low for a low hold, or
  // leaps up at something much bigger.
  holds: [
    { rot: -30, j: { neck: -24, head: 2, nh1: 30, fh1: 26 } },
    { rot: -48, j: { neck: -30, head: 6, nh1: 46, fh1: 42 } },
    { rot: -8, j: { neck: -34, head: -10 } },
    { rot: -20, j: { neck: -46, head: -24 } },
    { rot: -40, lift: 25, j: { neck: -36, head: 0, nh1: 40, fh1: 36 }, lifted: ["nf", "nh", "ff", "fh"] },
    { rot: -10, j: { neck: -50, head: -25, nh1: 40, fh1: 36 } },
    { rot: -45, j: { neck: -30, head: -25, nh1: 40, fh1: 36 } },
    { rot: -10, j: { neck: -50, head: -25, nh1: 10, fh1: 8 } },
    { rot: -45, j: { neck: -50, head: -25, nh1: 60, fh1: 54 } },
    { rot: -30, lift: 50, j: { neck: -18, head: 6 }, lifted: ["nf", "nh", "ff", "fh"] },
    { rot: -30, lift: 110, j: { neck: -10, head: 8 }, lifted: ["nf", "nh", "ff", "fh"] },
    // With the mane held to the standard of the elephant's leg, a few more ways to carry the head clear of it.
    { rot: -25, j: { neck: -60, head: -30, nh1: 20, fh1: 18 } },
    { rot: -55, j: { neck: -45, head: -20, nh1: 66, fh1: 60 } },
    { rot: -35, j: { neck: 10, head: 20, nh1: 34, fh1: 30 } },
    { rot: -15, j: { neck: 24, head: 20 } },
    {},
  ],
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_thigh"] },
  feet: {
    front: [{ joint: "nf3", at: [162, 136] }, { joint: "ff3", at: [144, 133] }],
    hind: [{ joint: "nh3", at: [74, 136] }, { joint: "fh3", at: [96, 134] }],
  },
  float: { draft: 12, swimmer: false },
};
