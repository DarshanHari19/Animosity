import { edged, facet, farCopy, poly } from "../shapes";
import { tracks } from "../clip-tools";
import type { Override, Rig } from "../types";

// A great white is the orca's build (a swimmer, no legs, the fins stand in for feet) drawn as a shark: a long
// pointed snout over a low jaw of triangular teeth, five gill slits, a tall dorsal, long swept pectorals and
// a crescent tail whose upper lobe is the longer, countershaded from slate to white along a hard line.
const pectoral = [
  poly("base", "146,108 176,114 150,138 138,134 142,120"),
  facet("light", "150,111 168,114 152,128 144,126"),
  facet("shade", "142,120 150,124 148,136 138,134"),
];

/** Its tail is long: closing in, it beats it at 65% of the family's swing, so that it doesn't sweep back through the wall behind it. */
const STEADY: Override = (base) => ({
  ...base,
  keys: base.keys.map((key) => (key.j ? { ...key, j: Object.fromEntries(Object.entries(key.j).map(([id, a]) => [id, id.startsWith("tail") ? a * 0.65 : a])) } : key)),
});

/** A jaw-thrust bite: it drops the lower jaw, throws the snout up, and drives forward and shut. */
const THROW = tracks({ head: [0, -22, -8, 6, 4, -4, 0, 0], jaw: [0, 64, 58, 2, 2, 2, 2, 0], neck: [0, -8, -4, 4, 0, 0, 0, 0] });
/**
 * It starts from further off than an orca does, so the last of its lunge is spread over the whole run in, evenly,
 * and not snapped into the contact: the same lunge, slower where it can be, so no exemption is needed.
 */
const THRUST: Override = (base) => THROW({
  ...base,
  keys: base.keys.map((k) => {
    const eased = k.ease === "snap" ? { ...k, ease: "linear" as const } : k;
    // It lets go of what it bit as it shakes its head, backing off to clear the hold zone before the beat's recoil.
    const back = RELEASE[k.t];
    return back === undefined || !eased.root ? eased : { ...eased, root: { ...eased.root, advance: back } };
  }),
});
/** It shakes what it holds: the head whips side to side and the whole body rolls with it. */
const SHAKE = tracks({ head: [0, -8, 4, -28, 26, 0], neck: [0, 0, 0, -12, 12, 0] });
/** Where a root key of a clip is changed outright. */
const rooted = (at: Record<number, Record<string, number>>): Override => (base) => ({
  ...base,
  keys: base.keys.map((k) => (at[k.t] && k.root ? { ...k, root: { ...k.root, ...at[k.t] } } : k)),
});
const THRASH: Override = (base) => rooted({ 760: { rot: -16 }, 1040: { rot: 13 } })(SHAKE(base));
/** It banks out of the way: the whole body leans into the turn and comes back level, as steeply as the other swimmers do (the orca's is 24 and 14) and no more: at 38 it left the water nose-up. */
const BANK = rooted({ 420: { rot: -26 }, 700: { rot: 16 } });
const RELEASE: Record<number, number> = { 760: 0.85, 890: 0.6, 1010: 0.35 };

export const SHARK: Rig = {
  species: "Great white shark",
  family: "swimmer",
  palette: {
    base: "#6F8DA3", shade: "#4A6579", light: "#A3BFD0", far: "#46606F", farShade: "#2E4150",
    accent: "#CCDAE4", accentDark: "#90A8B8", cream: "#F6F9FB", ink: "#0B141C", mouth: "#8E2330", eye: "#E8F1F6",
  },
  joints: [
    { id: "body", parent: null, pivot: [128, 96] },
    { id: "neck", parent: "body", pivot: [158, 94] },
    { id: "head", parent: "neck", pivot: [176, 92] },
    { id: "jaw", parent: "head", pivot: [186, 104] },
    { id: "dorsal", parent: "body", pivot: [126, 72] },
    { id: "fin", parent: "body", pivot: [150, 112] },
    { id: "farfin", parent: "body", pivot: [136, 110] },
    { id: "tail1", parent: "body", pivot: [94, 94] },
    { id: "tail2", parent: "tail1", pivot: [68, 94] },
    { id: "tail3", parent: "tail2", pivot: [44, 95] },
  ],
  parts: [
    { joint: "farfin", layer: "far", shapes: farCopy(pectoral, -24, -4) },

    // The crescent: the upper lobe runs long, the lower short.
    { joint: "tail3", layer: "back", shapes: [
      poly("base", "52,86 34,80 20,54 14,28 32,42 46,62 60,84"),
      poly("base", "52,104 38,108 28,124 20,130 32,110 46,102"),
      facet("shade", "34,84 24,64 16,38 28,50 40,70"),
    ] },
    { joint: "tail2", layer: "back", shapes: [
      poly("base", "78,80 44,84 44,106 76,112"),
      facet("cream", "46,100 76,104 76,112 46,106"),
    ] },
    { joint: "tail1", layer: "back", shapes: [
      poly("base", "102,70 66,80 64,110 102,118"),
      facet("cream", "68,102 102,106 102,118 66,110"),
      facet("light", "72,85 100,75 98,81 74,89"),
    ] },

    { joint: "dorsal", layer: "back", shapes: [
      poly("base", "108,74 120,40 130,22 136,30 138,50 146,74"),
      facet("light", "118,42 129,26 130,46 122,70"),
      facet("shade", "134,36 138,50 146,74 138,74 134,52"),
    ] },

    { joint: "body", layer: "main", shapes: [
      poly("base", "88,78 114,70 148,69 168,78 172,108 150,120 120,123 88,112"),
      facet("light", "90,80 116,72 148,71 162,77 138,78 110,80"),
      facet("accent", "96,82 116,76 110,86 94,90"),
      // The line between slate and white: hard, with one step in it.
      facet("cream", "88,100 112,98 126,104 150,100 172,100 172,108 150,120 120,123 88,112"),
      facet("shade", "88,96 112,94 126,100 150,96 172,96 172,100 150,100 126,104 112,98 88,100"),
    ] },

    { joint: "neck", layer: "main", shapes: [
      poly("base", "150,70 178,76 190,84 190,108 170,119 150,120"),
      facet("cream", "150,110 170,108 190,100 190,108 170,119 150,120"),
      // Five gill slits.
      facet("ink", "158,82 162,82 164,100 160,100"),
      facet("ink", "165,83 169,84 170,100 166,100"),
      facet("ink", "172,85 176,87 176,101 172,101"),
      facet("ink", "179,88 182,90 182,102 178,102"),
      facet("ink", "185,92 188,94 187,104 184,104"),
    ] },

    { joint: "head", layer: "main", shapes: [
      poly("mouth", "186,101 230,101 224,108 188,110", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [
      edged("cream", "184,103 222,103 214,114 198,120 182,116", { detail: false }),
      facet("accent", "186,112 212,111 198,120 184,116"),
      // Lower teeth, pointing up.
      facet("cream", "192,104 196,95 200,104"),
      facet("cream", "201,104 205,94 209,104"),
      facet("cream", "210,104 214,95 218,104"),
      facet("cream", "186,104 189,98 192,104"),
    ] },
    { joint: "head", layer: "main", shapes: [
      // Upper teeth, pointing down, over the lip.
      facet("cream", "190,102 194,112 198,102"),
      facet("cream", "199,102 203,113 207,102"),
      facet("cream", "208,102 212,112 216,102"),
      facet("cream", "217,101 220,109 223,101"),
      // A long pointed snout, the tip well past the lower jaw.
      edged("base", "168,76 190,76 212,84 232,94 244,101 226,104 196,104 184,108 170,104", { detail: false }),
      facet("light", "174,78 190,78 210,85 230,95 206,90 188,84"),
      facet("cream", "184,92 204,94 232,101 244,101 226,104 196,104 184,108 170,104 172,98"),
      facet("shade", "168,98 190,100 184,108 170,104"),
      // A black eye, round and flat, with no white to it.
      facet("ink", "190,86 200,87 201,94 192,95", { eyes: "open" }),
      facet("eye", "194,88 197,88 197,91 194,91", { eyes: "open" }),
      facet("ink", "189,84 192,83 202,94 199,96", { eyes: "dazed" }),
      facet("ink", "199,83 203,85 192,96 189,94", { eyes: "dazed" }),
      // Nostril.
      facet("ink", "226,95 229,95 229,97 226,97"),
    ] },

    { joint: "fin", layer: "near", shapes: pectoral },
  ],
  limp: [
    { joint: "neck", bend: -1 },
    { joint: "head", bend: -1 },
    { joint: "jaw", bend: -1 },
    { joint: "tail1", bend: 1 },
    { joint: "tail2", bend: 1 },
    { joint: "tail3", bend: 1 },
  ],
  signature: { approach: STEADY, bite: THRUST, grapple: THRASH, dodge: BANK },
  chains: {
    jaw: { joints: ["neck"], bend: 1 },
  },
  anchors: {
    jaw: { joint: "head", at: [238, 101] },
    face: { joint: "head", at: [232, 98] },
    head: { joint: "head", at: [198, 84] },
    neck: { joint: "neck", at: [174, 82] },
    shoulder: { joint: "body", at: [160, 82] },
    flank: { joint: "body", at: [120, 98] },
    back: { joint: "body", at: [118, 74] },
    leg: { joint: "body", at: [152, 114] },
    swim: { joint: "body", at: [128, 96] },
    mark_shoulder: { joint: "body", at: [152, 88] },
    mark_flank: { joint: "body", at: [128, 84] },
    mark_haunch: { joint: "body", at: [104, 88] },
    mark_chest: { joint: "body", at: [154, 104] },
    mark_belly: { joint: "body", at: [128, 104] },
    mark_tail: { joint: "tail1", at: [80, 96] },
  },
  contacts: {
    charge: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "flank", "leg"], aim: { neck: 1 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "flank", "leg"], aim: { neck: 1 } },
    grapple: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["neck", "shoulder", "flank", "leg"], aim: { neck: 1 } },
    finish: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "flank", "leg"], aim: { neck: 1 } },
  },
  regions: {
    face: ["head", "jaw"], head: ["head", "jaw"], neck: ["neck"], shoulder: ["body", "fin", "farfin"],
    back: ["body", "dorsal"], flank: ["body"], leg: ["body", "fin", "farfin"],
  },
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "swimmer",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_tail"] },
  feet: { front: [{ joint: "fin", at: [150, 136] }], hind: [{ joint: "tail3", at: [18, 100] }] },
  float: { draft: 14, swimmer: true },
};
