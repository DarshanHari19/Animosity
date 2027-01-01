import { describe, expect, it } from "vitest";
import traits from "../../../api-server/server/traits.json";
import type { Animal, MatchupResult } from "@workspace/api-client-react";
import { boutPosterCopy, dailyPosterCopy } from "./poster-copy";
import { POSTER_HEIGHT, POSTER_WIDTH, posterTree, WORDMARK, type PosterNode } from "./poster-tree";
import { cubeRootScale, fitFigureScales } from "./arena";
import { STILL_REFERENCE, stillSize } from "@/components/arena/still-fit";

const roster = traits as unknown as Animal[];
const find = (name: string) => roster.find((x) => x.name === name)!;
const figures = { red: "data:image/svg+xml;base64,RED", blue: "data:image/svg+xml;base64,BLUE" };

function walk(node: PosterNode | string, visit: (n: PosterNode) => void, text: (s: string) => void) {
  if (typeof node === "string") { text(node); return; }
  visit(node);
  const kids = node.props.children;
  for (const kid of kids === undefined ? [] : Array.isArray(kids) ? kids : [kids]) walk(kid, visit, text);
}
const texts = (tree: PosterNode) => { const out: string[] = []; walk(tree, () => undefined, (s) => out.push(s)); return out; };
const images = (tree: PosterNode) => { const out: PosterNode[] = []; walk(tree, (n) => { if (n.type === "img") out.push(n); }, () => undefined); return out; };

const result: MatchupResult = {
  outcome: { kind: "favored", animal: "Hippopotamus" }, deciding_factor: "fighting_ability", advantage_score: 2.9,
  evidence_quality: "mixed", encounter_label: "hypothetical",
  factors: [{ name: "Size", value: 2.9, reason: "Hippopotamus outweighs Lion about 7.2 to 1." }],
};
const sel = { a: "Hippopotamus", b: "Lion", environment: "land", mode: "forced_fight" } as const;
const boutTree = (a = "Hippopotamus", b = "Lion") =>
  posterTree(boutPosterCopy(find(a), find(b), { ...sel, a, b }, result), { red: find(a), blue: find(b), figures, environment: "land" });

describe("poster tree", () => {
  it("is a 1200 x 630 canvas", () => {
    const tree = boutTree();
    expect(POSTER_WIDTH).toBe(1200);
    expect(POSTER_HEIGHT).toBe(630);
    expect(tree.props.style).toMatchObject({ width: 1200, height: 630 });
  });

  it("reads: wordmark, kicker, floor and rules, both names, headline and the engine sentence, nothing else", () => {
    const copy = boutPosterCopy(find("Hippopotamus"), find("Lion"), sel, result);
    const all = texts(boutTree());
    expect(all.sort()).toEqual([WORDMARK, copy.eyebrow, copy.context, "Hippopotamus", "Lion", "VS", copy.headline, copy.detail!].sort());
  });

  it("shows no percentage and no digit outside the engine sentence", () => {
    const all = texts(boutTree());
    for (const t of all) {
      expect(t).not.toContain("%");
      if (t !== "Hippopotamus outweighs Lion about 7.2 to 1." && !t.startsWith("Hippopotamus is clearly favored")) expect(t).not.toMatch(/\d/);
    }
  });

  it("colours the names with the app's red and blue corners", () => {
    const names: Record<string, unknown> = {};
    walk(boutTree(), (n) => {
      const kid = n.props.children;
      if (kid === "Hippopotamus" || kid === "Lion") names[kid] = n.props.style?.color;
    }, () => undefined);
    expect(names).toEqual({ Hippopotamus: "#D06A3E", Lion: "#6FA3C4" });
  });

  it("draws the pair to scale the way the VS screen does", () => {
    const [r, b] = images(boutTree("African bush elephant", "Komodo dragon")).map((n) => Number(n.props.width));
    const [rs, bs] = cubeRootScale(find("African bush elephant").mass_kg, find("Komodo dragon").mass_kg);
    const [rf, bf] = fitFigureScales([rs, bs], [stillSize(find("African bush elephant")), stillSize(find("Komodo dragon"))], STILL_REFERENCE);
    expect(r! / b!).toBeCloseTo(rf / bf, 1);
    expect(r).toBeGreaterThan(b!);
    expect(Math.max(r!, b!)).toBeLessThanOrEqual(420);
    const [x, y] = images(boutTree("Lion", "Lion")).map((n) => n.props.width);
    expect(x).toBe(y);
  });

  it("sizes an animal that has no rig yet as a typical rig, in the cube-root mass ratio, and never fails", () => {
    const okapi = { ...find("Lion"), name: "Fictional okapi", mass_kg: 60 };
    const tree = posterTree(boutPosterCopy(okapi, find("Lion"), { ...sel, a: "Fictional okapi", b: "Lion" }, result), { red: okapi, blue: find("Lion"), figures, environment: "land" });
    const [r, b] = images(tree).map((n) => Number(n.props.width));
    const [rs, bs] = cubeRootScale(okapi.mass_kg, find("Lion").mass_kg);
    const [rf, bf] = fitFigureScales([rs, bs], [stillSize(okapi), stillSize(find("Lion"))], STILL_REFERENCE);
    expect(r! / b!).toBeCloseTo(rf / bf, 1);
    expect(Math.max(r!, b!)).toBeLessThanOrEqual(420);
  });

  it("puts the red drawing on the left and the blue on the right", () => {
    const srcs = images(boutTree()).map((n) => n.props.src);
    expect(srcs).toEqual([figures.red, figures.blue]);
  });

  it("keeps a long name inside its half by shrinking the type", () => {
    const size = (name: string) => {
      let s = 0;
      walk(boutTree(name, "Lion"), (n) => { if (n.props.children === name) s = Number(n.props.style?.fontSize); }, () => undefined);
      return s;
    };
    expect(size("African bush elephant")).toBeLessThan(size("Lion"));
  });

  it("says only 'Make your call' on a daily, with no engine sentence", () => {
    const copy = dailyPosterCopy(find("Lion"), find("Grizzly bear"), { a: "Lion", b: "Grizzly bear", environment: "land", mode: "forced_fight" });
    const all = texts(posterTree(copy, { red: find("Lion"), blue: find("Grizzly bear"), figures, environment: "land" }));
    expect(all).toContain("Make your call");
    expect(all).toContain("TODAY'S BOUT");
    expect(all.join(" ")).not.toMatch(/favored|outweighs|too close to call|\d|%/i);
  });
});
