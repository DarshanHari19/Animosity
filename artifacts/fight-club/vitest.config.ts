import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { MODES, PROJECTS } from "./src/test/projects.ts";

// Three ways to run, each a list of projects (src/test/projects.ts, checked by src/test/test-tiers.test.tsx):
// - pnpm test: the app and the rig's ordinary tests, none of the heavy ones.
// - RIG_SWEEP=1 (pnpm test:rig-sweep): the acceptance sweeps, every pair, floor and size, a look every 33 ms.
// - RIG_DENSE=1 (pnpm test:rig-dense): the same sweeps read every 11 ms from two starts, and the exhaustive geometry checks.
// The last two are heavy: they run on GitHub, split into shards (RIG_SHARD), and locally only narrowed (RIG_PAIRS). See CLAUDE.md.
const dense = process.env.RIG_DENSE === "1";
const sweep = process.env.RIG_SWEEP === "1";
if (dense && sweep) throw new Error("RIG_DENSE and RIG_SWEEP are two different runs: set one.");
const mode = dense ? MODES.dense : sweep ? MODES.sweep : MODES.default;

// Separate from the dev server config: no PORT or BASE_PATH.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
    dedupe: ["react", "react-dom"],
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    clearMocks: true,
    restoreMocks: true,
    // The owner's laptop has no fan; see "Running tests" in CLAUDE.md. Every project inherits it.
    maxWorkers: 2,
    // Run in turn, so that neither the dense checks nor anything else starves a test with an ordinary time
    // limit of the processor.
    projects: mode.map(({ project, order }) => {
      const def: { include: readonly string[]; exclude?: readonly string[]; environment: "jsdom" | "node" } = PROJECTS[project];
      return {
        extends: true,
        test: { name: project, include: [...def.include], exclude: def.exclude && [...def.exclude], environment: def.environment, sequence: { groupOrder: order } },
      };
    }),
  },
});
