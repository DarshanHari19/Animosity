// The great white's own motion and build: a wide bite, a head-whipping thrash, a banked dodge and a stout tail.
import { describe, expect, it } from "vitest";
import { getClip } from "./clips";
import { RIGS } from "./rigs";

const SHARK = "Great white shark" as const;
const joint = (action: "bite" | "grapple" | "dodge", id: string) => getClip(SHARK, action).keys.map((k) => k.j?.[id] ?? 0);
const range = (xs: number[]) => Math.max(...xs) - Math.min(...xs);

describe("great white shark", () => {
  it("opens its mouth wide for a bite", () => {
    expect(Math.max(...joint("bite", "jaw"))).toBeGreaterThanOrEqual(60);
  });

  it("whips its head from side to side while it holds", () => {
    expect(range(joint("grapple", "head"))).toBeGreaterThanOrEqual(45);
    expect(range(joint("grapple", "neck"))).toBeGreaterThanOrEqual(20);
    const rolls = getClip(SHARK, "grapple").keys.map((k) => k.root?.rot ?? 0);
    expect(range(rolls)).toBeGreaterThanOrEqual(24);
  });

  it("banks into a dodge", () => {
    const rolls = getClip(SHARK, "dodge").keys.map((k) => k.root?.rot ?? 0);
    expect(Math.min(...rolls)).toBeLessThanOrEqual(-35);
    expect(Math.max(...rolls)).toBeGreaterThanOrEqual(20);
  });

  it("has a stout tail stock", () => {
    const stock = RIGS[SHARK].parts.find((p) => p.joint === "tail2")!.shapes[0].pts;
    const ys = stock.map(([, y]) => y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(28);
  });
});
