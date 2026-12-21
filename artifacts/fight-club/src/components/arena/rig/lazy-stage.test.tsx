// What a page pays for before a bout is on screen: the boundary must not drag the animation in with it.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { soloBout } from "./bout";
import { LazyRigStage } from "./lazy-stage";
import { createPlayhead } from "./playhead";
import { RIGS } from "./rigs/registry";

vi.mock("./rig.css", () => ({}));

const sources = import.meta.glob<string>("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

/** Every file of this folder that loading `entry` loads at once: type and dynamic imports cost nothing. */
function loadedBy(entry: string): string[] {
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, from] of sources[file]!.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;"]*?\sfrom\s+)?"(\.{1,2}\/[^"]+)"/gm)) {
      const parts = file.split("/").slice(0, -1);
      for (const part of from!.split("/")) {
        if (part === "..") parts.pop();
        else if (part !== ".") parts.push(part);
      }
      const base = parts.join("/");
      const found = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((candidate) => candidate in sources);
      if (found) walk(found);
    }
  };
  walk(entry);
  return [...seen].sort();
}

const ART = ["lion", "crocodile", "elephant", "orca"].map((name) => `./rigs/${name}.ts`);

describe("the lazy bout boundary", () => {
  it("loads no animal, clip, solver or stage with the page that mounts it", () => {
    const eager = loadedBy("./lazy-stage.tsx");
    expect(eager).toContain("./rigs/registry.ts");
    for (const heavy of [...ART, "./clips.ts", "./scene.ts", "./timeline.ts", "./grip.ts", "./rig-stage.tsx", "./playhead.ts", "./ink.ts"]) {
      expect(eager).not.toContain(heavy);
    }
    // Motion is gone (the clock is a requestAnimationFrame loop in playhead.ts, which is on the list above); the guard stays so
    // that it can't come back through the picker's chunks.
    for (const file of eager) expect(sources[file], file).not.toContain('from "framer-motion"');
  });

  it("keeps every animal's art and clips out of the stage itself, so each is fetched only when it fights", () => {
    const stage = loadedBy("./rig-stage.tsx");
    expect(stage).toContain("./clips.ts");
    for (const art of ART) expect(stage).not.toContain(art);
  });

  it("shows the fallback, then the stage once it has fetched just the two in the bout", async () => {
    expect(Object.keys(RIGS)).toEqual([]);
    render(<LazyRigStage red={{ name: "Lion", mass_kg: 188 }} blue={{ name: "Orca", mass_kg: 4860 }}
      bout={soloBout("bite", "red")} playhead={createPlayhead(1)} reducedMotion={false} fallback={<p>setting the ring</p>} />);
    expect(screen.getByText("setting the ring")).toBeTruthy();
    expect(await screen.findByTestId("rig-stage", undefined, { timeout: 15_000 })).toBeTruthy();
    expect(Object.keys(RIGS).sort()).toEqual(["Lion", "Orca"]);
  });
});
