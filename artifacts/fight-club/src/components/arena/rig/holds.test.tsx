// The authored holds: one cell for each pair of body types, never one for a single pair of animals.
import { describe, expect, it } from "vitest";
import { CELLS, cellFor, LOCKS, SIZE_SPLIT, VARIANTS } from "./holds";
import { RIGS, SPECIES } from "./rigs";
import type { Body } from "./types";

const BODIES: Body[] = ["quad", "long", "heavy", "swimmer", "upright", "bear", "lowhead"];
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

  it("gives every size variant the same: as many anchors as the holder grips with, each an anchor of every rig of the held's body type", () => {
    for (const [key, cell] of Object.entries(VARIANTS)) {
      const [pair, size] = key.split("/") as [string, string];
      expect(["larger", "smaller"], key).toContain(size);
      const [holder, held] = pair.split(">") as [Body, Body];
      expect(CELLS[pair], `${key} varies a cell that exists`).toBeDefined();
      for (const rig of rigsOf(holder)) expect(cell.on.length, `${key}: ${rig.species}`).toBe(rig.contacts.grapple.strike.length);
      for (const rig of rigsOf(held)) for (const name of cell.on) expect(rig.anchors[name], `${key}: ${rig.species} has no ${name}`).toBeDefined();
    }
  });

  it("authors a lock-up stance for every body type, and only against body types", () => {
    expect(Object.keys(LOCKS).sort()).toEqual([...BODIES].sort());
    for (const [body, lock] of Object.entries(LOCKS)) {
      for (const key of [...Object.keys(lock.vs ?? {}), ...Object.keys(lock.low ?? {}), ...Object.keys(lock.arm ?? {})]) expect(BODIES, `${body} against ${key}`).toContain(key.replace(/[/](smaller|larger)$/, ""));
    }
  });

  it("takes a variant at the size it asks for (`within`), else at the usual split, and the plain cell between", () => {
    for (const [key, cell] of Object.entries(VARIANTS)) {
      const [pair, size] = key.split("/") as [string, "larger" | "smaller"];
      const [holder, held] = pair.split(">") as [Body, Body];
      const edge = cell.within ?? (size === "larger" ? SIZE_SPLIT : 1 / SIZE_SPLIT);
      expect(cellFor(holder, held, edge), `${key} at its edge`).toBe(cell);
      expect(cellFor(holder, held, 1), `${key} at equal height`).toBe(CELLS[pair]);
      expect(cellFor(holder, held, size === "larger" ? edge * 0.99 : edge * 1.01), `${key} just inside the plain cell`).toBe(CELLS[pair]);
    }
    // The elephant on a Komodo dragon (a fifth of its height) is a variant; on a crocodile (0.29) it is not.
    expect(cellFor("heavy", "long", 0.19)).toBe(VARIANTS["heavy>long/smaller"]);
    expect(cellFor("heavy", "long", 0.29)).toBe(CELLS["heavy>long"]);
  });
});
