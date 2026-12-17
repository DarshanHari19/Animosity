// A fighter that turns about and runs from its back wall in deep water swings its head end into the wall as it turns; the stage keeps
// the body inside, so the body is pushed forward by as much as the head swings back. The turn has to take long enough that this push,
// and the thigh with it, never moves faster than the stage allows: the gorilla, driven off by a Komodo dragon.
import { describe, expect, it } from "vitest";
import { PHONE, SEQUENCES, snapAudit } from "./acceptance";
import { BEAT_MS } from "./clock";
import { mass } from "./contact-bouts";
import { layoutScene } from "./scene";
import { buildTimeline, frameAt } from "./timeline";

describe("a fighter turning about against its back wall afloat", () => {
  it("is not pushed forward faster than the stage allows (a gorilla driven off by a Komodo dragon, deep water, phone)", () => {
    expect([
      ...snapAudit(PHONE, SEQUENCES.d!, ["ocean"], [["Gorilla", "Komodo dragon"]]),
      ...snapAudit(PHONE, SEQUENCES.c!, ["ocean"], [["Komodo dragon", "Gorilla"]]),
    ]).toEqual([]);
  });

  it("moves its body no more than 4.5 px between two frames 11 ms apart while it turns", () => {
    // Before the turn was spread over 220 ms the body moved 5.5 px every 11 ms, 30 px in 55 ms, from 1155 ms.
    const scene = layoutScene(PHONE, { species: "Gorilla", mass: mass("Gorilla") }, { species: "Komodo dragon", mass: mass("Komodo dragon") }, "ocean");
    const tl = buildTimeline(scene, SEQUENCES.d!, 4);
    let worst = 0, last: number | null = null;
    for (let wall = 1000; wall <= 1400; wall += 11) {
      const dx = frameAt(tl, 5 * BEAT_MS + wall).fighters.red.dx;
      if (last !== null) worst = Math.max(worst, Math.abs(dx - last));
      last = dx;
    }
    expect(worst).toBeLessThan(4.5);
  });
});
