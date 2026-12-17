import { edged, facet, farCopy, poly } from "../shapes";
import { tracks } from "../clip-tools";
import type { ActionName, Override, Rig, Shape } from "../types";

/** Art moved along the body, keeping its colours. */
const moved = (shapes: Shape[], dx: number): Shape[] => shapes.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => [x + dx, y] as [number, number]) }));
/** How far back under the shoulder the forelegs stand: well behind the head, so what grips a leg is not under the muzzle. */
const BACK = -24;
/** The far legs stand a little forward of the near ones, so each shows a leg of its own that reaches the ground, as the elephant's do. */
const FAR_FORE = 24, FAR_HIND = 20;

// Legs like pillars with three blunt toes, set under a barrel: shorter and squarer than the elephant's.
const foreUpperArt = [
  poly("base", "130,70 164,68 172,88 168,106 134,108"),
  facet("light", "138,74 160,72 164,86 152,92"),
  facet("shade", "130,70 138,74 140,108 134,108"),
  facet("shade", "166,80 172,88 168,106 160,106 164,92"),
];
const foreLowerArt = [
  poly("base", "134,98 168,98 170,120 174,136 130,136 136,118"),
  facet("shade", "134,98 142,99 140,136 130,136 136,118"),
  facet("cream", "134,136 135,129 142,129 144,136"),
  facet("cream", "147,136 148,129 156,129 157,136"),
  facet("cream", "160,136 161,130 169,130 172,136"),
];
const hindThigh = [
  poly("base", "28,58 60,50 80,68 74,104 40,106 30,84"),
  facet("light", "36,60 58,54 72,68 56,74"),
  facet("shade", "28,58 38,70 44,106 40,106 30,84"),
  facet("shade", "72,64 80,68 74,104 64,105 70,88"),
];
const hindLower = [
  poly("base", "40,98 76,98 72,120 78,136 34,136 42,118"),
  facet("shade", "40,98 48,99 46,136 34,136 42,118"),
  facet("cream", "46,136 47,129 55,129 57,136"),
  facet("cream", "60,136 61,130 69,130 72,136"),
];

const foreUpper = moved(foreUpperArt, BACK), foreLower = moved(foreLowerArt, BACK);

/**
 * The rhinoceros' own charge: the head stays low from the wind-up to the contact, so the horn is what leads and
 * what touches. The head is pitched down by the stroke of the neck and the head together, until the horn
 * points straight ahead.
 */
const CHARGE: Override = tracks({
  neck: [0, 20, 22, 14, 8, 2, 0],
  head: [0, 16, 18, 16, 10, 4, 0],
});

/** A gore: the head comes down for the jab and the horn is what lands, never the jaw. */
const GORE: Override = tracks({ neck: [0, 12, 20, 12, 0], head: [0, 8, 14, 8, 0], jaw: [0, 0, 0, 0, 0] });

/** Held, it throws its head up and back, so what grips its legs is not under its muzzle. */
const HELD: Override = tracks({ neck: [0, -10, -26, -18, -26, 0], head: [0, -6, -18, -12, -18, 0] });

const SIGNATURE: Partial<Record<ActionName, Override>> = {
  charge: CHARGE,
  grappled: HELD,
  bite: GORE,
  finish: tracks({ ear: [0, 8, 14, 4, 0, 0, 6] }),
};

export const RHINO: Rig = {
  species: "Rhinoceros",
  family: "heavy",
  palette: {
    base: "#8A7F72", shade: "#5A5147", light: "#B4A998", far: "#5C534A", farShade: "#3F3832",
    accent: "#C9B58E", accentDark: "#7A6448", cream: "#F4EAD0", ink: "#17130F", mouth: "#5A1E1E", eye: "#FFD24A",
  },
  joints: [
    { id: "body", parent: null, pivot: [104, 72] },
    { id: "neck", parent: "body", pivot: [152, 88] },
    { id: "head", parent: "neck", pivot: [172, 66] },
    { id: "jaw", parent: "head", pivot: [192, 98] },
    { id: "ear", parent: "head", pivot: [170, 50] },
    { id: "tail1", parent: "body", pivot: [28, 56] },
    { id: "tail2", parent: "tail1", pivot: [14, 78] },
    { id: "nf1", parent: "body", pivot: [150 + BACK, 78] },
    { id: "nf2", parent: "nf1", pivot: [152 + BACK, 106] },
    { id: "nh1", parent: "body", pivot: [56, 74] },
    { id: "nh2", parent: "nh1", pivot: [58, 104] },
    { id: "ff1", parent: "body", pivot: [150 + BACK + FAR_FORE, 76] },
    { id: "ff2", parent: "ff1", pivot: [152 + BACK + FAR_FORE, 104] },
    { id: "fh1", parent: "body", pivot: [56 + FAR_HIND, 72] },
    { id: "fh2", parent: "fh1", pivot: [58 + FAR_HIND, 102] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, FAR_FORE, -2) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, FAR_FORE, -2) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThigh, FAR_HIND, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindLower, FAR_HIND, -2) },

    { joint: "tail1", layer: "back", shapes: [poly("base", "30,52 32,62 20,82 12,76")] },
    { joint: "tail2", layer: "back", shapes: [
      poly("shade", "13,76 21,80 17,98 11,96"),
      poly("ink", "10,94 19,96 22,108 16,104 13,112 10,104 5,108"),
    ] },

    { joint: "body", layer: "main", shapes: [
      // A barrel with a hump over the shoulders, and the hide in plates: one fold over the shoulder, one over the hip.
      poly("base", "20,62 36,46 62,42 94,46 116,38 136,20 158,26 174,50 176,86 160,104 128,108 96,107 62,110 36,102 20,84"),
      facet("light", "40,48 62,44 94,48 116,40 134,24 128,44 96,54 62,52 44,60"),
      facet("shade", "130,24 142,22 152,32 152,60 150,96 144,100 140,64 134,40"),
      facet("shade", "56,46 66,48 68,70 66,104 58,106 58,70"),
      facet("shade", "36,96 62,102 96,100 128,102 160,92 164,94 160,104 128,108 96,107 62,110 36,102"),
      facet("accentDark", "136,36 140,36 146,60 144,94 140,94 142,60"),
      facet("accentDark", "60,52 63,52 65,72 63,100 60,100 61,72"),
    ] },

    { joint: "neck", layer: "main", shapes: [
      poly("base", "130,26 164,32 188,66 184,100 152,102 134,74"),
      facet("shade", "168,40 188,66 184,100 174,100 178,66"),
      facet("accentDark", "150,44 154,44 164,78 160,80"),
    ] },

    { joint: "jaw", layer: "main", shapes: [edged("shade", "190,96 224,98 228,101 212,102 194,100", { detail: false })] },

    { joint: "head", layer: "main", shapes: [
      // The long, low head, with a squared lip.
      edged("base", "156,50 176,40 196,46 216,64 234,84 240,94 234,100 206,100 184,94 164,86 154,68", { detail: false }),
      facet("light", "178,44 196,48 214,64 198,62 182,54"),
      facet("shade", "166,86 184,94 206,98 206,94 184,88"),
      facet("shade", "216,88 238,92 238,96 232,99 212,97"),
      facet("ink", "202,94 228,95 228,97 202,96"),
      facet("ink", "230,90 234,90 234,95 230,95"),
      facet("ink", "184,66 198,68 197,76 185,74", { eyes: "open" }),
      facet("eye", "187,68 196,70 195,75 188,73", { eyes: "open" }),
      facet("ink", "191,70 194,70 194,74 191,73", { eyes: "open" }),
      facet("ink", "186,64 190,64 198,78 194,78", { eyes: "dazed" }),
      facet("ink", "196,64 200,66 190,78 186,76", { eyes: "dazed" }),
      // Two horns on the nose, one behind the other: the front one the weapon, a curved spike that rises from the top of the nose and points
      // up and forward, with the squared lip clear below it; the second a short one just behind it, between the eyes.
      edged("cream", "196,54 202,44 211,35 216,46 217,60 212,66 202,64", { detail: false, limb: "horn" }),
      facet("accent", "202,52 208,42 211,50 208,60"),
      edged("cream", "208,62 224,56 244,46 264,38 260,52 252,68 240,82 232,88 218,74", { detail: false, limb: "horn" }),
      facet("accent", "222,62 244,52 260,42 256,56 246,70 236,78 228,72"),
      facet("accentDark", "254,48 264,40 260,54 252,72 248,68"),
    ] },

    { joint: "ear", layer: "main", shapes: [
      edged("base", "160,52 164,32 176,30 180,40 178,54", { detail: false }),
      facet("accentDark", "166,48 168,36 174,36 174,48"),
    ] },

    { joint: "nh1", layer: "main", shapes: hindThigh },
    { joint: "nh2", layer: "main", shapes: hindLower },
    { joint: "nf1", layer: "main", shapes: foreUpper },
    { joint: "nf2", layer: "main", shapes: foreLower },
  ],
  limp: [
    { joint: "neck", bend: -1 },
    { joint: "head", bend: -1 },
    { joint: "jaw", bend: -1 },
    { joint: "tail1", bend: 1 },
    { joint: "tail2", bend: 1 },
  ],
  signature: SIGNATURE,
  chains: {
    muzzle: { joints: ["neck"], bend: 1 },
  },
  anchors: {
    horn: { joint: "head", at: [262, 40] },
    // The front of the squared lip: what it shoves with in a clinch, low enough to reach what lies on the ground.
    muzzle: { joint: "head", at: [238, 92] },
    face: { joint: "head", at: [232, 96] },
    head: { joint: "head", at: [198, 62] },
    neck: { joint: "neck", at: [160, 62] },
    shoulder: { joint: "body", at: [108, 48] },
    flank: { joint: "body", at: [90, 70] },
    back: { joint: "body", at: [80, 34] },
    leg: { joint: "nf2", at: [160 + BACK, 110] },
    swim: { joint: "body", at: [104, 66] },
    mark_shoulder: { joint: "body", at: [138, 56] },
    mark_flank: { joint: "body", at: [100, 52] },
    mark_haunch: { joint: "body", at: [58, 60] },
    mark_chest: { joint: "body", at: [144, 84] },
    mark_belly: { joint: "body", at: [96, 90] },
    mark_thigh: { joint: "nh1", at: [54, 86] },
  },
  contacts: {
    charge: { strike: ["horn"], limb: ["horn"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
    bite: { strike: ["horn"], limb: ["horn"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
    grapple: { strike: ["muzzle"], limb: ["horn", "head", "neck"], onto: ["face", "neck", "head", "shoulder", "back", "leg"], aim: { neck: 1 } },
    finish: { strike: ["horn"], limb: ["horn"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
  },
  regions: {
    face: ["head", "jaw"], horn: ["horn"], head: ["head", "ear"], neck: ["neck", "ear"], shoulder: ["body", "nf1", "ff1"],
    back: ["body"], flank: ["body"], leg: ["nf1", "nf2", "ff1", "ff2"],
  },
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "lowhead",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_thigh"] },
  feet: {
    front: [{ joint: "nf2", at: [152 + BACK, 136] }, { joint: "ff2", at: [152 + BACK + FAR_FORE, 134] }],
    hind: [{ joint: "nh2", at: [56, 136] }, { joint: "fh2", at: [58 + FAR_HIND, 134] }],
  },
  float: { draft: 6, swimmer: false },
};
