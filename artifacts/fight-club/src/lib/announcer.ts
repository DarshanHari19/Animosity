import { formatNumber } from "./arena";

/**
 * Ring-announcer lines. Pure templates over the animal's own data (docs/VOICE.md): framing only,
 * no reasons, no percentages, no number that isn't in the data. A missing or non-positive mass
 * (or one that would round to "0") gets a line without a weight.
 */
export function cornerLine(side: "red" | "blue", animal: { name: string; mass_kg: number }): string {
  const corner = `In the ${side} corner,`;
  const kg = Number.isFinite(animal.mass_kg) && animal.mass_kg > 0 ? formatNumber(animal.mass_kg) : "0";
  return kg === "0"
    ? `${corner} the ${animal.name}!`
    : `${corner} weighing in at ${kg} kg, the ${animal.name}!`;
}
