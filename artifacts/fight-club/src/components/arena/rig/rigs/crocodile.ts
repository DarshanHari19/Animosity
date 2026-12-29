import { edged, facet, farCopy, poly } from "../shapes";
import { legs } from "../clip-tools";
import type { Override, Rig } from "../types";

const foreUpper = [
  poly("base", "144,108 160,106 172,119 166,128 154,124 143,117"),
  facet("light", "148,109 158,108 165,115 155,114"),
  facet("shade", "143,117 154,121 170,120 166,128 154,124"),
];
const foreLower = [poly("base", "160,118 171,120 170,132 160,132"), facet("shade", "160,118 164,119 164,132 160,132")];
const foreFoot = [
  poly("base", "158,129 171,129 184,133 187,136 179,136 175,134 172,136 165,136 162,134 158,136"),
  facet("cream", "181,134 187,136 181,136"),
  facet("cream", "171,134 174,136 170,136"),
];
const hindThigh = [
  poly("base", "82,106 98,102 108,112 98,124 84,129 77,121"),
  facet("light", "86,108 96,106 102,112 91,114"),
  facet("shade", "102,104 108,112 98,124 84,129 77,121 86,123 96,119 102,112"),
];
const hindShin = [poly("base", "77,119 89,122 85,133 76,132")];
const hindFoot = [
  poly("base", "73,129 87,129 98,133 100,136 92,136 89,134 86,136 79,136 76,134 72,136"),
  facet("cream", "94,134 100,136 94,136"),
  facet("cream", "85,134 88,136 84,136"),
];

/** The saltwater crocodile's signature: it rolls while it holds on. */
const DEATH_ROLL: Override = (base) => ({
  ...base,
  duration: 1500,
  recover: 1160,
  // It throws itself over: all four leave the ground, and the near foreleg reaches as it takes hold. The foreleg is back on the floor at 1,340 ms,
  // so its window closes at 1,420 (the weight ramps out over the last 90), not at the end of the clip.
  lifts: [{ why: "roll", feet: ["nf", "nh", "ff", "fh"], from: 500, to: 1160 }, { why: "rear", feet: ["nf"], from: 0, to: 1420 }],
  keys: [
    base.keys[0]!, base.keys[1]!, base.keys[2]!,
    { t: 660, ease: "in", root: { advance: 1, sy: 0.55, lift: 4 }, j: { ...legs([-30, 20], [30, -16]), jaw: 4, tail2: 20, tail3: 24 } },
    { t: 710, ease: "linear", root: { advance: 1, sy: -0.55, lift: 4 }, j: { ...legs([-36, 26], [34, -18]), jaw: 4, tail2: 6, tail3: 8 } },
    { t: 840, ease: "out", root: { advance: 1, sy: -1, lift: 4 }, j: { ...legs([-40, 30], [36, -20], [-20, 14], [22]), jaw: 4, tail2: -16, tail3: -20 } },
    { t: 940, ease: "in", root: { advance: 1, sy: -0.55, lift: 4 }, j: { ...legs([-24, 16], [24, -10]), jaw: 4, tail2: 4, tail3: 6 } },
    { t: 990, ease: "linear", root: { advance: 1, sy: 0.55, lift: 4 }, j: { ...legs([-10], [14]), jaw: 4, tail2: 20, tail3: 24 } },
    { t: 1160, root: { advance: 1 }, j: { ...legs([-30, 10], [20]), head: -12, jaw: 4, tail2: -12 } },
    { t: 1500 },
  ],
});

export const CROCODILE: Rig = {
  species: "Saltwater crocodile",
  family: "reptile",
  palette: {
    base: "#4FA044", shade: "#2E7034", light: "#8CCB52", far: "#2C6431", farShade: "#1E4A25",
    accent: "#E8D878", accentDark: "#1F5130", cream: "#FFF6D8", ink: "#0F1A0C", mouth: "#6A1C16", eye: "#FFC928",
  },
  joints: [
    { id: "body", parent: null, pivot: [122, 112] },
    { id: "neck", parent: "body", pivot: [158, 110] },
    { id: "head", parent: "neck", pivot: [172, 106] },
    { id: "jaw", parent: "head", pivot: [176, 113] },
    { id: "tail1", parent: "body", pivot: [88, 111] },
    { id: "tail2", parent: "tail1", pivot: [60, 115] },
    { id: "tail3", parent: "tail2", pivot: [34, 119] },
    { id: "nf1", parent: "body", pivot: [152, 112] },
    { id: "nf2", parent: "nf1", pivot: [165, 121] },
    { id: "nf3", parent: "nf2", pivot: [165, 131] },
    { id: "nh1", parent: "body", pivot: [94, 111] },
    { id: "nh2", parent: "nh1", pivot: [83, 122] },
    { id: "nh3", parent: "nh2", pivot: [81, 131] },
    { id: "ff1", parent: "body", pivot: [136, 109] },
    { id: "ff2", parent: "ff1", pivot: [149, 118] },
    { id: "ff3", parent: "ff2", pivot: [149, 128] },
    { id: "fh1", parent: "body", pivot: [114, 108] },
    { id: "fh2", parent: "fh1", pivot: [103, 119] },
    { id: "fh3", parent: "fh2", pivot: [101, 128] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -16, -3) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -16, -3) },
    { joint: "ff3", layer: "far", shapes: farCopy(foreFoot, -16, -3) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 20, -3) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindShin, 20, -3) },
    { joint: "fh3", layer: "far", shapes: farCopy(hindFoot, 20, -3) },

    // Tail: three keeled segments, each overlapping the next.
    { joint: "tail3", layer: "main", shapes: [
      poly("base", "38,113 20,121 4,124 5,128 24,128 38,126"),
      poly("shade", "38,115 33,104 27,116 21,109 16,121"),
    ] },
    { joint: "tail2", layer: "main", shapes: [
      poly("base", "64,104 34,112 30,126 64,126"),
      poly("shade", "64,107 57,93 50,108 43,99 36,114"),
      facet("accent", "34,121 60,120 62,126 32,126"),
    ] },
    { joint: "tail1", layer: "main", shapes: [
      poly("base", "94,98 60,104 56,126 92,126"),
      poly("shade", "92,101 86,85 78,102 71,89 63,106"),
      facet("light", "60,108 90,102 88,106 62,112"),
      facet("accent", "58,121 90,119 92,126 56,126"),
    ] },

    { joint: "body", layer: "main", shapes: [
      // Back scutes first, so the body edge sits over their roots.
      poly("shade", "86,102 94,83 103,99 111,80 121,97 130,79 139,97 147,81 155,99 162,87 167,101"),
      poly("base", "80,100 96,93 122,90 150,92 168,98 172,118 160,127 130,129 100,128 82,122"),
      facet("light", "84,101 98,96 122,93 148,95 162,101 140,102 110,102"),
      facet("shade", "82,116 110,112 140,114 170,110 172,118 140,120 108,119 84,121"),
      facet("accent", "84,120 108,119 140,120 170,117 166,124 160,127 130,129 100,128"),
      facet("ink", "104,119 106,119 107,128 105,128"),
      facet("ink", "124,120 126,120 127,129 125,129"),
      facet("ink", "144,120 146,120 147,128 145,128"),
    ] },

    { joint: "neck", layer: "main", shapes: [
      poly("base", "148,93 170,93 182,112 178,123 154,126"),
      facet("accent", "154,120 178,117 178,123 154,126"),
    ] },

    { joint: "head", layer: "main", shapes: [
      poly("mouth", "176,111 232,110 232,117 178,119", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [
      edged("base", "170,111 232,115 237,119 228,125 192,128 172,123", { detail: false }),
      facet("accent", "174,119 192,121 230,119 228,125 192,128 172,123"),
      facet("cream", "198,115 201,107 204,115"),
      facet("cream", "210,115 213,108 216,115"),
      facet("cream", "222,116 226,108 229,116"),
    ] },
    { joint: "head", layer: "main", shapes: [
      // Upper teeth sit under the snout's lip line and interlock with the lower row.
      facet("cream", "192,112 195,120 198,112"),
      facet("cream", "204,113 207,120 210,113"),
      facet("cream", "216,113 219,120 222,113"),
      facet("cream", "227,113 231,121 234,112"),
      edged("base", "164,99 176,89 190,90 196,98 224,101 236,103 239,110 234,114 196,114 168,116", { detail: false }),
      facet("light", "196,100 224,103 232,105 226,107 196,104"),
      facet("shade", "168,108 196,110 196,114 168,116"),
      // Raised snout tip and eye turret are what read as "crocodile" when small.
      edged("base", "224,102 228,97 235,98 237,104", { detail: false }),
      facet("ink", "229,100 233,100 232,102 229,102"),
      edged("base", "172,94 176,82 188,81 195,92 186,97 176,97", { detail: false }),
      facet("shade", "172,94 176,82 180,84 178,95"),
      facet("eye", "178,86 189,86 191,93 179,93", { eyes: "open" }),
      facet("ink", "184,86 186,89 184,93 182,89", { eyes: "open" }),
      facet("ink", "175,83 193,88 192,91 176,87", { eyes: "open" }),
      facet("ink", "178,84 181,83 191,93 188,94", { eyes: "dazed" }),
      facet("ink", "188,83 191,85 181,95 178,93", { eyes: "dazed" }),
    ] },

    { joint: "nh1", layer: "main", shapes: hindThigh },
    { joint: "nh2", layer: "near", shapes: hindShin },
    { joint: "nh3", layer: "near", shapes: hindFoot },
    { joint: "nf1", layer: "main", shapes: foreUpper },
    { joint: "nf2", layer: "near", shapes: foreLower },
    { joint: "nf3", layer: "near", shapes: foreFoot },
  ],
  limp: [
    { joint: "neck", bend: -1 },
    { joint: "head", bend: -1 },
    { joint: "jaw", bend: -1 },
    { joint: "tail1", bend: 1 },
    { joint: "tail2", bend: 1 },
    { joint: "tail3", bend: 1 },
  ],
  signature: { grapple: DEATH_ROLL },
  oneSided: ["grapple"],
  chains: {
    jaw: { joints: ["neck"], bend: 1 },
  },
  anchors: {
    jaw: { joint: "head", at: [234, 110] },
    face: { joint: "head", at: [226, 106] },
    head: { joint: "head", at: [198, 100] },
    neck: { joint: "neck", at: [164, 102] },
    shoulder: { joint: "body", at: [152, 104] },
    flank: { joint: "body", at: [108, 108] },
    back: { joint: "body", at: [122, 95] },
    leg: { joint: "nf2", at: [165, 126] },
    swim: { joint: "body", at: [122, 108] },
    mark_shoulder: { joint: "body", at: [150, 104] },
    mark_flank: { joint: "body", at: [122, 100] },
    mark_haunch: { joint: "body", at: [96, 104] },
    mark_chest: { joint: "body", at: [140, 114] },
    mark_belly: { joint: "body", at: [114, 114] },
    mark_tail: { joint: "tail1", at: [76, 112] },
  },
  contacts: {
    charge: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "leg", "flank"], aim: { neck: 1 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "leg", "flank"], aim: { neck: 1 } },
    grapple: { strike: ["jaw"], limb: ["head", "jaw", "neck"], onto: ["face", "neck", "shoulder", "head", "leg", "flank"], aim: { neck: 1 } },
    finish: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "leg", "flank"], aim: { neck: 1 } },
  },
  regions: {
    face: ["head", "jaw"], head: ["head", "jaw"], neck: ["neck"], shoulder: ["body", "nf1", "ff1"],
    back: ["body"], flank: ["body"], leg: ["nf1", "nf2", "nf3", "ff1", "ff2", "ff3", "nh1", "nh2", "nh3", "fh1", "fh2", "fh3"],
  },
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "long",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_tail"] },
  feet: {
    front: [{ joint: "nf3", at: [172, 136] }, { joint: "ff3", at: [156, 133] }],
    hind: [{ joint: "nh3", at: [86, 136] }, { joint: "fh3", at: [106, 133] }],
  },
  float: { draft: 8, swimmer: true },
};
