// What a clinch looks like: faces, grips and framing, on every ordered pair, floor and size.
import { beforeAll, describe, expect, it } from "vitest";
import { holdFaults } from "./look-audit";

describe("a hold, as painted", () => {
  let faults: string[];
  beforeAll(() => { faults = holdFaults(["phone", "desktop"]); }, 600_000);
  const first = (words: string[]) => {
    const list = faults.filter((f) => words.some((w) => f.includes(w)));
    return [list.length, ...list.slice(0, 12)];
  };
  it("keeps every eye in view and at least 80% of every face", () => expect(first(["of a face", "an eye"])).toEqual([0]));
  it("shows every grip at least 60% and holds it within 6 px of what it grips", () => expect(first(["a grip"])).toEqual([0]));
  it("keeps the holder's eye on its own side of the held's shoulder, facing the held's body", () => expect(first(["the holder's eye", "faces away"])).toEqual([0]));
  it("keeps a held swimmer within 35 degrees of level", () => expect(first(["past level"])).toEqual([0]));
  it("keeps a held animal that stands with its muzzle clear of the floor", () => expect(first(["near the floor"])).toEqual([0]));
  it("meets two heavy animals head-on, with their faces level", () => expect(first(["heads stacked"])).toEqual([0]));
  it("keeps both animals on the stage and clear of the caption", () => expect(first(["outside the stage"])).toEqual([0]));
}, 600_000);
