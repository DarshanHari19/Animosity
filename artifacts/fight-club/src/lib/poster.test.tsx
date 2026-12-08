// @vitest-environment node
import { describe, expect, it } from "vitest";
import traits from "../../../api-server/server/traits.json";
import type { Animal, MatchupResult } from "@workspace/api-client-react";
import { createPosterRenderer, figureDataUri } from "../../poster";
import { boutPosterCopy, dailyPosterCopy } from "./poster-copy";

const roster = traits as unknown as Animal[];
const find = (name: string) => roster.find((x) => x.name === name)!;
const result: MatchupResult = {
  outcome: { kind: "favored", animal: "Hippopotamus" }, deciding_factor: "fighting_ability", advantage_score: 2.9,
  evidence_quality: "mixed", encounter_label: "hypothetical",
  factors: [{ name: "Size", value: 2.9, reason: "Hippopotamus outweighs Lion about 7.2 to 1." }],
};
const sel = (a: string, b: string, environment: "land" | "shallow_water" | "deep_water" = "land") =>
  ({ a, b, environment, mode: "forced_fight" }) as const;

describe("figure drawings", () => {
  it("renders the real animal drawing as a standalone SVG image, mirrored for the blue corner", () => {
    const right = decodeURIComponent(figureDataUri(find("Lion"), "right"));
    expect(right.startsWith("data:image/svg+xml")).toBe(true);
    const svg = Buffer.from(right.split(",")[1]!, "base64").toString("utf8");
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 240 140"');
    expect(svg).not.toContain("style=");
    const left = Buffer.from(decodeURIComponent(figureDataUri(find("Lion"), "left")).split(",")[1]!, "base64").toString("utf8");
    expect(left).toContain("scale(-1 1)");
    expect(svg).not.toContain("scale(-1 1)");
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
