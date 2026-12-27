// @vitest-environment node
// The old drawings are painted by the poster renderer as well as the page, and here the poster renderer is used as the ruler: each drawing is
// rendered as it is now, and where its ink starts and stops is compared with the table the VS screen trusts (`FIGURE_SPAN`). Redraw
// an old animal, and this fails until its row is measured again, instead of a table of two handwritten sets of numbers agreeing with each other.
import { Resvg } from "@resvg/resvg-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import { createPosterRenderer, figureDataUri } from "../../../poster";
import { figureKey } from "./animal-figure";
import { FIGURE_SPAN } from "./still-fit";

const NAMES = [
  "Lion", "Grizzly bear", "Saltwater crocodile", "Gorilla", "Hippopotamus", "Great white shark",
  "Rhinoceros", "Tiger", "Polar bear", "African bush elephant", "Orca", "Komodo dragon",
];
const PAD = 12, SCALE = 4;

beforeAll(async () => { await createPosterRenderer(); });

/** Where the old drawing's ink starts and stops, left to right, in its own 240-wide frame (facing right), to a quarter of a unit. */
function ink(name: string): [number, number] {
  const uri = figureDataUri({ name, primary_weapon: "bite" } as never, "right");
  const svg = Buffer.from(uri.split(",")[1]!, "base64").toString("utf8")
    .replace('width="240" height="140"', `width="${(240 + 2 * PAD) * SCALE}" height="${(140 + 2 * PAD) * SCALE}"`)
    .replace('viewBox="0 0 240 140"', `viewBox="${-PAD} ${-PAD} ${240 + 2 * PAD} ${140 + 2 * PAD}"`);
  const image = new Resvg(svg).render();
  const { pixels, width, height } = image;
  let min = Infinity, max = -Infinity;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (pixels[(y * width + x) * 4 + 3]! <= 20) continue;
    min = Math.min(min, x / SCALE - PAD);
    max = Math.max(max, (x + 1) / SCALE - PAD);
  }
  image.free();
  return [min, max];
}

describe("FIGURE_SPAN, against the old drawings as they are rendered", () => {
  it("has both ends of every drawing's ink where the drawing puts them", () => {
    for (const name of NAMES) {
      const [min, max] = ink(name);
      const [from, to] = FIGURE_SPAN[figureKey({ name, primary_weapon: "bite" })];
      expect([name, "left", Math.abs(min - from) <= 0.5]).toEqual([name, "left", true]);
      expect([name, "right", Math.abs(max - to) <= 0.5]).toEqual([name, "right", true]);
    }
  });
});
