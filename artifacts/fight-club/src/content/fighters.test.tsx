import { describe, expect, it } from "vitest";
import traits from "../../../api-server/server/traits.json";
import { FIGHTER_CONTENT } from "./fighters";

const roster = new Map((traits as { name: string }[]).map((t) => [t.name, t]));
const digits = (s: string) => s.replace(/(\d),(\d)/g, "$1$2").match(/\d+(\.\d+)?/g) ?? [];

describe("fighter content", () => {
  it("keys every entry to a roster animal", () => {
    for (const name of Object.keys(FIGHTER_CONTENT)) expect(roster.has(name), name).toBe(true);
  });

  it("gives every myth a claim, a finding and a citation", () => {
    for (const [name, c] of Object.entries(FIGHTER_CONTENT)) if (c.myth) {
      expect(c.myth.claim.trim(), name).not.toBe("");
      expect(c.myth.finding.trim(), name).not.toBe("");
      expect(c.myth.citation, name).toMatch(/https?:\/\/|\(\d{4}\)/);
    }
  });

  it("uses only numbers from the animal's data or the myth's citation in findings", () => {
    for (const [name, c] of Object.entries(FIGHTER_CONTENT)) if (c.myth) {
      const allowed = new Set([...digits(JSON.stringify(roster.get(name))), ...digits(c.myth.citation)]);
      for (const n of digits(c.myth.finding)) expect(allowed.has(n), `${name}: ${n}`).toBe(true);
    }
  });

  it("has no percentages anywhere", () => {
    expect(JSON.stringify(FIGHTER_CONTENT)).not.toMatch(/%|percent/i);
  });

  it("keeps nicknames short", () => {
    for (const [name, c] of Object.entries(FIGHTER_CONTENT))
      if (c.nickname) expect(c.nickname.trim().split(/\s+/).length, name).toBeLessThanOrEqual(3);
  });

  it("has a sourced myth for the grizzly bear, and none yet for the tiger, rhinoceros or orca", () => {
    expect(FIGHTER_CONTENT["Grizzly bear"]?.myth?.claim).toMatch(/975 psi/);
    for (const name of ["Tiger", "Rhinoceros", "Orca"]) expect(FIGHTER_CONTENT[name]?.myth, name).toBeUndefined();
  });

  it("carries the two myths already published on How it works", () => {
    expect(FIGHTER_CONTENT["Lion"]?.myth?.claim).toMatch(/5,500 N/);
    expect(FIGHTER_CONTENT["Hippopotamus"]?.myth?.claim).toMatch(/1,800 psi/);
  });
});
