import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import satori from "satori";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { Placeholder } from "./src/components/arena/placeholder-figure";
import { STILL_EXTENT } from "./src/components/arena/still-fit";
import { RigFigure, rigFigureBottom } from "./src/components/arena/rig/rig-figure";
import { hasRig, loadRigs, RIGS } from "./src/components/arena/rig/rigs/registry";
import type { PosterAnimal, PosterCopy } from "./src/lib/poster-copy";
import { POSTER_HEIGHT, POSTER_WIDTH, posterTree } from "./src/lib/poster-tree";
import type { Env } from "./src/lib/arena";

/**
 * Build-time poster renderer: satori lays the tree out as SVG, resvg-wasm turns it into a PNG.
 * Pure JS and wasm (no native binaries), fonts read from installed packages (no network).
 */
const require = createRequire(import.meta.url);

/** Anything that draws one animal in the 240 x 140 frame. Posters ship with the app's own drawing: its rig, or the named placeholder where it has none yet. */
export type PosterFigure = ComponentType<{ animal: PosterAnimal; facing: "left" | "right" }>;

/** The placeholder's shadow in the poster's own light ink: a standalone image has no page colour for `currentColor` to follow. */
const PLACEHOLDER_INK = "#F1E6D3";

/**
 * The animal's rig standing, as the page's stills draw it, or the named placeholder when it has no rig yet. The registry must already
 * hold the rig (`createPosterRenderer` loads the two animals of a poster before it draws): drawing without it is a mistake in the build,
 * and fails the build, rather than put a poster without its picture in front of every share. The view is shifted so the feet stand on
 * the same line (136 of 140, outline inside the image) whatever each frame keeps under them.
 */
function RigOrPlaceholder({ animal, facing }: { animal: PosterAnimal; facing: "left" | "right" }) {
  // The registry says who has a rig. An animal it knows is drawn from its rig or the build fails: never a placeholder by accident.
  if (!hasRig(animal.name)) return createElement(Placeholder, { name: animal.name, color: PLACEHOLDER_INK });
  const species = animal.name;
  if (!Object.hasOwn(STILL_EXTENT, species)) throw new Error(`${species} has a rig but no row in STILL_EXTENT (still-fit.ts): add its painted size before it is drawn on a poster`);
  if (!RIGS[species]) throw new Error(`The rig for ${species} is not loaded: call loadRigs before drawing a poster`);
  return createElement(RigFigure, { species, facing, viewBox: `0 ${rigFigureBottom(species) - 136} 240 140` });
}

const figureCaches = new WeakMap<PosterFigure, Map<string, string>>();

/** The app's own drawing as a standalone SVG data URI (the app's CSS and sizing styles do not apply inside an image). */
export function figureDataUri(animal: PosterAnimal, facing: "left" | "right", figure: PosterFigure = RigOrPlaceholder): string {
  let figureCache = figureCaches.get(figure);
  if (!figureCache) figureCaches.set(figure, (figureCache = new Map()));
  const key = `${animal.name}|${facing}`;
  let uri = figureCache.get(key);
  if (uri === undefined) {
    const markup = renderToStaticMarkup(createElement(figure, { animal, facing }))
      .replace(/ style="[^"]*"/, "")
      .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140" ');
    uri = `data:image/svg+xml;base64,${Buffer.from(markup).toString("base64")}`;
    figureCache.set(key, uri);
  }
  return uri;
}

let wasmReady: Promise<void> | undefined;
function ensureWasm(): Promise<void> {
  wasmReady ??= initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
  return wasmReady;
}

const font = (file: string) => readFileSync(require.resolve(file));
type Weight = 400 | 600 | 700;
const fonts = (): { name: string; data: Buffer; weight: Weight; style: "normal" }[] => [
  { name: "Cinzel", data: font("@fontsource/cinzel/files/cinzel-latin-700-normal.woff"), weight: 700, style: "normal" },
  { name: "Inter", data: font("@fontsource/inter/files/inter-latin-400-normal.woff"), weight: 400, style: "normal" },
  { name: "Inter", data: font("@fontsource/inter/files/inter-latin-600-normal.woff"), weight: 600, style: "normal" },
];

export type PosterRenderer = {
  png(copy: PosterCopy, pair: { red: PosterAnimal; blue: PosterAnimal; environment: Env }): Promise<Uint8Array>;
};

export async function createPosterRenderer({ figure }: { figure?: PosterFigure } = {}): Promise<PosterRenderer> {
  await ensureWasm();
  const loaded = fonts();
  return {
    async png(copy, { red, blue, environment }) {
      // The two rigs must be in the registry before either is drawn (an animal that has none yet is passed over and gets the placeholder).
      await loadRigs([red.name, blue.name]);
      const tree = posterTree(copy, {
        red, blue, environment,
        figures: { red: figureDataUri(red, "right", figure), blue: figureDataUri(blue, "left", figure) },
      });
      const svg = await satori(tree as unknown as Parameters<typeof satori>[0], { width: POSTER_WIDTH, height: POSTER_HEIGHT, fonts: loaded });
      // resvg-wasm memory lives outside the JS heap: free the instance and its image explicitly.
      const resvg = new Resvg(svg, { fitTo: { mode: "width", value: POSTER_WIDTH } });
      const image = resvg.render();
      try {
        return image.asPng();
      } finally {
        image.free();
        resvg.free();
      }
    },
  };
}
