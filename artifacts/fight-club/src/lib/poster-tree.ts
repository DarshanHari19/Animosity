import { FIGURE_REFERENCE, figureSize } from "@/components/arena/animal-figure";
import { cubeRootScale, fitFigureScales, type Env } from "@/lib/arena";
import type { PosterAnimal, PosterCopy } from "@/lib/poster-copy";

/**
 * The poster layout as plain data in the shape satori reads (no JSX, no React), so tests can read
 * every string on a poster. Palette and fonts follow the app (index.css): warm dark ground,
 * Cinzel for display type, Inter for the sentence, red and blue corners.
 */
export type PosterNode = {
  type: string;
  props: { style?: Record<string, string | number>; children?: PosterNode | string | (PosterNode | string)[]; src?: string; width?: number; height?: number };
};

export const POSTER_WIDTH = 1200;
export const POSTER_HEIGHT = 630;
export const WORDMARK = "ANIMOSITY";

const C = { bg: "#16110D", text: "#F1E6D3", text2: "#E6D8C2", muted: "#B9A88F", bronze: "#C99A4E", red: "#D06A3E", blue: "#6FA3C4" };
const DISPLAY = "Cinzel", BODY = "Inter";

/** Floor stripe colours from the arena stage (index.css: floor-sand, floor-shallows-water, floor-ocean). */
const FLOOR: Record<Env, { fill: string; edge: string }> = {
  land: { fill: "#C9A877", edge: "#A88A5C" },
  shallow_water: { fill: "#2E6274", edge: "#AAD4DE" },
  deep_water: { fill: "#1F4F5E", edge: "#6FA3B4" },
};
const FLOOR_Y = 352, FLOOR_H = 16;
const FIG_BOX = 420, FIG_RATIO = 140 / 240;
const HALF = 520, GAP = POSTER_WIDTH - 2 * HALF;

const el = (type: string, style: Record<string, string | number>, children?: PosterNode["props"]["children"]): PosterNode =>
  ({ type, props: { style: { display: "flex", ...style }, ...(children === undefined ? {} : { children }) } });

/** Long names step down so they stay inside their half. */
const nameSize = (name: string) => (name.length <= 12 ? 48 : name.length <= 18 ? 40 : 32);
const headlineSize = (text: string) => (text.length <= 24 ? 56 : text.length <= 30 ? 46 : 40);

function figure(src: string, fit: number): PosterNode {
  const width = Math.round(FIG_BOX * fit);
  return { type: "img", props: { src, width, height: Math.round(width * FIG_RATIO), style: { display: "flex" } } };
}

const row = (top: number, height: number, left: PosterNode, middle: PosterNode | null, right: PosterNode, align: string): PosterNode =>
  el("div", { position: "absolute", left: 0, top, width: POSTER_WIDTH, height, alignItems: align }, [
    el("div", { width: HALF, justifyContent: "center", alignItems: align }, [left]),
    el("div", { width: GAP, justifyContent: "center", alignItems: "center" }, middle ? [middle] : []),
    el("div", { width: HALF, justifyContent: "center", alignItems: align }, [right]),
  ]);

export function posterTree(
  copy: PosterCopy,
  { red, blue, figures, environment }: {
    red: PosterAnimal; blue: PosterAnimal; figures: { red: string; blue: string }; environment: Env;
  },
): PosterNode {
  const [rs, bs] = cubeRootScale(red.mass_kg, blue.mass_kg);
  const [rf, bf] = fitFigureScales([rs, bs], [figureSize(red), figureSize(blue)], FIGURE_REFERENCE);
  const floor = FLOOR[environment];
  const name = (animal: PosterAnimal, color: string) =>
    el("div", { fontFamily: DISPLAY, fontWeight: 700, fontSize: nameSize(animal.name), color, letterSpacing: 1.5 }, animal.name);
  return el("div", {
    position: "relative", width: POSTER_WIDTH, height: POSTER_HEIGHT, backgroundColor: C.bg,
    backgroundImage: "linear-gradient(180deg, #221A14 0%, #16110D 62%)",
  }, [
    el("div", { position: "absolute", left: 56, top: 34, fontFamily: DISPLAY, fontWeight: 700, fontSize: 30, letterSpacing: 9, color: C.bronze }, WORDMARK),
    el("div", { position: "absolute", right: 56, top: 40, fontFamily: BODY, fontWeight: 600, fontSize: 20, letterSpacing: 5, color: C.bronze }, copy.eyebrow),
    el("div", { position: "absolute", left: 0, top: 82, width: POSTER_WIDTH, justifyContent: "center", fontFamily: BODY, fontWeight: 400, fontSize: 23, color: C.muted, letterSpacing: 1 }, copy.context),
    row(FLOOR_Y + 4 - Math.round(FIG_BOX * FIG_RATIO), Math.round(FIG_BOX * FIG_RATIO), figure(figures.red, rf),
      el("div", { fontFamily: DISPLAY, fontWeight: 700, fontSize: 54, color: C.bronze }, "VS"), figure(figures.blue, bf), "flex-end"),
    el("div", { position: "absolute", left: 0, top: FLOOR_Y, width: POSTER_WIDTH, height: FLOOR_H, backgroundColor: floor.fill, borderTop: `4px solid ${floor.edge}` }),
    row(FLOOR_Y + FLOOR_H + 8, 60, name(red, C.red), null, name(blue, C.blue), "flex-start"),
    el("div", { position: "absolute", left: 80, top: 446, width: POSTER_WIDTH - 160, flexDirection: "column", alignItems: "center", textAlign: "center" }, [
      el("div", { fontFamily: DISPLAY, fontWeight: 700, fontSize: headlineSize(copy.headline), color: C.text, letterSpacing: 2 }, copy.headline),
      ...(copy.detail ? [el("div", { marginTop: 12, fontFamily: BODY, fontWeight: 400, fontSize: 25, lineHeight: 1.35, color: C.text2, textAlign: "center", justifyContent: "center", textWrap: "balance" }, copy.detail)] : []),
    ]),
  ]);
}
