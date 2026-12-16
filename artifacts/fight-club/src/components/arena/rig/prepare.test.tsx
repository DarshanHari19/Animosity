// Preparing a bout: nothing is solved before it is wanted, and the work can be done in small pieces.
import { describe, expect, it } from "vitest";
import traits from "../../../../../api-server/server/traits.json";
import { BEAT_MS } from "./clock";
import "./rigs";
import { layoutScene } from "./scene";
import { buildTimeline, FULL_BOUT, frameAt, preparedBeats, preparing } from "./timeline";
import type { Species } from "./types";

const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
const scene = () => layoutScene({ width: 358, height: 340 },
  { species: "Lion", mass: mass("Lion") }, { species: "Saltwater crocodile", mass: mass("Saltwater crocodile") });

describe("preparing a bout", () => {
  it("solves nothing until a frame is asked for, and then only as far as that beat", () => {
    const tl = buildTimeline(scene(), FULL_BOUT, 4);
    expect(tl.segments.map((s) => s.action)).toEqual(FULL_BOUT.map((s) => s.action));
    expect(tl.segments.every((s) => s.hitStop >= 0)).toBe(true);
    expect(preparedBeats(tl)).toBe(0);
    frameAt(tl, 10);
    expect(preparedBeats(tl)).toBe(1);
    frameAt(tl, 2 * BEAT_MS + 10);
    expect(preparedBeats(tl)).toBe(3);
  });

  it("can be done in many small steps, beat by beat, with the same result", () => {
    const whole = buildTimeline(scene(), FULL_BOUT, 4);
    const pieces = buildTimeline(scene(), FULL_BOUT, 4);
    let steps = 0;
    const seen = [0];
    for (const work = preparing(pieces); !work.next().done; steps++) {
      if (preparedBeats(pieces) !== seen.at(-1)) seen.push(preparedBeats(pieces));
    }
    expect(preparedBeats(pieces)).toBe(FULL_BOUT.length);
    expect(steps).toBeGreaterThanOrEqual(FULL_BOUT.length);
    expect(seen.length).toBeGreaterThan(3);
    for (let t = 0; t <= whole.total; t += 113) expect(frameAt(pieces, t), `at ${t}`).toEqual(frameAt(whole, t));
  });

  it("hands over to a frame asked for part way through, even from a beat not prepared yet, and goes on from there", () => {
    const whole = buildTimeline(scene(), FULL_BOUT, 4);
    const pieces = buildTimeline(scene(), FULL_BOUT, 4);
    const work = preparing(pieces);
    work.next();
    work.next();
    const asked = 4 * BEAT_MS + 10;
    // A beat takes two steps, so only the first is done by now; the fifth is not, and asking for it solves everything up to it.
    expect(preparedBeats(pieces)).toBe(1);
    expect(frameAt(pieces, asked)).toEqual(frameAt(whole, asked));
    expect(preparedBeats(pieces)).toBe(5);
    // The same work carries on from the sixth beat, two steps of it: nothing is solved twice, and what is left finishes.
    let left = 0;
    while (!work.next().done) left++;
    expect(left).toBeLessThanOrEqual(2);
    expect(preparedBeats(pieces)).toBe(FULL_BOUT.length);
    for (let t = 0; t <= whole.total; t += 257) expect(frameAt(pieces, t), `at ${t}`).toEqual(frameAt(whole, t));
  });
});
