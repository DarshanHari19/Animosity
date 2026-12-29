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
    expect(Math.min(...rolls)).toBeLessThanOrEqual(-20);
    expect(Math.max(...rolls)).toBeGreaterThanOrEqual(12);
  });

  it("banks no steeper than the other swimmers do: the nose never pitches past 30 degrees either way", () => {
    // The orca's dodge climbs 24 degrees and comes down 14; the shark's was 38 and 22, a leap out of the water at a steep angle.
    const rolls = getClip(SHARK, "dodge").keys.map((k) => k.root?.rot ?? 0);
    expect(Math.min(...rolls)).toBeGreaterThanOrEqual(-30);
    expect(Math.max(...rolls)).toBeLessThanOrEqual(20);
  });

  it("has a stout tail stock", () => {
    const stock = RIGS[SHARK].parts.find((p) => p.joint === "tail2")!.shapes[0].pts;
    const ys = stock.map(([, y]) => y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(28);
  });
});
