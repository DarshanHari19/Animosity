import { edged, facet, farCopy, poly } from "../shapes";
import type { Clip, Rig, Shape, Vec } from "../types";
// Shortens a head's muzzle toward its hinge: the swiped paw must reach past the nose, or the nose paints over what it strikes.
const shorter = (shapes: Shape[], hinge: number, k: number, dx = 0, dy = 0): Shape[] =>
  shapes.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => [(x <= hinge ? x : hinge + (x - hinge) * k) + dx, y + dy] as Vec) }));


// A polar bear is not a white grizzly: no shoulder hump (the back is a long, level line that rises gently to the rump), a long
// neck, a small, flat head with a straight Roman profile and a black nose, small round ears, and big flat paws. Off-white fur
// with blue-grey shadow rather than brown, dark claws. It is a swimmer: in the shallows it swims instead of wading.
// Its joints are the lion's names, so the bear clips (clips.ts) move it.

// Near-side legs. The far pair is a shifted, darker copy.
const foreUpper = [
  poly("base", "142,60 166,64 174,86 168,108 148,110 138,88"),
  facet("light", "148,64 164,68 166,80 154,78"),
  facet("shade", "142,62 148,66 144,90 150,110 148,110 138,88"),
];
const foreLower = [
  poly("base", "147,100 169,101 167,127 149,128"),
  facet("shade", "147,100 153,101 153,127 149,128"),
];
const forePaw = [
  poly("base", "142,122 166,120 178,127 180,136 142,136"),
  facet("shade", "142,129 176,129 180,136 142,136"),
  // Dark, short claws on a broad, flat paw.
  poly("ink", "174,127 196,131 175,132"),
  poly("ink", "172,132 196,136 173,136"),
  poly("ink", "166,124 178,124 167,129"),
];
const hindThigh = [
  poly("base", "50,64 76,58 98,66 100,90 90,108 66,108 52,92"),
  facet("light", "58,66 76,61 92,68 70,74"),
  facet("shade", "90,68 98,68 100,90 90,108 82,108 92,88"),
];
const hindShin = [
  poly("base", "64,100 86,102 76,124 58,122"),
  facet("shade", "64,100 72,102 64,124 58,122"),
];
const hindFoot = [
  poly("base", "54,118 78,116 84,124 98,130 98,136 52,136"),
  facet("shade", "54,128 94,130 98,136 52,136"),
  poly("ink", "94,129 102,132 94,134"),
  poly("ink", "92,133 102,136 92,136"),
];

/** Its long neck swings the head a long way: held, it keeps the head low rather than wrenching it up over what holds it. */
const lowHead = (base: Clip): Clip => ({
  ...base,
  keys: base.keys.map((k) => (k.j?.neck === undefined ? k : { ...k, j: { ...k.j, neck: k.j.neck * 0.15, head: (k.j.head ?? 0) * 0.15 } })),
});

export const POLAR_BEAR: Rig = {
  species: "Polar bear",
  family: "bear",
  palette: {
    base: "#F1EEE4", shade: "#A9BACB", light: "#FFFFFF", far: "#C6D0DB", farShade: "#8DA1B6",
    accent: "#7E92A8", accentDark: "#3B4C60", cream: "#FFFFFF", ink: "#18202B", mouth: "#6A2B2B", eye: "#9A6A30",
  },
  joints: [
    { id: "body", parent: null, pivot: [108, 84] },
    { id: "neck", parent: "body", pivot: [156, 74] },
    { id: "head", parent: "neck", pivot: [187, 62] },
    { id: "jaw", parent: "head", pivot: [204, 72] },
    { id: "tail1", parent: "body", pivot: [44, 66] },
    { id: "tail2", parent: "tail1", pivot: [38, 70] },
    { id: "nf1", parent: "body", pivot: [155, 80] },
    { id: "nf2", parent: "nf1", pivot: [158, 104] },
    { id: "nf3", parent: "nf2", pivot: [157, 124] },
    { id: "nh1", parent: "body", pivot: [72, 82] },
    { id: "nh2", parent: "nh1", pivot: [74, 104] },
    { id: "nh3", parent: "nh2", pivot: [66, 120] },
    { id: "ff1", parent: "body", pivot: [137, 77] },
    { id: "ff2", parent: "ff1", pivot: [140, 101] },
    { id: "ff3", parent: "ff2", pivot: [139, 121] },
    { id: "fh1", parent: "body", pivot: [92, 80] },
    { id: "fh2", parent: "fh1", pivot: [96, 102] },
    { id: "fh3", parent: "fh2", pivot: [88, 118] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -18, -3) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -18, -3) },
    { joint: "ff3", layer: "far", shapes: farCopy(forePaw, -18, -3) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 22, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindShin, 22, -2) },
    { joint: "fh3", layer: "far", shapes: farCopy(hindFoot, 22, -2) },

    { joint: "tail1", layer: "back", shapes: [poly("base", "52,64 50,76 38,74 36,66 44,60")] },
    { joint: "tail2", layer: "back", shapes: [poly("shade", "40,66 36,72 30,72 30,66")] },

    // A long, level back: no hump, the line rises a little toward the rump and runs on into the neck.
    { joint: "body", layer: "main", shapes: [
      poly("base", "38,72 44,58 66,50 100,50 130,52 156,56 172,66 176,86 166,100 142,104 112,100 86,101 58,100 42,90"),
      facet("light", "62,52 100,51 130,53 154,57 128,58 98,58 66,58"),
      facet("shade", "38,74 44,90 58,100 64,90 50,82"),
      facet("shade", "100,98 142,103 166,98 158,92 118,92"),
      facet("accent", "70,94 84,93 88,99 72,100"),
    ] },

    // The long neck: it runs level and forward from the shoulders, thinner than the grizzly's.
    { joint: "neck", layer: "main", shapes: shorter([
      poly("base", "146,58 172,52 198,54 210,62 208,78 190,88 160,92 142,78"),
      facet("light", "152,56 174,53 196,55 176,60"),
      facet("shade", "160,88 190,84 207,76 196,80"),
    ], 146, 1) },

    { joint: "head", layer: "main", shapes: shorter([
      poly("mouth", "208,72 242,72 242,79 210,81", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ], 194, 0.62, -4, 0) },
    { joint: "jaw", layer: "main", shapes: shorter([
      edged("base", "206,72 226,75 244,75 240,82 228,86 214,85 207,80", { detail: false }),
      facet("shade", "212,79 240,77 236,83 228,85 216,84"),
      facet("cream", "224,75 227,70 230,75"),
    ], 194, 0.62, -4, 0) },
    { joint: "head", layer: "main", shapes: shorter([
      facet("cream", "220,71 223,78 226,71"),
      facet("cream", "233,71 236,77 239,71"),
      // Small and flat: a low skull and a long straight muzzle with a Roman nose.
      edged("base", "194,54 204,48 216,48 228,52 240,58 248,64 248,70 242,75 226,75 208,76 198,78 192,70 190,60", { detail: false }),
      facet("light", "200,50 214,48 226,52 212,54 200,56"),
      facet("shade", "192,60 198,70 194,76 190,68"),
      facet("ink", "240,57 250,63 250,70 242,70"),
      facet("ink", "228,72 230,72 230,74 228,74"),
      facet("ink", "233,72 235,72 235,74 233,74"),
      facet("ink", "208,54 224,58 222,62 209,59", { eyes: "open" }),
      facet("eye", "211,58 220,60 218,64 212,62", { eyes: "open" }),
      facet("ink", "215,59 218,60 217,63 214,62", { eyes: "open" }),
      facet("ink", "210,54 213,53 223,63 220,64", { eyes: "dazed" }),
      facet("ink", "221,54 224,56 213,66 210,64", { eyes: "dazed" }),
      // Near ear: tiny and round.
      edged("base", "194,52 194,43 203,42 206,50", { detail: false }),
      facet("accent", "196,50 196,45 201,44 203,50"),
    ], 194, 0.62, -4, 0) },

    { joint: "nh1", layer: "main", shapes: hindThigh },
    { joint: "nh2", layer: "near", shapes: hindShin },
    { joint: "nh3", layer: "near", shapes: hindFoot },
    { joint: "nf1", layer: "main", shapes: foreUpper },
    { joint: "nf2", layer: "near", shapes: foreLower },
    { joint: "nf3", layer: "near", shapes: forePaw },
  ],
  signature: { grappled: lowHead },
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
    jaw: { joint: "head", at: [224, 68] },
    paw_r: { joint: "nf3", at: [196, 132] },
    paw_l: { joint: "ff3", at: [178, 129] },
    face: { joint: "head", at: [220, 64] },
    head: { joint: "head", at: [204, 54] },
    neck: { joint: "neck", at: [158, 66] },
    shoulder: { joint: "body", at: [152, 62] },
    flank: { joint: "body", at: [104, 80] },
    back: { joint: "body", at: [100, 54] },
    leg: { joint: "nf2", at: [158, 112] },
    swim: { joint: "body", at: [108, 78] },
    mark_shoulder: { joint: "body", at: [146, 68] },
    mark_flank: { joint: "body", at: [108, 78] },
    mark_haunch: { joint: "body", at: [68, 72] },
    mark_chest: { joint: "body", at: [156, 90] },
    mark_belly: { joint: "body", at: [108, 90] },
    mark_thigh: { joint: "nh1", at: [62, 94] },
  },
  contacts: {
    charge: { strike: ["paw_r"], limb: ["nf2", "nf3"], onto: ["face", "head", "neck", "shoulder", "back", "leg"], aim: { nf1: 1 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw", "neck"], onto: ["face", "neck", "shoulder", "head", "leg"], aim: { neck: 1 } },
    grapple: { strike: ["paw_r", "paw_l"], limb: ["nf2", "nf3", "ff2", "ff3"], onto: ["face", "neck", "shoulder", "head", "back", "leg"], spare: ["trunk"], aim: { nf1: 1 },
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
    hind: [{ joint: "nh3", at: [72, 136] }, { joint: "fh3", at: [94, 134] }],
  },
  // A swimmer: it floats in the shallows as well as the deep, with its back and head out of the water.
  float: { draft: 14, swimmer: true },
};
