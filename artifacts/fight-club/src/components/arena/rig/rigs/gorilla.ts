import { edged, facet, farCopy, poly } from "../shapes";
import type { Rig } from "../types";

// A silverback on its knuckles: shoulders far above the hips, arms longer than its legs, the head carried low
// and forward under a heavy brow. The arms are named as a four-legged animal's forelegs are (nf, ff), so the
// feet, the grips and the stances work as they do for the others; its front feet are its knuckles.
const foreArm = [
  poly("base", "138,48 166,50 176,68 170,98 148,100 136,74"),
  facet("light", "142,52 164,54 170,68 158,66"),
  // Rim light: a thin lit edge on the outer contour, so the dark coat reads against dark water and grey hide.
  facet("light", "166,50 176,68 170,98 166,98 171,68 164,53"),
  facet("shade", "136,74 148,100 154,100 146,78"),
  facet("shade", "150,92 170,94 170,98 148,100"),
];
const foreLower = [
  poly("base", "147,94 169,95 168,124 149,125"),
  facet("shade", "147,94 154,95 153,124 149,125"),
  facet("light", "160,97 167,97 166,112 160,112"),
];
// The knuckles: a closed fist with its back to the ground.
const fist = [
  poly("base", "145,120 170,119 180,128 180,136 143,136 141,128"),
  facet("light", "148,121 168,121 174,127 150,127"),
  facet("ink", "154,130 156,130 156,136 154,136"),
  facet("ink", "161,130 163,130 163,136 161,136"),
  facet("ink", "168,130 170,130 170,136 168,136"),
];
const hindThigh = [
  poly("base", "62,74 94,72 100,96 90,112 72,112 60,94"),
  facet("light", "68,76 90,76 94,88 76,86"),
  facet("light", "62,74 94,72 100,96 96,95 91,76 64,78"),
  facet("shade", "60,94 72,112 80,112 70,92"),
];
const hindShin = [poly("base", "72,106 94,106 92,128 76,128"), facet("shade", "72,106 80,106 78,128 76,128")];
const hindFoot = [
  poly("base", "70,124 94,124 102,132 102,136 66,136 66,130"),
  facet("light", "74,125 92,125 96,130 76,130"),
  facet("ink", "86,131 88,131 88,136 86,136"),
  facet("ink", "93,131 95,131 95,136 93,136"),
];

export const GORILLA: Rig = {
  species: "Gorilla",
  family: "primate",
  palette: {
    base: "#4F5467", shade: "#2C2F3B", light: "#9096B2", far: "#30333F", farShade: "#1E2029",
    accent: "#B8BCCB", accentDark: "#7C6A60", cream: "#E8DCC4", ink: "#0C0D13", mouth: "#5A1A22", eye: "#F2D27A",
  },
  joints: [
    { id: "body", parent: null, pivot: [112, 84] },
    { id: "neck", parent: "body", pivot: [162, 48] },
    { id: "head", parent: "neck", pivot: [186, 56] },
    { id: "jaw", parent: "head", pivot: [196, 72] },
    { id: "nf1", parent: "body", pivot: [152, 60] },
    { id: "nf2", parent: "nf1", pivot: [158, 96] },
    { id: "nf3", parent: "nf2", pivot: [158, 122] },
    { id: "nh1", parent: "body", pivot: [84, 84] },
    { id: "nh2", parent: "nh1", pivot: [82, 108] },
    { id: "nh3", parent: "nh2", pivot: [83, 126] },
    { id: "ff1", parent: "body", pivot: [136, 58] },
    { id: "ff2", parent: "ff1", pivot: [144, 94] },
    { id: "ff3", parent: "ff2", pivot: [144, 120] },
    { id: "fh1", parent: "body", pivot: [100, 84] },
    { id: "fh2", parent: "fh1", pivot: [100, 108] },
    { id: "fh3", parent: "fh2", pivot: [96, 126] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreArm, -18, -2) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -18, -2) },
    { joint: "ff3", layer: "far", shapes: farCopy(fist, -18, -2) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 22, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindShin, 22, -2) },
    { joint: "fh3", layer: "far", shapes: farCopy(hindFoot, 22, -2) },

    // A barrel of a body: the hump of the shoulders, the silver saddle, a sagging belly.
    { joint: "body", layer: "main", shapes: [
      poly("base", "58,76 76,60 106,50 136,38 160,36 178,52 178,82 166,100 132,108 98,108 70,100 56,90"),
      facet("accent", "76,62 106,52 134,40 148,40 132,58 104,66 82,70"),
      facet("light", "134,42 156,38 170,50 150,52"),
      facet("light", "58,76 76,60 106,50 136,38 160,36 178,52 175,53 159,40 136,42 106,54 78,64 61,78"),
      facet("light", "178,52 178,82 175,82 175,54"),
      facet("shade", "70,100 98,108 132,108 166,100 170,92 140,98 108,96 74,92"),
    ] },

    { joint: "neck", layer: "main", shapes: [
      poly("base", "146,38 178,36 188,50 186,74 164,82 148,68"),
      facet("shade", "150,70 164,80 186,74 184,66 166,70"),
      facet("light", "146,38 178,36 188,50 185,50 177,40 148,41"),
    ] },

    // Mouth interior: hinge and palate on the head, floor on the jaw.
    { joint: "head", layer: "main", shapes: [
      poly("mouth", "198,70 220,70 220,80 200,82", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [
      edged("accentDark", "194,70 218,72 218,82 208,90 196,88 192,78", { detail: false }),
      facet("cream", "208,72 210,66 213,72"),
      facet("cream", "200,72 202,68 204,72"),
      facet("shade", "196,86 208,88 204,92 194,88"),
    ] },
    { joint: "head", layer: "main", shapes: [
      // The skull, a crest on top, and a heavy brow.
      edged("base", "174,40 188,22 204,26 214,36 222,48 224,62 220,72 200,72 190,76 178,70 172,54", { detail: false }),
      facet("light", "178,40 188,26 202,30 210,38 196,38 184,44"),
      facet("light", "188,22 204,26 214,36 222,48 219,49 212,38 203,29 189,26"),
      facet("shade", "174,56 190,70 190,76 178,70 172,54"),
      // The bare face: darker skin round the eyes and nose, and a lip.
      facet("accentDark", "196,42 218,46 224,60 220,72 200,72 194,60"),
      facet("ink", "192,42 218,44 220,50 194,52"),
      facet("ink", "216,56 222,56 222,62 216,62"),
      facet("ink", "206,66 216,66 216,68 206,68"),
      facet("ink", "199,51 210,52 209,57 200,56", { eyes: "open" }),
      facet("eye", "203,53 207,53 207,55 203,55", { eyes: "open" }),
      facet("ink", "198,50 202,49 210,58 206,59", { eyes: "dazed" }),
      facet("ink", "207,49 211,51 201,59 198,57", { eyes: "dazed" }),
      // The near ear.
      edged("base", "176,52 172,60 178,66", { detail: false }),
    ] },

    { joint: "nh1", layer: "main", shapes: hindThigh },
    { joint: "nh2", layer: "near", shapes: hindShin },
    { joint: "nh3", layer: "near", shapes: hindFoot },
    { joint: "nf1", layer: "main", shapes: foreArm },
    { joint: "nf2", layer: "near", shapes: foreLower },
    { joint: "nf3", layer: "near", shapes: fist },
  ],
  limp: [
    { joint: "neck", bend: -1 },
    { joint: "head", bend: -1 },
    { joint: "jaw", bend: -1 },
  ],
  chains: {
    hand_r: { joints: ["nf1", "nf2"], bend: 1 },
    hand_l: { joints: ["ff1", "ff2"], bend: 1 },
  },
  anchors: {
    jaw: { joint: "head", at: [224, 70] },
    hand_r: { joint: "nf3", at: [176, 130] },
    hand_l: { joint: "ff3", at: [158, 128] },
    face: { joint: "head", at: [220, 58] },
    head: { joint: "head", at: [204, 34] },
    neck: { joint: "neck", at: [170, 54] },
    shoulder: { joint: "body", at: [160, 52] },
    flank: { joint: "body", at: [108, 82] },
    back: { joint: "body", at: [106, 56] },
    leg: { joint: "nf2", at: [158, 108] },
    swim: { joint: "body", at: [112, 84] },
    mark_shoulder: { joint: "body", at: [152, 56] },
    mark_flank: { joint: "body", at: [110, 76] },
    mark_haunch: { joint: "body", at: [80, 76] },
    mark_chest: { joint: "body", at: [158, 86] },
    mark_belly: { joint: "body", at: [112, 96] },
    mark_thigh: { joint: "nh1", at: [78, 94] },
  },
  contacts: {
    // A knuckle swung in, a bite, a two-handed clinch, and both fists brought down together.
    charge: { strike: ["hand_r"], limb: ["nf2", "nf3"], onto: ["face", "head", "neck", "shoulder", "flank", "back", "leg"], aim: { nf1: 1 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "head", "neck", "shoulder", "flank", "back", "leg"], aim: { neck: 1 } },
    grapple: { strike: ["hand_r", "hand_l"], limb: ["nf2", "nf3", "ff2", "ff3"], onto: ["neck", "shoulder", "back", "leg"], spare: ["trunk"], aim: { nf1: 1 },
      // A fist may rest on the mane, ear or crest at the top of the other's neck, each within reach of its own hand.
      also: [
        { at: "hand_r", limb: ["nf2", "nf3"], onto: ["head"], reach: 40 },
        { at: "hand_l", limb: ["ff2", "ff3"], onto: ["head"], reach: 40 },
      ] },
    finish: { strike: ["hand_r"], limb: ["nf1", "nf2", "nf3", "ff1", "ff2", "ff3"], onto: ["face", "head", "neck", "shoulder", "back", "flank", "leg"], aim: { nf1: 1 } },
  },
  regions: {
    face: ["head", "jaw"], head: ["head", "jaw"], neck: ["neck"], shoulder: ["body", "nf1", "ff1"],
    back: ["body"], flank: ["body"], leg: ["nf1", "nf2", "nf3", "ff1", "ff2", "ff3", "nh1", "nh2", "nh3", "fh1", "fh2", "fh3"],
  },
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "upright",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_thigh"] },
  feet: {
    front: [{ joint: "nf3", at: [166, 136] }, { joint: "ff3", at: [148, 134] }],
    hind: [{ joint: "nh3", at: [80, 136] }, { joint: "fh3", at: [102, 134] }],
  },
  float: { draft: 12, swimmer: false },
};
