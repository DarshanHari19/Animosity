// A claim on a bout with an animal that has no rig yet: there is nothing to fetch or measure, so it is refused cleanly, at once.
import { describe, expect, it } from "vitest";
import { claimBout, loadBout } from "./preload";
import type { Species } from "./types";

const okapi = "Fictional okapi" as Species;

describe("claiming a bout with an animal that has no rig yet", () => {
  it("rejects `ready` without fetching anything, for either corner", async () => {
    await expect(claimBout(["Lion", okapi], "sand").ready).rejects.toThrow(/no rig/i);
    await expect(claimBout([okapi, "Lion"], "ocean").ready).rejects.toThrow(/Fictional okapi/);
  });

  it("can be released, twice, and holds nothing", () => {
    const claim = claimBout([okapi, "Fictional tapir" as Species], "shallows");
    claim.ready.catch(() => {});
    expect(() => { claim.release(); claim.release(); }).not.toThrow();
  });

  it("makes `loadBout` reject the same way, not hang", async () => {
    await expect(loadBout([okapi, "Lion"], "sand")).rejects.toThrow(/no rig/i);
  });
});
