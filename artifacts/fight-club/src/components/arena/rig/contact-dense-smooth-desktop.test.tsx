// Contact between the frames anyone thought to check: movement on the desktop stage. No anchor may move more
// than 1% of the stage per 5 ms over one frame or two, outside the fast moments a clip declares for it.
import { describe, expect, it } from "vitest";
import { snapAudit } from "./acceptance";
import { SIZES } from "./contact-bouts";
import { FULL_BOUT } from "./timeline";

describe("contact between frames", { timeout: 300_000 }, () => {
  it("moves every anchor at most 1% of the stage per 5 ms, over one frame and over two", () => {
    const faults = snapAudit(SIZES[1]!, FULL_BOUT);
    expect([faults.length, ...faults.slice(0, 12)]).toEqual([0]);
  });
});
