// A holder that throws its head a long way to reach a much smaller or larger partner takes its stance slowly (a cell's `slow`),
// so that no anchor of the head snaps: the Komodo dragon's snout against an orca, a rhinoceros' horn against the Komodo dragon.
import { describe, expect, it } from "vitest";
import { DESKTOP, PHONE, SEQUENCES, snapAudit } from "./acceptance";
import { cellFor } from "./holds";

describe("slow stance", () => {
  it("is declared by the variants that throw the head a long way", () => {
    expect(cellFor("lowhead", "long", 0.3).slow).toBe(true);
    expect(cellFor("long", "swimmer", 5).slow).toBe(true);
    expect(cellFor("lowhead", "long", 1).slow).toBeUndefined();
  });

  it("keeps the horn and the snout from snapping in the holds that need it", () => {
    for (const size of [PHONE, DESKTOP]) {
      const faults = [
        ...snapAudit(size, SEQUENCES.b!, ["sand", "shallows"], [["Rhinoceros", "Komodo dragon"], ["Komodo dragon", "Rhinoceros"], ["Hippopotamus", "Komodo dragon"]]),
        ...snapAudit(size, SEQUENCES.d!, ["ocean"], [["Orca", "Komodo dragon"], ["Komodo dragon", "Orca"]]),
      ];
      expect(faults).toEqual([]);
    }
  });
});
