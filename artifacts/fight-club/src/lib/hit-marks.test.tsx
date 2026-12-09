import { describe, expect, it } from "vitest";
import type { Beat } from "@workspace/api-client-react";
import { hitMarksAt, MAX_MARKS } from "./hit-marks";

const b = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: "t", facts_used: [] });
const names = { red: "Lion", blue: "Bear" };

describe("hitMarksAt", () => {
  const beats = [b("approach", "Lion"), b("bite", "Lion"), b("dodge", "Bear"), b("charge", "Bear"), b("grapple", "Lion"), b("retreat", "Bear"), b("finish", "Lion")];

  it("marks the target of a landing action, by kind", () => {
    expect(hitMarksAt(beats, 1, names)).toEqual({ red: [], blue: [{ kind: "scratch", beat: 1 }] });
    expect(hitMarksAt(beats, 3, names)).toEqual({ red: [{ kind: "scuff", beat: 3 }], blue: [{ kind: "scratch", beat: 1 }] });
  });
  it("ignores approach, dodge, retreat and finish", () => {
    expect(hitMarksAt([b("approach", "Lion"), b("dodge", "Bear"), b("retreat", "Lion"), b("finish", "Lion")], 3, names)).toEqual({ red: [], blue: [] });
  });
  it("lets either animal take marks, and builds up over the bout", () => {
    const e = hitMarksAt(beats, 6, names);
    expect(e.blue.map((m) => m.beat)).toEqual([1, 4]);
    expect(e.red.map((m) => m.beat)).toEqual([3]);
  });
  it("caps at three per animal, keeping the most recent", () => {
    const many = [1, 2, 3, 4, 5].map(() => b("bite", "Lion"));
    const e = hitMarksAt(many, 4, names);
    expect(MAX_MARKS).toBe(3);
    expect(e.blue.map((m) => m.beat)).toEqual([2, 3, 4]);
    expect(e.red).toEqual([]);
  });
  it("is a pure function of the index: stepping back removes marks, and before the first beat there are none", () => {
    expect(hitMarksAt(beats, 6, names).blue).toHaveLength(2);
    expect(hitMarksAt(beats, 2, names).blue).toHaveLength(1);
    expect(hitMarksAt(beats, 0, names)).toEqual({ red: [], blue: [] });
    expect(hitMarksAt(beats, -1, names)).toEqual({ red: [], blue: [] });
    expect(hitMarksAt(beats, 99, names)).toEqual(hitMarksAt(beats, 6, names));
  });
  it("shows no marks in a mirror match, where the narration can't say which animal acted", () => {
    expect(hitMarksAt(beats, 6, { red: "Lion", blue: "Lion" })).toEqual({ red: [], blue: [] });
  });
  it("skips beats with no acting animal or an unknown one", () => {
    expect(hitMarksAt([b("bite", null), b("bite", "Tiger")], 1, names)).toEqual({ red: [], blue: [] });
  });
});
