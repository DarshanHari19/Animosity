import { edged, facet, farCopy, poly } from "../shapes";
import { tracks } from "../clip-tools";
import type { ActionName, Override, Rig } from "../types";

// A lizard on bent legs: the belly rides a hand's breadth above the sand, the elbows out, three long claws on each foot.
const foreUpper = [
  poly("base", "140,98 158,96 170,110 164,118 152,116 142,108"),
  facet("light", "146,100 156,99 164,108 154,108"),
  facet("shade", "142,108 152,113 166,116 164,118 152,116"),
];
const foreLower = [poly("base", "154,112 166,112 168,126 156,126"), facet("shade", "154,112 159,113 159,126 156,126")];
const foreFoot = [
  poly("base", "154,124 168,124 184,131 188,136 178,136 174,133 170,136 160,136 156,133 152,136"),
  facet("cream", "182,132 189,136 181,136"),
  facet("cream", "172,133 177,136 171,136"),
  facet("cream", "161,134 166,136 159,136"),
];
const hindThigh = [
  poly("base", "80,96 100,92 114,104 106,116 90,122 78,112"),
  facet("light", "86,98 98,95 106,102 94,104"),
  facet("shade", "106,100 114,104 106,116 90,122 78,112 90,114 102,110 106,104"),
];
const hindShin = [poly("base", "78,112 90,114 86,126 76,126"), facet("shade", "78,112 83,113 81,126 76,126")];
const hindFoot = [
  poly("base", "74,124 88,124 102,131 106,136 96,136 92,133 88,136 80,136 76,133 72,136"),
  facet("cream", "100,132 107,136 99,136"),
  facet("cream", "90,133 95,136 89,136"),
  facet("cream", "79,134 84,136 77,136"),
];

/**
 * The dragon's bite and finish carry the head up and away from what it has bitten once the jaws have shut, as a lizard shakes its prey
 * clear, where the family clip drops the head onto it: the face of an equal dragon, or of a bear it is finishing, stays in view.
 */
const BITE_LEAN = tracks({ head: [0, -16, -9, 4, -12, -8, -5, 0] });
/** It lets go and draws back at once: its head is not long over what it has bitten. */
const BITE: Override = (base) => {
  const leaned = BITE_LEAN(base);
  const draw: Record<number, number> = { 4: 0.85, 5: 0.6, 6: 0.35 };
  return { ...leaned, keys: leaned.keys.map((k, i) => (draw[i] === undefined ? k : { ...k, root: { ...k.root, advance: draw[i] } })) };
};
const FINISH_LEAN = tracks({ head: [0, -6, -4, 4, -20, -14], neck: [0, 0, -2, 4, -8, -6] });
/** The lunge comes late: the dragon holds back at the wind-up's end and closes on its snap, so its head is not long in front of what it finishes. */
const FINISH: Override = (base) => {
  const leaned = FINISH_LEAN(base);
  return { ...leaned, keys: leaned.keys.map((k, i) => (i === 2 ? { ...k, root: { ...k.root, advance: 0.45 } } : k)) };
};
const SIGNATURE: Partial<Record<ActionName, Override>> = { bite: BITE, finish: FINISH };

export const KOMODO: Rig = {
  species: "Komodo dragon",
  family: "reptile",
  signature: SIGNATURE,
  palette: {
    base: "#7C7458", shade: "#4C4533", light: "#A59C79", far: "#4A4331", farShade: "#2F2B1F",
    accent: "#D2A94C", accentDark: "#7E6024", cream: "#F2E9CC", ink: "#17130B", mouth: "#B0455A", eye: "#FF9F2E",
  },
  joints: [
    { id: "body", parent: null, pivot: [120, 96] },
    { id: "neck", parent: "body", pivot: [154, 92] },
    { id: "head", parent: "neck", pivot: [196, 66] },
    { id: "jaw", parent: "head", pivot: [205, 82] },
    { id: "tail1", parent: "body", pivot: [88, 98] },
    { id: "tail2", parent: "tail1", pivot: [58, 102] },
    { id: "tail3", parent: "tail2", pivot: [30, 106] },
    { id: "nf1", parent: "body", pivot: [150, 100] },
    { id: "nf2", parent: "nf1", pivot: [160, 114] },
    { id: "nf3", parent: "nf2", pivot: [160, 126] },
    { id: "nh1", parent: "body", pivot: [92, 100] },
    { id: "nh2", parent: "nh1", pivot: [82, 114] },
    { id: "nh3", parent: "nh2", pivot: [80, 126] },
    { id: "ff1", parent: "body", pivot: [134, 98] },
    { id: "ff2", parent: "ff1", pivot: [146, 112] },
    { id: "ff3", parent: "ff2", pivot: [146, 124] },
    { id: "fh1", parent: "body", pivot: [112, 98] },
    { id: "fh2", parent: "fh1", pivot: [102, 112] },
    { id: "fh3", parent: "fh2", pivot: [100, 124] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -16, -3) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -16, -3) },
    { joint: "ff3", layer: "far", shapes: farCopy(foreFoot, -16, -3) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, 20, -3) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindShin, 20, -3) },
    { joint: "fh3", layer: "far", shapes: farCopy(hindFoot, 20, -3) },

    // A thick tail, a third of the animal, tapering to a point; no ridge along it.
    { joint: "tail3", layer: "main", shapes: [
      poly("base", "32,102 14,108 2,112 4,116 20,116 32,114"),
      facet("accentDark", "26,104 30,103 28,115 24,115"),
    ] },
    { joint: "tail2", layer: "main", shapes: [
      poly("base", "60,94 30,102 28,114 58,114"),
      facet("accentDark", "50,96 54,95 52,114 48,114"),
      facet("accent", "30,110 56,110 58,114 28,114"),
    ] },
    { joint: "tail1", layer: "main", shapes: [
      poly("base", "92,86 58,94 56,114 92,112"),
      facet("light", "62,95 90,88 90,92 62,99"),
      facet("accentDark", "78,88 82,87 80,112 76,112"),
      facet("accent", "58,108 90,106 92,112 56,114"),
    ] },

    { joint: "body", layer: "main", shapes: [
      // A long barrel, narrower than a crocodile's, banded in ochre; the belly is the pale part.
      poly("base", "78,96 96,88 122,85 150,86 166,92 170,102 158,110 130,112 100,111 82,106"),
      facet("light", "84,96 98,90 122,88 148,89 160,94 136,96 108,97"),
      facet("accentDark", "98,88 102,87 104,110 100,110"),
      facet("accentDark", "118,86 122,86 124,111 120,111"),
      facet("accentDark", "138,87 142,87 144,110 140,110"),
      facet("accent", "84,106 108,108 138,108 162,104 158,110 130,112 100,111 82,106"),
    ] },

    // A long neck, the loose skin in folds along it and hanging under the throat.
    { joint: "neck", layer: "main", shapes: [
      poly("base", "146,84 168,72 194,56 206,62 204,84 192,92 164,104 148,104"),
      facet("light", "152,86 170,74 192,60 192,66 172,80 156,92"),
      facet("shade", "160,98 172,90 177,96 165,103"),
      facet("shade", "178,86 190,80 193,88 183,93"),
      poly("accentDark", "170,98 192,92 197,100 189,106 177,104"),
      facet("accent", "176,99 190,95 192,99 186,102"),
    ] },

    // The inside of the mouth shows in the gap when the jaw is open: the top edge on the head, the bottom on the jaw.
    { joint: "head", layer: "main", shapes: [
      poly("mouth", "207,79 258,76 260,86 209,88", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [
      // The forked tongue, flickering out over the lower jaw.
      facet("mouth", "229,84 256,83 263,80 262,84 264,88 261,87 257,91 229,89"),
      edged("base", "203,80 253,79 258,86 251,92 214,92 203,89", { detail: false }),
      facet("shade", "205,87 251,87 249,92 214,92 203,89"),
      facet("cream", "216,79 219,86 222,79"),
      facet("cream", "229,79 232,86 236,79"),
      facet("cream", "242,79 246,86 249,79"),
    ] },
    { joint: "head", layer: "main", shapes: [
      // A narrow, tapering head with a domed brow and a small eye: long-faced, not flat.
      edged("base", "189,56 207,49 229,52 251,62 262,72 255,80 229,80 205,80 192,74", { detail: false }),
      facet("light", "207,52 229,54 249,63 227,62 207,60"),
      facet("shade", "194,71 229,80 205,80 192,74"),
      facet("ink", "253,66 258,67 258,71 253,70"),
      edged("base", "200,50 207,45 218,46 220,54 209,58", { detail: false }),
      facet("ink", "203,53 218,50 219,53 204,57", { eyes: "open" }),
      facet("eye", "207,53 215,53 215,60 207,60", { eyes: "open" }),
      facet("ink", "210,54 214,54 214,60 210,60", { eyes: "open" }),
      facet("ink", "206,52 210,52 216,61 211,61", { eyes: "dazed" }),
      facet("ink", "211,52 216,52 210,61 206,61", { eyes: "dazed" }),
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
  // The grip is the family's own, with the neck held level: a Komodo holds on and shakes, it does not roll (the death roll is the crocodile's).
  oneSided: ["grapple"],
  chains: {
    jaw: { joints: ["neck"], bend: 1 },
  },
  anchors: {
    jaw: { joint: "head", at: [253, 76] },
    snout: { joint: "head", at: [262, 76] },
    face: { joint: "head", at: [244, 74] },
    head: { joint: "head", at: [213, 66] },
    neck: { joint: "neck", at: [176, 92] },
    shoulder: { joint: "body", at: [150, 94] },
    flank: { joint: "body", at: [108, 98] },
    back: { joint: "body", at: [118, 88] },
    leg: { joint: "nf1", at: [158, 108] },
    swim: { joint: "body", at: [120, 100] },
    mark_shoulder: { joint: "body", at: [148, 96] },
    mark_flank: { joint: "body", at: [118, 94] },
    mark_haunch: { joint: "body", at: [92, 98] },
    mark_chest: { joint: "body", at: [140, 106] },
    mark_belly: { joint: "body", at: [112, 106] },
    mark_tail: { joint: "tail1", at: [72, 104] },
  },
  contacts: {
    charge: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "leg", "flank"], aim: { neck: 1 } },
    bite: { strike: ["snout"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "leg", "flank"], aim: { neck: 1 } },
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
  float: { draft: 10, swimmer: false },
};
