// What the acceptance audit leans on to stay cheap must not change what it reports.
import { describe, expect, it, vi } from "vitest";
import { collector, PHONE } from "./acceptance";
import { mass } from "./contact-bouts";
import { fighterPolygons, fighterShapes, layoutScene } from "./scene";
import { buildTimeline, frameAt, FULL_BOUT } from "./timeline";

describe("the fault collector", () => {
  it("reports the same text for a message given whole or as a function, and builds it only for a fault it keeps", () => {
    const lazy = collector(), whole = collector();
    const build = vi.fn(() => "3.5px below");
    lazy.note("ground", "Lion v Tiger", 1.5, build);
    whole.note("ground", "Lion v Tiger", 1.5, "3.5px below");
    expect(build).toHaveBeenCalledTimes(1);
    expect(lazy.list()).toEqual(whole.list());
    expect(lazy.list().ground).toEqual(["Lion v Tiger: 3.5px below"]);

    // Not a fault, or not worse than the one already kept: the message is never built.
    build.mockClear();
    lazy.note("ground", "Lion v Tiger", 0, build);
    lazy.note("ground", "Lion v Tiger", -4, build);
    lazy.note("ground", "Lion v Tiger", 1.5, build);
    lazy.note("ground", "Lion v Tiger", 0.5, build);
    expect(build).not.toHaveBeenCalled();
    expect(lazy.list().ground).toEqual(["Lion v Tiger: 3.5px below"]);

    // A worse one replaces it.
    lazy.note("ground", "Lion v Tiger", 2, () => "5px below");
    expect(lazy.list().ground).toEqual(["Lion v Tiger: 5px below"]);
  });
});

describe("fighterShapes", () => {
  it("is the same with the fighter's polygons handed in as when it makes them itself", () => {
    const scene = layoutScene(PHONE, { species: "Grizzly bear", mass: mass("Grizzly bear") }, { species: "Polar bear", mass: mass("Polar bear") }, "sand");
    const f = frameAt(buildTimeline(scene, FULL_BOUT, 4), 1234);
    for (const side of ["red", "blue"] as const) {
      expect(fighterShapes(scene, side, f.fighters[side], fighterPolygons(scene, side, f.fighters[side]))).toEqual(fighterShapes(scene, side, f.fighters[side]));
    }
  });
});
