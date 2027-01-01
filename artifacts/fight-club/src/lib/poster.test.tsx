// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import satori from "satori";
import { Resvg } from "@resvg/resvg-wasm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import traits from "../../../api-server/server/traits.json";
import { scoreMatchup } from "../../../api-server/server/engine";
import type { Animal, MatchupResult } from "@workspace/api-client-react";
import { createPosterRenderer, figureDataUri } from "../../poster";
import { boutPosterCopy, dailyPosterCopy } from "./poster-copy";
import { loadRigs, RIGS } from "../components/arena/rig/rigs/registry";
import { rigFigureBottom } from "../components/arena/rig/rig-figure";
import { POSTER_WIDTH, posterTree, type PosterNode } from "./poster-tree";

const roster = traits as unknown as Animal[];
const find = (name: string) => roster.find((x) => x.name === name)!;
const result: MatchupResult = {
  outcome: { kind: "favored", animal: "Hippopotamus" }, deciding_factor: "fighting_ability", advantage_score: 2.9,
  evidence_quality: "mixed", encounter_label: "hypothetical",
  factors: [{ name: "Size", value: 2.9, reason: "Hippopotamus outweighs Lion about 7.2 to 1." }],
};
const sel = (a: string, b: string, environment: "land" | "shallow_water" | "deep_water" = "land") =>
  ({ a, b, environment, mode: "forced_fight" }) as const;

const decode = (uri: string) => Buffer.from(decodeURIComponent(uri).split(",")[1]!, "base64").toString("utf8");
const okapi = { ...find("Lion"), name: "Fictional okapi", mass_kg: 60 }; // an animal that has no rig yet (a fictional one: a real roster animal gets a rig later)

describe("figure drawings", () => {
  beforeAll(async () => { await loadRigs(["Lion", "Hippopotamus"]); });

  it("renders the animal's rig as a standalone SVG image, mirrored for the blue corner", () => {
    const right = figureDataUri(find("Lion"), "right");
    expect(right.startsWith("data:image/svg+xml")).toBe(true);
    const svg = decode(right);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toMatch(/viewBox="0 -?[\d.]+ 240 140"/);
    expect(svg).toContain('width="240" height="140"');
    expect(svg).not.toContain("style=");
    expect(svg).not.toContain("data-body"); // the old art's mark
    expect(svg.match(/<polygon/g)!.length).toBeGreaterThan(10);
    const left = decode(figureDataUri(find("Lion"), "left"));
    expect(left).toContain("scale(-1 1)");
    expect(svg).not.toContain("scale(-1 1)");
  });

  it("stands the feet on one line, 136 of 140, whatever the rig's own frame keeps under them", () => {
    for (const name of ["Lion", "Hippopotamus"]) {
      const viewBox = decode(figureDataUri(find(name), "right")).match(/viewBox="0 (-?[\d.]+) 240 140"/)!;
      expect(Number(viewBox[1]) + 136, name).toBeCloseTo(rigFigureBottom(name as never), 6);
    }
  });

  it("draws the named placeholder for an animal that has no rig yet, in the poster's own ink", () => {
    const svg = decode(figureDataUri(okapi, "right"));
    expect(svg).toContain('aria-label="Fictional okapi"');
    expect(svg).toContain('viewBox="0 0 240 140"');
    expect(svg).not.toContain("<polygon");
    expect(svg).not.toContain("currentColor");
    expect(svg).toContain('fill="#F1E6D3"');
  });

  it("refuses to draw a rig that was not loaded, so a poster is never built without its picture", async () => {
    vi.resetModules();
    const fresh = await import("../../poster");
    expect(() => fresh.figureDataUri(find("Orca"), "right")).toThrow(/Orca is not loaded/);
  });
});

describe("poster renderer", () => {
  it("renders a 1200 x 630 PNG", async () => {
    const renderer = await createPosterRenderer();
    const copy = boutPosterCopy(find("Hippopotamus"), find("Lion"), sel("Hippopotamus", "Lion"), result);
    const png = await renderer.png(copy, { red: find("Hippopotamus"), blue: find("Lion"), environment: "land" });
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(png.buffer, png.byteOffset);
    expect(view.getUint32(16)).toBe(1200);
    expect(view.getUint32(20)).toBe(630);
  });

  it("loads the two rigs itself, and renders a poster for a pair where one animal has no rig yet", async () => {
    // Nothing above has loaded the orca or the tiger.
    expect(Object.keys(RIGS)).not.toContain("Orca");
    expect(Object.keys(RIGS)).not.toContain("Tiger");
    const renderer = await createPosterRenderer();
    const copy = boutPosterCopy(find("Orca"), find("Tiger"), sel("Orca", "Tiger"), result);
    await renderer.png(copy, { red: find("Orca"), blue: find("Tiger"), environment: "deep_water" });
    expect(Object.keys(RIGS)).toEqual(expect.arrayContaining(["Orca", "Tiger"]));
    const loaded = Object.keys(RIGS).length;
    const odd = boutPosterCopy(okapi, find("Lion"), sel("Fictional okapi", "Lion"), result);
    const png = await renderer.png(odd, { red: okapi, blue: find("Lion"), environment: "land" });
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(Object.keys(RIGS)).toHaveLength(loaded);
    expect(Object.keys(RIGS)).not.toContain("Fictional okapi");
  });

  it("renders different matchups, floors and the daily poster to different images", async () => {
    const renderer = await createPosterRenderer();
    const hl = { red: find("Hippopotamus"), blue: find("Lion") };
    const a = await renderer.png(boutPosterCopy(hl.red, hl.blue, sel("Hippopotamus", "Lion"), result), { ...hl, environment: "land" });
    const b = await renderer.png(boutPosterCopy(hl.red, hl.blue, sel("Hippopotamus", "Lion", "deep_water"), result), { ...hl, environment: "deep_water" });
    const d = await renderer.png(dailyPosterCopy(hl.red, hl.blue, sel("Hippopotamus", "Lion")), { ...hl, environment: "land" });
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).not.toBe(0);
    expect(Buffer.compare(Buffer.from(a), Buffer.from(d))).not.toBe(0);
  });
});

describe("poster headline layout", () => {
  // Phase 8: a graded headline is longer ("African bush elephant narrowly favored"). It has to stay on one line
  // inside the poster's text column, at the size posterTree really picks, or the sentence below it is pushed off the card.
  const COLUMN = POSTER_WIDTH - 160;

  it("fits every real bout headline on one line inside the text column", async () => {
    await createPosterRenderer(); // starts the wasm once
    const require = createRequire(import.meta.url);
    const fonts = [{ name: "Cinzel", data: readFileSync(require.resolve("@fontsource/cinzel/files/cinzel-latin-700-normal.woff")), weight: 700 as const, style: "normal" as const }];
    const widest = { text: "", width: 0, size: 0 };
    const seen = new Set<string>();
    for (const a of roster) for (const b of roster) {
      if (a.name === b.name) continue;
      for (const environment of ["land", "shallow_water", "deep_water"] as const) for (const mode of ["forced_fight", "realistic"] as const) {
        const result = scoreMatchup(a as never, b as never, { environment, mode, encounter: "face_off" }) as unknown as MatchupResult;
        const copy = boutPosterCopy(a, b, { a: a.name, b: b.name, environment, mode }, result);
        if (seen.has(copy.headline)) continue;
        seen.add(copy.headline);
        // The size posterTree really uses for this headline.
        const tree = posterTree(copy, { red: a, blue: b, figures: { red: "data:,", blue: "data:," }, environment });
        let style: Record<string, string | number> | undefined;
        const find = (n: PosterNode | string): void => {
          if (typeof n === "string") return;
          if (n.props.children === copy.headline) style = n.props.style;
          const kids = n.props.children;
          if (Array.isArray(kids)) kids.forEach(find); else if (kids && typeof kids !== "string") find(kids);
        };
        find(tree);
        expect(style, copy.headline).toBeDefined();
        const probe = { type: "div", props: { style: { display: "flex", whiteSpace: "nowrap", fontFamily: "Cinzel", fontWeight: 700, fontSize: style!.fontSize, letterSpacing: style!.letterSpacing }, children: copy.headline } };
        const svg = await satori(probe as never, { width: 4000, height: 200, fonts });
        const resvg = new Resvg(svg);
        const box = resvg.getBBox();
        resvg.free();
        expect(box, copy.headline).toBeDefined();
        if (box!.width > widest.width) Object.assign(widest, { text: copy.headline, width: box!.width, size: Number(style!.fontSize) });
        expect(box!.width, `${copy.headline} at ${style!.fontSize}px is ${Math.round(box!.width)}px wide`).toBeLessThanOrEqual(COLUMN);
      }
    }
    // The widest is a long name with a grade word, so this test is looking at the case that matters.
    expect(widest.text).toMatch(/African bush elephant|Saltwater crocodile/);
    expect(widest.text).toMatch(/narrowly|clearly/);
  }, 60_000);
});
