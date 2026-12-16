import { edged, facet, farCopy, poly } from "../shapes";
import type { Rig, Shape, Vec } from "../types";

// A tiger is not a lion without its mane: a long, low body with the hind legs set well back, no mane at all, a broad head
// with a white ruff of cheek fur, bold dark stripes that stay readable when the animal is small, a white belly and chest,
// and a long tail ringed to the tip. Its joints are a feline's (the lion's names), so the feline clips move it.
const moved = (shapes: Shape[], dx: number, dy = 0): Shape[] => shapes.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => [x + dx, y + dy] as Vec) }));

// Near-side legs. The far pair is a shifted, darker copy.
const foreUpper = [
  poly("base", "146,66 165,70 171,86 166,106 151,108 143,92"),
  facet("light", "150,70 163,74 166,86 158,84"),
  facet("shade", "146,68 150,68 146,90 154,108 151,108 143,92"),
  facet("accent", "145,80 156,82 158,88 144,88"),
  facet("accent", "147,94 160,96 160,101 146,100"),
  facet("cream", "159,98 166,98 166,106 154,108"),
];
const foreLower = [
  poly("base", "151,100 165,101 163,126 151,127"),
  facet("shade", "151,100 156,101 155,126 151,127"),
  facet("accent", "152,108 164,109 164,113 152,112"),
  facet("accent", "152,117 163,118 163,122 152,121"),
];
const forePaw = [
  poly("base", "149,123 164,122 173,129 174,136 148,136"),
  facet("cream", "152,125 163,124 170,129 154,130"),
  facet("ink", "161,131 163,131 163,136 161,136"),
  facet("ink", "167,131 169,131 169,136 167,136"),
];
// The hind legs: the lion's, set 18 units back, with a heavier thigh.
const hindThigh = moved([
  poly("base", "58,70 78,60 96,70 98,90 88,108 72,108 60,92"),
  facet("light", "66,70 78,64 92,72 76,76"),
  facet("shade", "92,70 96,70 98,90 88,108 80,108 90,90"),
  facet("accent", "62,78 74,76 74,82 62,86"),
  facet("accent", "64,92 78,92 80,98 66,100"),
  facet("accent", "82,80 94,82 94,88 82,88"),
], -18, 2);
const hindShin = moved([
  poly("base", "74,98 90,100 76,122 66,117"),
  facet("shade", "74,98 80,100 70,119 66,117"),
  facet("accent", "74,104 86,106 84,110 72,108"),
], -18, 2);
const hindFoot = moved([
  poly("base", "65,115 77,118 76,128 86,131 86,136 62,136 63,124"),
  facet("cream", "66,128 80,129 82,132 66,132"),
  facet("ink", "73,132 75,132 75,136 73,136"),
  facet("ink", "79,132 81,132 81,136 79,136"),
], -18, 0);

export const TIGER: Rig = {
  species: "Tiger",
  family: "feline",
  palette: {
    base: "#F08A1C", shade: "#BE5A10", light: "#FFB347", far: "#A8530F", farShade: "#7A3A08",
    accent: "#241410", accentDark: "#100806", cream: "#FFF4DE", ink: "#1B0F08", mouth: "#57130F", eye: "#F4F060",
  },
  joints: [
    { id: "body", parent: null, pivot: [108, 84] },
    { id: "neck", parent: "body", pivot: [158, 76] },
    { id: "head", parent: "neck", pivot: [178, 62] },
    { id: "jaw", parent: "head", pivot: [192, 72] },
    { id: "tail1", parent: "body", pivot: [44, 70] },
    { id: "tail2", parent: "tail1", pivot: [20, 78] },
    { id: "tail3", parent: "tail2", pivot: [8, 64] },
    { id: "nf1", parent: "body", pivot: [155, 80] },
    { id: "nf2", parent: "nf1", pivot: [158, 104] },
    { id: "nf3", parent: "nf2", pivot: [157, 124] },
    { id: "nh1", parent: "body", pivot: [60, 82] },
    { id: "nh2", parent: "nh1", pivot: [64, 104] },
    { id: "nh3", parent: "nh2", pivot: [53, 120] },
    { id: "ff1", parent: "body", pivot: [137, 77] },
    { id: "ff2", parent: "ff1", pivot: [140, 101] },
    { id: "ff3", parent: "ff2", pivot: [139, 121] },
    { id: "fh1", parent: "body", pivot: [82, 80] },
    { id: "fh2", parent: "fh1", pivot: [86, 102] },
    { id: "fh3", parent: "fh2", pivot: [75, 118] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -18, -3) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -18, -3) },
    { joint: "ff3", layer: "far", shapes: farCopy(forePaw, -18, -3) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 22, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindShin, 22, -2) },
    { joint: "fh3", layer: "far", shapes: farCopy(hindFoot, 22, -2) },

    // The long tail, ringed to a dark tip, behind the body.
    { joint: "tail1", layer: "back", shapes: [
      poly("base", "50,62 52,76 26,86 10,82 12,72 28,72"),
      facet("accent", "40,66 46,64 46,80 40,81"),
      facet("accent", "28,72 34,71 34,84 28,86"),
    ] },
    { joint: "tail2", layer: "back", shapes: [
      poly("base", "24,72 24,86 6,80 0,64 8,60 14,70"),
      facet("accent", "16,76 21,74 21,86 15,84"),
      facet("accent", "4,70 9,66 11,76 5,76"),
    ] },
    { joint: "tail3", layer: "back", shapes: [
      poly("base", "10,66 2,64 0,40 10,34 16,46 12,60"),
      poly("accentDark", "8,44 0,42 2,28 10,24 16,32 12,44"),
      facet("accent", "2,54 12,56 13,60 3,58"),
    ] },

    // A long, low body: the cream belly and chest under dark stripes that come down from the spine.
    { joint: "body", layer: "main", shapes: [
      poly("base", "42,70 58,58 90,56 122,50 154,48 176,60 180,84 168,98 144,102 114,96 88,97 60,98 44,88"),
      facet("light", "50,68 66,60 92,58 122,53 152,50 144,60 120,62 94,66 66,68"),
      facet("cream", "70,92 90,89 114,88 144,95 168,95 166,99 144,103 114,97 88,97 62,98"),
      facet("shade", "44,86 60,96 62,86"),
      // Stripes: wedges that come off the spine and taper toward the belly.
      facet("accent", "58,60 68,58 72,78 64,82"),
      facet("accent", "76,58 86,57 92,76 82,80"),
      facet("accent", "94,56 104,55 108,74 98,78"),
      facet("accent", "112,53 122,52 126,72 116,76"),
      facet("accent", "130,50 140,49 142,66 134,70"),
      facet("accent", "148,50 158,50 156,60 150,62"),
      facet("accent", "70,86 78,84 80,92 72,92"),
      facet("accent", "100,84 108,83 110,90 102,90"),
    ] },

    // No mane: a thick, striped neck that carries the broad head.
    { joint: "neck", layer: "main", shapes: [
      poly("base", "144,52 162,44 180,50 186,68 180,90 160,98 142,86 138,68"),
      facet("light", "150,52 164,46 176,52 160,56"),
      facet("cream", "150,84 168,86 178,90 160,98 146,90"),
      facet("accent", "146,56 154,52 156,66 148,70"),
      facet("accent", "160,48 168,46 170,62 162,64"),
      facet("accent", "172,60 182,58 183,72 176,72"),
      facet("accent", "150,72 158,72 158,80 150,80"),
    ] },

    // Mouth interior: hinge and palate on the head, floor on the jaw.
    { joint: "head", layer: "main", shapes: [
      poly("mouth", "190,70 226,71 226,81 192,82", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [
      edged("cream", "188,71 210,75 228,75 224,84 214,89 198,88 189,80", { detail: false }),
      facet("shade", "197,78 226,76 222,83 213,87 201,86"),
      facet("cream", "214,76 217,70 220,76"),
    ] },
    { joint: "head", layer: "main", shapes: [
      facet("cream", "207,70 210,79 213,71"),
      facet("cream", "220,70 223,78 226,70"),
      // A broad skull, with a white ruff swept back from the cheek.
      edged("base", "180,44 196,38 210,43 218,54 230,60 236,68 231,75 215,75 198,74 190,78 184,86 176,82 178,72 172,76 175,62 176,52", { detail: false }),
      facet("light", "186,44 198,40 208,45 214,54 200,52 188,53"),
      facet("cream", "178,70 196,68 214,70 214,75 198,75 190,79 184,86 176,82 178,72"),
      facet("cream", "172,76 178,72 182,84 176,82"),
      facet("cream", "216,60 232,62 236,68 231,75 216,75 210,66"),
      facet("shade", "176,56 184,66 178,70 175,62"),
      // Forehead stripes and cheek bars.
      facet("accent", "190,43 194,42 196,52 191,52"),
      facet("accent", "198,41 202,42 203,50 198,50"),
      facet("accent", "178,58 190,61 190,65 178,63"),
      facet("accent", "180,66 194,66 194,70 181,70"),
      facet("ink", "222,58 233,60 235,67 228,68 222,63"),
      facet("ink", "212,69 214,69 214,71 212,71"),
      facet("ink", "217,70 219,70 219,72 217,72"),
      facet("ink", "193,47 212,55 210,59 194,54", { eyes: "open" }),
      facet("eye", "196,54 208,58 204,62 197,60", { eyes: "open" }),
      facet("ink", "202,56 205,57 204,61 201,60", { eyes: "open" }),
      facet("ink", "195,50 198,49 209,60 206,61", { eyes: "dazed" }),
      facet("ink", "206,49 209,51 198,62 195,60", { eyes: "dazed" }),
      // Near ear: round, with a white spot behind it.
      edged("base", "178,48 178,34 192,38 194,46", { detail: false }),
      facet("accentDark", "181,44 181,38 189,40 190,45"),
      facet("cream", "181,40 186,40 186,44 181,44"),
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
    neck: { joint: "neck", at: [170, 62] },
    shoulder: { joint: "body", at: [158, 70] },
    flank: { joint: "body", at: [104, 80] },
    back: { joint: "body", at: [100, 58] },
    leg: { joint: "nf2", at: [158, 112] },
    swim: { joint: "body", at: [108, 80] },
    mark_shoulder: { joint: "body", at: [148, 72] },
    mark_flank: { joint: "body", at: [106, 76] },
    mark_haunch: { joint: "body", at: [66, 74] },
    mark_chest: { joint: "body", at: [154, 90] },
    mark_belly: { joint: "body", at: [108, 88] },
    mark_thigh: { joint: "nh1", at: [58, 94] },
  },
  contacts: {
    charge: { strike: ["jaw"], limb: ["head", "jaw", "neck"], onto: ["face", "neck", "shoulder", "head", "leg"], aim: { neck: 1 } },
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
    hind: [{ joint: "nh3", at: [56, 136] }, { joint: "fh3", at: [78, 134] }],
  },
  float: { draft: 12, swimmer: false },
};
