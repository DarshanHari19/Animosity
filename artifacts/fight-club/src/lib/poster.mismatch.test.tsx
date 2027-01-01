// @vitest-environment node
// A poster build must never put a placeholder where a registered animal's rig belongs. The registry decides who has a rig; an animal it knows
// that the extent table (`STILL_EXTENT`) does not, or whose rig is not loaded, is a mistake in the roster work and fails the build.
import { describe, expect, it, vi } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import traits from "../../../api-server/server/traits.json";
import { figureDataUri } from "../../poster";
import { loadRigs } from "../components/arena/rig/rigs/registry";

vi.mock("../components/arena/still-fit", async (original) => {
  const real = await original<typeof import("../components/arena/still-fit")>();
  const { Lion: _missing, ...rest } = real.STILL_EXTENT;
  return { ...real, STILL_EXTENT: rest, stillSpecies: (a: { name: string }) => (Object.hasOwn(rest, a.name) ? (a.name as never) : null) };
});

const find = (name: string) => (traits as unknown as Animal[]).find((x) => x.name === name)!;

describe("a poster for an animal the registry has a rig for", () => {
  it("fails the build when the extent table has no row for it, instead of drawing a placeholder", async () => {
    await loadRigs(["Lion", "Tiger"]);
    expect(() => figureDataUri(find("Lion"), "right")).toThrow(/Lion.*STILL_EXTENT/);
  });

  it("still draws the others, and a genuinely rig-less animal gets the placeholder", async () => {
    await loadRigs(["Tiger"]);
    expect(Buffer.from(figureDataUri(find("Tiger"), "right").split(",")[1]!, "base64").toString()).toContain("<polygon");
    const svg = Buffer.from(figureDataUri({ ...find("Lion"), name: "Fictional okapi" }, "right").split(",")[1]!, "base64").toString();
    expect(svg).toContain('aria-label="Fictional okapi"');
    expect(svg).not.toContain("<polygon");
  });
});
