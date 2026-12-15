// The authored holds: one cell for each pair of body types, never one for a single pair of animals.
import { describe, expect, it } from "vitest";
import { CELLS, cellFor, fitOf } from "./holds";
import { RIGS, SPECIES } from "./rigs";
import type { Body } from "./types";

const BODIES: Body[] = ["quad", "long", "heavy", "swimmer", "upright"];
const rigsOf = (body: Body) => SPECIES.map((name) => RIGS[name]).filter((rig) => rig.body === body);

describe("the authored holds", () => {
  it("has a cell for every ordered pair of body types, and no other base cell", () => {
    const base = Object.keys(CELLS).filter((key) => !key.includes("/")).sort();
    expect(base).toEqual(BODIES.flatMap((a) => BODIES.map((b) => `${a}>${b}`)).sort());
  });

  it("gives every rig a body type, and every body type a rig", () => {
    for (const body of BODIES) expect(rigsOf(body).length, body).toBeGreaterThan(0);
    for (const name of SPECIES) expect(BODIES, name).toContain(RIGS[name].body);
  });

  it("grips with exactly as many anchors as the holder grips with, each an anchor of every rig of the held's body type", () => {
    for (const [key, cell] of Object.entries(CELLS)) {
      const [holder, held] = key.split("/")[0]!.split(">") as [Body, Body];
      for (const rig of rigsOf(holder)) expect(cell.on.length, `${key}: ${rig.species}`).toBe(rig.contacts.grapple.strike.length);
      for (const rig of rigsOf(held)) for (const name of cell.on) expect(rig.anchors[name], `${key}: ${rig.species} ${name}`).toBeDefined();
    }
  });

  it("chooses a size variant only where one is authored", () => {
    expect(fitOf(0.4, 1)).toBe("smaller");
    expect(fitOf(1, 1)).toBe("similar");
    expect(fitOf(2, 1)).toBe("larger");
    expect(cellFor("swimmer", "swimmer", "smaller")).toBe(CELLS["swimmer>swimmer/smaller"]);
    expect(cellFor("swimmer", "swimmer", "larger")).toBe(CELLS["swimmer>swimmer"]);
    expect(cellFor("quad", "heavy", "smaller")).toBe(CELLS["quad>heavy"]);
  });
});
