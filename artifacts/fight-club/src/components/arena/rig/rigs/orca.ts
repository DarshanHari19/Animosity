import { edged, facet, farCopy, poly } from "../shapes";
import type { Rig } from "../types";

const pectoral = [
  poly("base", "146,108 168,108 166,124 154,135 142,136 142,128"),
  facet("light", "150,110 162,110 156,122 148,128"),
];

export const ORCA: Rig = {
  species: "Orca",
  family: "swimmer",
  palette: {
    base: "#3A4775", shade: "#252E52", light: "#647AB5", far: "#242C4C", farShade: "#181E36",
    accent: "#B9C9EC", accentDark: "#7F93C4", cream: "#F4F7FF", ink: "#0A0E1C", mouth: "#7A1F26", eye: "#FFE27A",
  },
  joints: [
    { id: "body", parent: null, pivot: [128, 96] },
    { id: "neck", parent: "body", pivot: [160, 94] },
    { id: "head", parent: "neck", pivot: [178, 92] },
    { id: "jaw", parent: "head", pivot: [184, 103] },
    { id: "dorsal", parent: "body", pivot: [126, 70] },
    { id: "fin", parent: "body", pivot: [156, 110] },
    { id: "farfin", parent: "body", pivot: [138, 108] },
    { id: "tail1", parent: "body", pivot: [94, 94] },
    { id: "tail2", parent: "tail1", pivot: [68, 94] },
    { id: "tail3", parent: "tail2", pivot: [42, 95] },
  ],
  parts: [
    { joint: "farfin", layer: "far", shapes: farCopy(pectoral, -24, -4) },

    { joint: "tail3", layer: "back", shapes: [
      poly("base", "48,90 32,86 8,68 14,90 24,96 14,102 8,124 32,106 48,102"),
      facet("shade", "24,96 14,102 8,124 32,106 44,98"),
    ] },
    { joint: "tail2", layer: "back", shapes: [
      poly("base", "74,82 40,89 40,103 72,109"),
      facet("cream", "42,101 72,103 72,109 42,103"),
    ] },
    { joint: "tail1", layer: "back", shapes: [
      poly("base", "100,71 66,83 64,108 100,117"),
      facet("cream", "68,103 100,106 100,117 66,108"),
      facet("light", "70,84 98,74 96,80 72,88"),
    ] },

    { joint: "dorsal", layer: "back", shapes: [
      poly("base", "110,72 118,42 128,24 134,26 133,48 142,72"),
      facet("light", "118,44 127,28 128,46 122,68"),
    ] },

    { joint: "body", layer: "main", shapes: [
      poly("base", "90,73 116,67 148,68 168,76 172,110 154,121 120,125 90,115"),
      facet("light", "92,75 118,69 148,70 162,76 140,76 112,77"),
      facet("accent", "96,79 116,74 110,84 94,88"),
      facet("cream", "92,108 118,104 140,112 172,104 170,110 154,121 120,125 90,115"),
      facet("shade", "92,108 118,104 140,112 172,104 172,100 140,106 118,98 92,102"),
    ] },

    { joint: "neck", layer: "main", shapes: [
      poly("base", "150,69 178,74 190,82 192,108 170,119 150,120"),
      facet("cream", "150,112 170,110 192,102 192,108 170,119 150,120"),
    ] },

    { joint: "head", layer: "main", shapes: [
      poly("mouth", "184,101 228,99 224,106 186,109", { bind: ["head", "head", "jaw", "jaw"], detail: true }),
    ] },
    { joint: "jaw", layer: "main", shapes: [
      edged("cream", "182,103 226,102 218,112 200,118 180,114", { detail: false }),
      facet("accent", "184,110 214,109 200,118 182,114"),
      facet("cream", "200,104 203,98 206,104"),
      facet("cream", "212,103 215,97 218,103"),
    ] },
    { joint: "head", layer: "main", shapes: [
      facet("cream", "194,101 197,109 200,101"),
      facet("cream", "206,101 209,108 212,101"),
      facet("cream", "217,100 220,107 223,100"),
      edged("base", "170,75 190,74 210,81 228,93 232,99 228,102 196,104 184,108 170,104", { detail: false }),
      facet("light", "174,77 190,76 208,83 222,92 204,86 188,81"),
      facet("cream", "190,84 206,86 212,92 196,94 188,90"),
      facet("cream", "172,101 196,102 184,108 170,104"),
      facet("ink", "186,89 196,92 195,96 187,94", { eyes: "open" }),
      facet("eye", "189,91 193,92 192,94 189,93", { eyes: "open" }),
      facet("ink", "185,87 188,86 197,96 194,97", { eyes: "dazed" }),
      facet("ink", "194,86 197,88 188,97 185,95", { eyes: "dazed" }),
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
  chains: {
    jaw: { joints: ["neck"], bend: 1 },
  },
  anchors: {
    jaw: { joint: "head", at: [229, 99] },
    face: { joint: "head", at: [222, 94] },
    head: { joint: "head", at: [196, 82] },
    neck: { joint: "neck", at: [174, 82] },
    shoulder: { joint: "body", at: [160, 80] },
    flank: { joint: "body", at: [120, 98] },
    back: { joint: "body", at: [118, 72] },
    leg: { joint: "body", at: [152, 114] },
    swim: { joint: "body", at: [128, 96] },
    mark_shoulder: { joint: "body", at: [152, 88] },
    mark_flank: { joint: "body", at: [128, 82] },
    mark_haunch: { joint: "body", at: [104, 86] },
    mark_chest: { joint: "body", at: [154, 100] },
    mark_belly: { joint: "body", at: [128, 98] },
    mark_tail: { joint: "tail1", at: [80, 96] },
  },
  contacts: {
    charge: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "flank", "leg"], aim: { neck: 1 } },
    bite: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "flank", "leg"], aim: { neck: 1 } },
    grapple: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "leg", "head", "flank"], aim: { neck: 1 } },
    finish: { strike: ["jaw"], limb: ["head", "jaw"], onto: ["face", "neck", "shoulder", "head", "flank", "leg"], aim: { neck: 1 } },
  },
  regions: {
    face: ["head", "jaw"], head: ["head", "jaw"], neck: ["neck"], shoulder: ["body", "fin", "farfin"],
    back: ["body", "dorsal"], flank: ["body"], leg: ["body", "fin", "farfin"],
  },
  guards: [{ j: { head: 30 } }],
  /** How it holds and is held: one authored hold per pair of body types (holds.ts). */
  body: "swimmer",
  marks: { scratch: ["mark_shoulder", "mark_flank", "mark_haunch"], scuff: ["mark_chest", "mark_belly", "mark_tail"] },
  // Fins stand in for feet: they are what breaks the surface.
  feet: { front: [{ joint: "fin", at: [150, 134] }], hind: [{ joint: "tail3", at: [16, 96] }] },
  float: { draft: 14, swimmer: true },
};
