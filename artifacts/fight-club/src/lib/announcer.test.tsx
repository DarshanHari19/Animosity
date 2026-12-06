import { describe, expect, it } from "vitest";
import { cornerLine } from "./announcer";

describe("cornerLine", () => {
  it("announces the red corner with the formatted mass", () => {
    // A non-breaking space keeps "1,354 kg" from wrapping between number and unit.
    expect(cornerLine("red", { name: "Hippopotamus", mass_kg: 1354 })).toBe("In the red corner, weighing in at 1,354 kg, the Hippopotamus!");
  });
  it("announces the blue corner", () => {
    expect(cornerLine("blue", { name: "Lion", mass_kg: 188 })).toBe("In the blue corner, weighing in at 188 kg, the Lion!");
  });
  it.each([0, -5, NaN, Infinity, 0.2])("never renders %s as a number", (mass) => {
    const line = cornerLine("blue", { name: "Lion", mass_kg: mass });
    expect(line).toBe("In the blue corner, the Lion!");
    expect(line).not.toMatch(/\d|kg|NaN|Infinity/);
  });
  it("pins a tiny mass that rounds to zero to the no-weight line", () => {
    expect(cornerLine("red", { name: "Lion", mass_kg: 0.0004 })).toBe("In the red corner, the Lion!");
  });
  it("uses no percentages and only digits from the mass", () => {
    const line = cornerLine("red", { name: "African bush elephant", mass_kg: 6000 });
    expect(line).not.toContain("%");
    expect(line.replace(/\D/g, "")).toBe("6000");
  });
});
