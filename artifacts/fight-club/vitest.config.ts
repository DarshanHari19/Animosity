import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Tests with an ordinary time limit that solve hundreds of beats each.
const BOUTS = ["src/components/arena/rig/{bout,timeline}.test.tsx"];
// Every pair, floor and size through complete beats, a look every 33 ms. With RIG_DENSE=1 (pnpm test:rig-dense) the same files
// read every 11 ms from two starts.
const SWEEP = ["src/components/arena/rig/acceptance-*.test.tsx"];
// The exhaustive geometry checks on the rigged animals: minutes of processor time, run by pnpm test:rig-dense only.
const DENSE = ["src/components/arena/rig/{contact,contact-dense-*,framing-*,footing}.test.tsx"];
const dense = process.env.RIG_DENSE === "1";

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
    // The owner's laptop has no fan; see "Running tests" in CLAUDE.md.
    maxWorkers: 2,
    // Run in turn, so that neither the dense checks nor anything else starves a test with an ordinary time
    // limit of the processor.
    projects: dense
      ? [
        { extends: true, test: { name: "sweep", include: SWEEP, sequence: { groupOrder: 0 } } },
        { extends: true, test: { name: "dense", include: DENSE, sequence: { groupOrder: 1 } } },
      ]
      : [
        { extends: true, test: { name: "app", include: ["src/**/*.test.tsx"], exclude: [...BOUTS, ...SWEEP, ...DENSE], sequence: { groupOrder: 0 } } },
        { extends: true, test: { name: "bouts", include: BOUTS, maxWorkers: 2, sequence: { groupOrder: 1 } } },
        { extends: true, test: { name: "sweep", include: SWEEP, sequence: { groupOrder: 2 } } },
      ],
  },
});
