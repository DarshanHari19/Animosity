// The authored holds: one cell for each pair of body types, never one for a single pair of animals.
import { describe, expect, it } from "vitest";
import { CELLS, LOCKS } from "./holds";
import { RIGS, SPECIES } from "./rigs";
import type { Body } from "./types";

const BODIES: Body[] = ["quad", "long", "heavy", "swimmer", "upright", "bear"];
const rigsOf = (body: Body) => SPECIES.map((name) => RIGS[name]).filter((rig) => rig.body === body);

describe("the authored holds", () => {
  it("has a cell for every ordered pair of body types, and no other", () => {
    expect(Object.keys(CELLS).sort()).toEqual(BODIES.flatMap((a) => BODIES.map((b) => `${a}>${b}`)).sort());
  });

  it("gives every rig a body type, and every body type a rig", () => {
    for (const body of BODIES) expect(rigsOf(body).length, body).toBeGreaterThan(0);
    for (const name of SPECIES) expect(BODIES, name).toContain(RIGS[name].body);
  });

  it("grips with exactly as many anchors as the holder grips with, each an anchor of every rig of the held's body type", () => {
    for (const [key, cell] of Object.entries(CELLS)) {
      const [holder, held] = key.split(">") as [Body, Body];
      for (const rig of rigsOf(holder)) expect(cell.on.length, `${key}: ${rig.species}`).toBe(rig.contacts.grapple.strike.length);
      for (const rig of rigsOf(held)) for (const name of cell.on) expect(rig.anchors[name], `${key}: ${rig.species} ${name}`).toBeDefined();
    }
  });

  it("authors a lock-up stance for every body type, and only against body types", () => {
    expect(Object.keys(LOCKS).sort()).toEqual([...BODIES].sort());
    for (const [body, lock] of Object.entries(LOCKS)) {
      for (const key of [...Object.keys(lock.vs ?? {}), ...Object.keys(lock.low ?? {})]) expect(BODIES, `${body} against ${key}`).toContain(key);
    }
  });
});
