// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { Resvg } from "@resvg/resvg-wasm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Animal, MatchupResult } from "@workspace/api-client-react";
import traits from "../../../../../api-server/server/traits.json";
import { createPosterRenderer, figureDataUri, type PosterRenderer } from "../../../../poster";
import { boutPosterCopy, type PosterAnimal } from "@/lib/poster-copy";
import { RigFigure, rigFigureBottom, rigFigureExtent } from "./rig-figure";
import { SPECIES } from "./rigs";
import type { Species } from "./types";

const roster = traits as unknown as Animal[];
const find = (name: string) => roster.find((x) => x.name === name)!;
const Rig = ({ animal, facing }: { animal: PosterAnimal; facing: "left" | "right" }) =>
  createElement(RigFigure, { species: animal.name as Species, facing });
const PAD = 12;

let renderer: PosterRenderer;
beforeAll(async () => { renderer = await createPosterRenderer({ figure: Rig }); });

/** Where the poster's image of a rig is painted, in its own 240 x 140 units, looking past the edges. */
function painted(species: Species, facing: "left" | "right") {
  const uri = figureDataUri(find(species), facing, Rig);
  const svg = Buffer.from(uri.split(",")[1]!, "base64").toString("utf8")
    .replace('width="240" height="140"', `width="${240 + 2 * PAD}" height="${140 + 2 * PAD}"`)
    .replace('viewBox="0 0 240 140"', `viewBox="${-PAD} ${-PAD} ${240 + 2 * PAD} ${140 + 2 * PAD}"`);
  const image = new Resvg(svg).render();
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  const { pixels, width, height } = image;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (pixels[(y * width + x) * 4 + 3]! < 24) continue;
    box.minX = Math.min(box.minX, x - PAD);
    box.maxX = Math.max(box.maxX, x + 1 - PAD);
    box.minY = Math.min(box.minY, y - PAD);
    box.maxY = Math.max(box.maxY, y + 1 - PAD);
  }
  image.free();
  return box;
}

describe("rig figures on posters", () => {
  it("keeps every animal's outline inside the frame, facing either way", () => {
    for (const species of SPECIES) for (const facing of ["right", "left"] as const) {
      const box = painted(species, facing);
      const where = `${species} ${facing} ${JSON.stringify(box)}`;
      expect(box.minX >= 0 && box.minY >= 0 && box.maxX <= 240 && box.maxY <= 140, where).toBe(true);
    }
  });

  it("reports the painted size of each drawing, for fitting figures to their mass", () => {
    for (const species of SPECIES) {
      const box = painted(species, "right");
      const [w, h] = rigFigureExtent(species);
      expect(Math.abs(box.maxX - box.minX - w), species).toBeLessThan(4);
      expect(Math.abs(box.maxY - box.minY - h), species).toBeLessThan(4);
    }
  });

  it("stands every animal on one baseline, so a row of them sits level (swimmers on their lowest fin)", () => {
    const bottoms = SPECIES.map((species) => [species, painted(species, "right").maxY] as const);
    const lowest = Math.max(...bottoms.map(([, y]) => y)), highest = Math.min(...bottoms.map(([, y]) => y));
    expect(bottoms.filter(([, y]) => y < 130 || y > 140), JSON.stringify(bottoms)).toEqual([]);
    expect(lowest - highest, JSON.stringify(bottoms)).toBeLessThanOrEqual(2);
  });

  it("reports where the feet stand, so a page can put them on the edge of a box", () => {
    for (const species of SPECIES) {
      // The painted box reaches the outline's half width (2.25 units at this scale) below the lowest polygon.
      expect(Math.abs(painted(species, "right").maxY - 2.25 - rigFigureBottom(species)), species).toBeLessThan(1.5);
    }
  });

  it("measures each drawing once, however often it is drawn", () => {
    for (const species of SPECIES) expect(rigFigureExtent(species)).toBe(rigFigureExtent(species));
  });

  it("mirrors the blue corner", () => {
    for (const species of SPECIES) {
      const right = painted(species, "right"), left = painted(species, "left");
      expect(Math.abs(left.minX - (240 - right.maxX)), species).toBeLessThanOrEqual(1);
    }
  });

  it("renders a whole poster with a rig in each corner", async () => {
    const [red, blue] = [find("African bush elephant"), find("Saltwater crocodile")];
    const result: MatchupResult = {
      outcome: { kind: "even" }, deciding_factor: "fighting_ability", advantage_score: 0, evidence_quality: "mixed", encounter_label: "hypothetical", factors: [],
    };
    const copy = boutPosterCopy(red, blue, { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" }, result);
    const rigs = await renderer.png(copy, { red, blue, environment: "land" });
    const live = await (await createPosterRenderer()).png(copy, { red, blue, environment: "land" });
    expect([...rigs.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    // The renderer's own drawing is the rig, standing as the page's stills do: the poster it makes is the one made with the rigs injected.
    expect(Buffer.compare(Buffer.from(rigs), Buffer.from(live))).toBe(0);
  });
});

/** Every module a file pulls in at run time, followed through the app's own sources. */
function reachable(entry: string, seen = new Set<string>(), packages = new Set<string>()) {
  if (seen.has(entry)) return { files: seen, packages };
  seen.add(entry);
  const source = readFileSync(entry, "utf8");
  for (const [statement, from] of source.matchAll(/^(?:import|export)\s[^;]*?\bfrom\s+"([^"]+)"|^import\s+"[^"]+"/gm)) {
    if (!from || /^(import|export) type /.test(statement)) continue;
    const base = from.startsWith("@/") ? resolve(SRC, from.slice(2)) : from.startsWith(".") ? resolve(dirname(entry), from) : null;
    if (!base) { packages.add(from); continue; }
    const file = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(existsSync);
    if (file) reachable(file, seen, packages);
  }
  return { files: seen, packages };
}
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, "../../..");

describe("the static figure", () => {
  const { files, packages } = reachable(resolve(HERE, "rig-figure.tsx"));
  const names = [...files].map((f) => f.slice(HERE.length + 1));

  it("pulls in no clock, playhead, timeline or animation library", () => {
    expect(names).toContain("rig-art.tsx");
    for (const name of ["clock.ts", "playhead.ts", "timeline.ts", "clips.ts", "scene.ts", "rig-stage.tsx"]) expect(names).not.toContain(name);
    expect([...packages].filter((p) => /motion/.test(p))).toEqual([]);
  });

  it("compiles its JSX outside the app bundler, as the poster build needs", () => {
    for (const file of files) {
      if (file.endsWith(".tsx")) expect(readFileSync(file, "utf8"), file).toContain("@jsxImportSource react");
    }
  });
});
