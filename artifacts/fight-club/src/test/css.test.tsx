import { describe, expect, it } from "vitest";
import { isSixFigureRounding, parseGridTracks, parseTransform, sixFigureError } from "./css";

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
    "translate(110.px) rotate(-3deg)", "translate(1px, 2.px) rotate(0deg)", "translate(1px) rotate(-3.deg)",
    "translate(NaNpx) rotate(0deg)", "translate(1px, NaNpx) rotate(0deg)", "translate(1px) rotate(NaNdeg)",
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

  it.each([
    "", "1fr", "auto", "minmax(5, 1fr)", "minmax(0, 100px)", "108px 1fr",
    "110.px", "minmax(0.px, 1fr)", "minmax(0, 1.fr)", "NaNpx", "minmax(NaNpx, 1fr)", "minmax(0, NaNfr)",
  ])("throws on %j", (css) => {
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

describe("isSixFigureRounding", () => {
  // The Komodo dragon's stage width in the cube-root size test; six figures of it are 14.459.
  const width = 14.458952459209844;
  const stored = (css: string) => {
    const el = document.createElement("div");
    el.style.width = css;
    return parseFloat(el.style.width);
  };

  it("accepts the value as jsdom stores it", () => {
    expect(isSixFigureRounding(stored(`${width}%`), width)).toBe(true);
  });

  it("rejects the adjacent wrong value 14.4589%", () => {
    expect(isSixFigureRounding(stored("14.4589%"), width)).toBe(false);
  });

  it("rejects the next six-figure step on either side, and NaN", () => {
    for (const wrong of [14.458, 14.46, NaN]) expect(isSixFigureRounding(wrong, width)).toBe(false);
  });
});
