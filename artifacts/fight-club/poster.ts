import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import satori from "satori";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { AnimalFigure } from "./src/components/arena/animal-figure";
import type { PosterAnimal, PosterCopy } from "./src/lib/poster-copy";
import { POSTER_HEIGHT, POSTER_WIDTH, posterTree } from "./src/lib/poster-tree";
import type { Env } from "./src/lib/arena";

/**
 * Build-time poster renderer: satori lays the tree out as SVG, resvg-wasm turns it into a PNG.
 * Pure JS and wasm (no native binaries), fonts read from installed packages (no network).
 */
const require = createRequire(import.meta.url);

/** Anything that draws one animal in the 240 x 140 frame. Posters ship with the app's own drawing. */
export type PosterFigure = ComponentType<{ animal: PosterAnimal; facing: "left" | "right" }>;

const figureCaches = new WeakMap<PosterFigure, Map<string, string>>();

/** The app's own drawing as a standalone SVG data URI (the app's CSS and sizing styles do not apply inside an image). */
export function figureDataUri(animal: PosterAnimal, facing: "left" | "right", figure: PosterFigure = AnimalFigure): string {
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
