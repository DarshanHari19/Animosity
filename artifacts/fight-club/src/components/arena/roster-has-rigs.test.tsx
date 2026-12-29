// The roster gate. A roster batch (animals added to traits.json) must not ship before its rigs are authored: an animal with no rig is
// a placeholder everywhere, which is handled and never crashes, but it is not a finished animal. This is the deliberate check that stops
// the batch: it fails, naming the animals, until each one has a rig in the registry and a row in the extent table.
// (An animal that really has no rig yet is tested with a fictional name, never with a roster name, so that this test can pass.)
import { describe, expect, it } from "vitest";
import traits from "../../../../api-server/server/traits.json";
import { hasRig } from "./rig/rigs/registry";
import { STILL_EXTENT } from "./still-fit";

const names = (traits as { name: string }[]).map((x) => x.name);

describe("roster gate: every animal in traits.json has a rig and an extent row", () => {
  it("has a rig in the registry (rig/rigs/registry.ts, rig/rigs/index.ts, and the Species union in rig/types.ts)", () => {
    expect(names.filter((name) => !hasRig(name)), "animals with no rig").toEqual([]);
  });

  it("has a row in the extent table (STILL_EXTENT in still-fit.ts), which sizes it on the picker, the VS screen and the posters", () => {
    expect(names.filter((name) => !Object.hasOwn(STILL_EXTENT, name)), "animals with no extent row").toEqual([]);
  });

  it("has no rig or extent row for an animal that is not in the roster", () => {
    expect(Object.keys(STILL_EXTENT).filter((name) => !names.includes(name)), "extent rows of no animal").toEqual([]);
  });
});
