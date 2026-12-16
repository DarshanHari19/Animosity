import { edged, facet, farCopy, poly } from "../shapes";
import { tracks } from "../clip-tools";
import type { ActionName, Override, Rig, Shape } from "../types";

/** Art moved along the body, keeping its colours. */
const moved = (shapes: Shape[], dx: number): Shape[] => shapes.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => [x + dx, y] as [number, number]) }));
/** How far back under the shoulder the forelegs stand: well behind the head, so what grips a leg is not under the jaws. */
const BACK = -24;

// Short fat pillars under a barrel, four blunt toes: the legs hold the belly a hand's breadth off the sand.
const foreUpperArt = [
  poly("base", "130,92 166,90 174,104 170,118 134,120"),
  facet("light", "138,94 160,92 166,104 152,108"),
  facet("shade", "130,92 138,96 140,120 134,120"),
  facet("shade", "166,100 174,104 170,118 160,118 164,108"),
];
const foreLowerArt = [
  poly("base", "134,110 168,110 172,126 176,136 130,136 136,124"),
  facet("shade", "134,110 142,111 140,136 130,136 136,124"),
  facet("accent", "132,136 133,130 138,130 139,136"),
  facet("accent", "141,136 142,130 148,130 149,136"),
  facet("accent", "152,136 153,130 159,130 160,136"),
  facet("accent", "163,136 164,130 170,130 173,136"),
];
const hindThighArt = [
  poly("base", "28,70 60,62 80,84 76,114 40,116 30,96"),
  facet("light", "36,72 58,66 72,84 56,90"),
  facet("shade", "28,70 38,82 44,116 40,116 30,96"),
  facet("shade", "72,80 80,84 76,114 66,115 70,98"),
];
const hindLowerArt = [
  poly("base", "40,108 76,108 74,126 80,136 34,136 40,124"),
  facet("shade", "40,108 48,109 46,136 34,136 40,124"),
  facet("accent", "36,136 37,130 42,130 43,136"),
  facet("accent", "46,136 47,130 52,130 53,136"),
  facet("accent", "58,136 59,130 64,130 65,136"),
  facet("accent", "68,136 69,130 74,130 77,136"),
];

const foreUpper = moved(foreUpperArt, BACK), foreLower = moved(foreLowerArt, BACK);

/**
 * The jaws lead every move: they open wide on the wind-up and are still open at the contact, the tusks showing,
 * and shut on what they have. One angle per key of the family clip.
 */
const BITE: Override = tracks({ jaw: [0, 48, 20, 8, 0], neck: [0, -14, -6, -6, 0], head: [0, -12, -6, -8, 0] });
const GRAPPLE: Override = tracks({ jaw: [0, 20, 34, 36, 28, 0] });
const CHARGE: Override = tracks({ jaw: [0, 18, 38, 20, 16, 6, 0] });
const FINISH: Override = tracks({ jaw: [0, 36, 46, 20, 10, 6, 0], ear: [0, 8, 14, 4, 0, 0, 6], neck: [0, -14, -16, -6, 4, 0, -14], head: [0, -12, -14, -6, 2, 0, -16] });

/** Held, it throws its head up and back, so the holder's body is not painted over its face. */
const HELD: Override = tracks({ neck: [0, -10, -26, -18, -26, 0], head: [0, -6, -18, -12, -18, 0], jaw: [0, 0, 0, 0, 0, 0] });

const SIGNATURE: Partial<Record<ActionName, Override>> = { charge: CHARGE, bite: BITE, grapple: GRAPPLE, finish: FINISH, grappled: HELD };

export const HIPPO: Rig = {
  species: "Hippopotamus",
  family: "heavy",
  palette: {
    base: "#8F6C84", shade: "#5E4358", light: "#B793AE", far: "#5E4659", farShade: "#412F3E",
    accent: "#E5A9A6", accentDark: "#9C5A66", cream: "#F4E9D2", ink: "#1B1019", mouth: "#8F2B3C", eye: "#FFD24A",
  },
  joints: [
    { id: "body", parent: null, pivot: [104, 72] },
    { id: "neck", parent: "body", pivot: [160, 84] },
    { id: "head", parent: "neck", pivot: [184, 76] },
    { id: "jaw", parent: "head", pivot: [200, 96] },
    { id: "ear", parent: "head", pivot: [182, 54] },
    { id: "tail1", parent: "body", pivot: [20, 68] },
    { id: "tail2", parent: "tail1", pivot: [10, 80] },
    { id: "nf1", parent: "body", pivot: [150 + BACK, 92] },
    { id: "nf2", parent: "nf1", pivot: [152 + BACK, 114] },
    { id: "nh1", parent: "body", pivot: [56, 92] },
    { id: "nh2", parent: "nh1", pivot: [58, 114] },
    { id: "ff1", parent: "body", pivot: [126 + BACK, 92] },
    { id: "ff2", parent: "ff1", pivot: [128 + BACK, 112] },
    { id: "fh1", parent: "body", pivot: [84, 92] },
    { id: "fh2", parent: "fh1", pivot: [86, 112] },
  ],
  parts: [
    { joint: "ff1", layer: "far", shapes: farCopy(foreUpper, -26, -2) },
    { joint: "ff2", layer: "far", shapes: farCopy(foreLower, -26, -2) },
    { joint: "fh1", layer: "far", shapes: farCopy(hindThighArt, 28, -2) },
    { joint: "fh2", layer: "far", shapes: farCopy(hindLowerArt, 28, -2) },

    { joint: "tail1", layer: "back", shapes: [poly("base", "20,66 24,76 14,86 8,80")] },
    { joint: "tail2", layer: "back", shapes: [poly("shade", "10,80 16,84 12,96 6,92"), poly("ink", "5,90 12,94 14,102 8,100 5,106 3,98")] },

    { joint: "body", layer: "main", shapes: [
      // A barrel, wider than it is tall, its hide in rolls, and the underside pink.
      poly("base", "18,70 32,48 64,40 104,36 140,40 168,54 180,76 178,100 160,114 124,118 76,118 40,112 22,94"),
      facet("light", "36,52 64,44 104,40 138,44 120,56 80,58 50,62"),
      facet("accent", "34,104 76,110 124,110 160,104 160,114 124,118 76,118 40,112"),
      facet("shade", "60,48 68,50 70,76 68,108 60,108 62,76"),
      facet("shade", "128,46 138,46 144,70 142,104 134,104 136,70"),
      facet("accentDark", "92,112 96,112 98,118 94,118"),
    ] },

    { joint: "neck", layer: "main", shapes: [
      poly("base", "136,54 170,52 190,80 186,110 150,114 134,88"),
      facet("shade", "172,60 190,80 186,110 176,110 180,82"),
      facet("accent", "150,100 184,106 186,110 150,114"),
    ] },

    // The inside of the mouth shows in the gap when the jaw is open; shut, the jaw covers it.
    { joint: "head", layer: "main", shapes: [facet("mouth", "200,96 258,96 258,108 204,108", { detail: false })] },

    { joint: "jaw", layer: "main", shapes: [
      edged("base", "200,96 252,96 262,100 264,106 254,110 212,108 194,102", { detail: false }),
      facet("accent", "198,104 254,110 212,108 194,102"),
      facet("shade", "204,98 250,98 252,102 206,102"),
      // The lower tusks stand up from the chin.
      edged("cream", "238,98 243,74 250,98", { detail: false }),
      edged("cream", "252,98 257,78 262,100", { detail: false }),
    ] },

    { joint: "head", layer: "main", shapes: [
      // The huge square muzzle, with the eyes and the nostrils on top of it.
      edged("base", "172,56 188,48 214,46 242,50 260,58 266,78 262,98 248,102 214,102 190,100 174,86", { detail: false }),
      facet("light", "196,50 240,52 256,60 226,64 200,60"),
      facet("accent", "236,90 262,90 262,98 248,102 238,102"),
      facet("shade", "176,80 194,92 214,98 196,90"),
      edged("base", "188,58 192,38 210,38 214,58", { detail: false }),
      facet("ink", "193,41 209,41 209,54 193,54", { eyes: "open" }),
      facet("eye", "195,42 207,42 207,53 195,53", { eyes: "open" }),
      facet("ink", "199,44 204,44 204,52 199,52", { eyes: "open" }),
      facet("ink", "193,41 198,41 209,54 204,54", { eyes: "dazed" }),
      facet("ink", "204,41 209,41 198,54 193,54", { eyes: "dazed" }),
      edged("base", "238,54 242,42 256,42 260,56", { detail: false }),
      facet("ink", "244,46 252,46 252,50 244,50"),
      // The upper tusks hang down over the lip.
      edged("cream", "228,100 231,110 236,100", { detail: false }),
      edged("cream", "246,100 249,110 254,100", { detail: false }),
    ] },

    { joint: "ear", layer: "main", shapes: [
      edged("base", "172,52 176,38 188,38 186,54", { detail: false }),
      facet("accent", "177,48 179,41 184,41 183,48"),
    ] },

    { joint: "nh1", layer: "main", shapes: hindThighArt },
    { joint: "nh2", layer: "main", shapes: hindLowerArt },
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
    jaw: { joints: ["neck"], bend: 1 },
  },
  anchors: {
    // The front of the upper lip, between the tusks: what the other animal is taken between, however wide the jaws are open.
    jaw: { joint: "head", at: [256, 104] },
    face: { joint: "head", at: [238, 92] },
    head: { joint: "head", at: [204, 70] },
    neck: { joint: "neck", at: [162, 70] },
    // What a much smaller holder takes hold of (holds.ts): the front of the lower foreleg.
    grasp: { joint: "nf2", at: [170 + BACK, 126] },
    shoulder: { joint: "body", at: [110, 52] },
    flank: { joint: "body", at: [90, 76] },
    back: { joint: "body", at: [80, 40] },
    leg: { joint: "nf2", at: [160 + BACK, 118] },
    swim: { joint: "body", at: [104, 66] },
    mark_shoulder: { joint: "body", at: [138, 60] },
    mark_flank: { joint: "body", at: [100, 56] },
    mark_haunch: { joint: "body", at: [58, 66] },
    mark_chest: { joint: "body", at: [144, 94] },
    mark_belly: { joint: "body", at: [96, 100] },
    mark_thigh: { joint: "nh1", at: [54, 98] },
  },
  contacts: {
    charge: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
    grapple: { strike: ["jaw"], limb: ["head", "jaw", "neck"], onto: ["face", "neck", "head", "shoulder", "back", "leg"], aim: { neck: 1 } },
    finish: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "shoulder", "neck", "head", "flank", "leg"], aim: { neck: 1, head: 0.5 } },
  },
  regions: {
    face: ["head", "jaw"], head: ["head", "ear"], neck: ["neck", "ear"], shoulder: ["body", "nf1", "ff1"],
    back: ["body"], flank: ["body"], leg: ["nf1", "nf2", "ff1", "ff2"],
  },
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "heavy",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_thigh"] },
  feet: {
    front: [{ joint: "nf2", at: [152 + BACK, 136] }, { joint: "ff2", at: [128 + BACK, 134] }],
    hind: [{ joint: "nh2", at: [56, 136] }, { joint: "fh2", at: [86, 134] }],
  },
  float: { draft: 6, swimmer: false },
};
