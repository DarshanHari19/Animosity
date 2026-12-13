import { describe, expect, it } from "vitest";
import { parseGridTracks, parseTransform, sixFigureError } from "./css";

describe("parseTransform", () => {
  it("reads the same values whether or not a zero y is written", () => {
    const want = { x: 110, y: 0, rotate: -3 };
    expect(parseTransform("translate(110px, 0px) rotate(-3deg)")).toEqual(want);
    expect(parseTransform("translate(110px) rotate(-3deg)")).toEqual(want);
  });

  it("reads negative, decimal and unitless-zero values", () => {
    expect(parseTransform("translate(-10.5px, 18px) rotate(-78deg)")).toEqual({ x: -10.5, y: 18, rotate: -78 });
    expect(parseTransform("translate(0, 0) rotate(0deg)")).toEqual({ x: 0, y: 0, rotate: 0 });
  });

  it.each([
    "", "none", "translate(1px, 2px)", "rotate(3deg)", "translate(10%) rotate(0deg)", "translate(1px) rotate(1rad)",
    "translate(1px) rotate(0deg) scale(2)", "translate(5) rotate(0deg)", "translateY(34%)",
  ])("throws on %j", (css) => {
    expect(() => parseTransform(css)).toThrow(/unrecognised transform/);
  });
});

describe("parseGridTracks", () => {
  it("reads a zero minimum with or without its unit", () => {
    expect(parseGridTracks("minmax(0, 1fr)")).toEqual([{ minPx: 0, fr: 1 }]);
    expect(parseGridTracks("minmax(0px, 1fr)")).toEqual([{ minPx: 0, fr: 1 }]);
  });

  it("reads fixed and flexible tracks in order, keeping their values", () => {
    expect(parseGridTracks("108px minmax(10px, 2fr)")).toEqual([{ px: 108 }, { minPx: 10, fr: 2 }]);
  });

  it.each(["", "1fr", "auto", "minmax(5, 1fr)", "minmax(0, 100px)", "108px 1fr"])("throws on %j", (css) => {
    expect(() => parseGridTracks(css)).toThrow(/unrecognised grid tracks/);
  });
});

describe("sixFigureError", () => {
  it.each([
    [36, 0.00005], [8.00627, 0.000005], [1234.57, 0.005], [0.123457, 0.0000005], [-36, 0.00005], [100, 0.0005],
  ])("is half a unit in the sixth significant digit of %d", (value, half) => {
    expect(sixFigureError(value)).toBeCloseTo(half, 12);
  });

  it("is zero for zero", () => {
    expect(sixFigureError(0)).toBe(0);
  });
});
