// An animal that has no rig yet (a roster batch before its rigs are authored) is a case the registry handles, not one it throws on.
import { describe, expect, it } from "vitest";
import { hasRig, loadRigs, RIGS, SPECIES } from "./registry";

describe("the registry and an animal with no rig yet", () => {
  it("knows which animals have a rig, by name", () => {
    for (const name of SPECIES) expect(hasRig(name), name).toBe(true);
    for (const name of ["Fictional okapi", "Fictional quokka", "Fictional tapir", "Fictional lemur", "", "constructor", "__proto__", "toString"]) {
      expect(hasRig(name), name).toBe(false);
    }
  });

  it("loads the animals that have a rig and passes over the ones that haven't, without throwing", async () => {
    await expect(loadRigs(["Lion", "Fictional okapi" as never])).resolves.toBeUndefined();
    expect(RIGS.Lion?.body).toBeDefined();
    expect(Object.hasOwn(RIGS, "Fictional okapi")).toBe(false);
  });

  it("resolves for a list of animals none of which has a rig, and for names that are inherited object keys", async () => {
    await expect(loadRigs(["Fictional tapir" as never, "Fictional lemur" as never])).resolves.toBeUndefined();
    await expect(loadRigs(["constructor" as never, "__proto__" as never])).resolves.toBeUndefined();
    expect(Object.keys(RIGS)).not.toContain("Fictional tapir");
  });
});
