import { describe, expect, it } from "vitest";
import { CLEARANCE, headway, meeting, shapes } from "./ink";
import type { Vec } from "./types";

const box = (x: number, y: number, w: number, h: number): Vec[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

describe("ink meeting ink", () => {
  it("asks for the two strokes less the overlap the eye forgives", () => {
    expect(CLEARANCE).toBe(2.5);
  });

  it("finds outlines nearer than the clearance, and no others", () => {
    expect(meeting([box(0, 0, 10, 10)], [box(13, 0, 10, 10)])).toBeNull();
    expect(meeting([box(0, 0, 10, 10)], [box(12, 0, 10, 10)])).not.toBeNull();
  });

  it("finds edges that cross with no corner of either inside the other", () => {
    expect(meeting([box(0, 10, 30, 4)], [box(13, 0, 4, 30)])).not.toBeNull();
  });

  it("finds one shape wholly inside another", () => {
    expect(meeting([box(0, 0, 40, 40)], [box(18, 18, 4, 4)])).not.toBeNull();
    expect(meeting([box(18, 18, 4, 4)], [box(0, 0, 40, 40)])).not.toBeNull();
  });

  it("excuses only what happens at an intended contact point", () => {
    const a = [box(0, 0, 10, 10)], b = [box(10, 4, 10, 2)];
    expect(meeting(a, b, [{ at: [10, 5], r: 6 }])).toBeNull();
    expect(meeting(a, b, [{ at: [40, 5], r: 6 }])).not.toBeNull();
    // A long overlap is not excused by a contact point at one end of it.
    expect(meeting([box(0, 0, 60, 10)], [box(0, 9, 60, 10)], [{ at: [0, 9], r: 8 }])).not.toBeNull();
  });
});

describe("how far one figure can slide before its ink meets the other", () => {
  const room = (a: Vec[][], b: Vec[][], dir: 1 | -1 = 1, zones: Parameters<typeof headway>[3] = []) => headway(shapes(a), shapes(b), dir, zones);

  it("is the daylight less the clearance, from either side", () => {
    expect(room([box(0, 0, 10, 10)], [box(20, 0, 10, 10)])).toBeCloseTo(7.5);
    expect(room([box(20, 0, 10, 10)], [box(0, 0, 10, 10)], -1)).toBeCloseTo(7.5);
  });

  it("is negative by as far as it has to back off", () => {
    expect(room([box(0, 0, 10, 10)], [box(6, 0, 10, 10)])).toBeCloseTo(-6.5);
  });

  it("is unlimited for figures that can never meet", () => {
    expect(room([box(0, 0, 10, 10)], [box(20, 40, 10, 10)])).toBe(Infinity);
  });

  it("is limited by a corner that meets the middle of an edge", () => {
    expect(room([box(0, 4, 10, 2)], [box(20, 0, 10, 10)])).toBeCloseTo(7.5);
    expect(room([box(0, 0, 10, 10)], [box(20, 4, 10, 2)])).toBeCloseTo(7.5);
  });

  it("lets an intended contact point go on until something else meets", () => {
    // A nose on a body: the nose may touch and sink in, the body behind it may not.
    const mine = [box(10, 4, 8, 2), box(0, 0, 10, 10)], theirs = [box(20, 0, 10, 10)];
    expect(room(mine, theirs)).toBeCloseTo(-0.5);
    // The tip sinks in as far as the contact point reaches, and no further.
    expect(room(mine, theirs, 1, [{ at: [18, 5], r: 3 }])).toBeCloseTo(3.5, 0);
  });

  it("is limited by a long edge that runs out of a contact point, though its corner is inside", () => {
    // The corner at (18, 4) is excused, but the edge falls away from it across the other's face, far from it.
    const spike: Vec[] = [[18, 4], [0, 40], [0, 4]];
    const theirs = [box(20, 0, 10, 40)];
    const zones = [{ at: [18, 4] as Vec, r: 4 }];
    const slide = room([spike], theirs, 1, zones);
    expect(slide).toBeLessThan(8);
    expect(meeting([spike.map(([x, y]): Vec => [x + slide - 0.1, y])], theirs, [{ at: [18 + slide, 4], r: 4 }])).toBeNull();
  });
});
