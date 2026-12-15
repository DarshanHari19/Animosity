import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Tests with an ordinary time limit that solve hundreds of beats each.
const BOUTS = ["src/components/arena/rig/{bout,timeline}.test.tsx"];
// The exhaustive geometry checks on the rigged animals: minutes of processor time between them.
const DENSE = ["src/components/arena/rig/{contact,contact-dense-*,framing-*,footing,acceptance-*}.test.tsx"];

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
    // Run in turn, so that neither the dense checks nor anything else starves a test with an ordinary time
    // limit of the processor.
    projects: [
      { extends: true, test: { name: "app", include: ["src/**/*.test.tsx"], exclude: [...BOUTS, ...DENSE], sequence: { groupOrder: 0 } } },
      { extends: true, test: { name: "bouts", include: BOUTS, maxWorkers: 2, sequence: { groupOrder: 1 } } },
      { extends: true, test: { name: "dense", include: DENSE, sequence: { groupOrder: 2 } } },
    ],
  },
});
