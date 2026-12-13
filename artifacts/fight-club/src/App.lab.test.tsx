import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/arena/rig/lab", () => ({ default: () => <p>rig lab here</p> }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

async function openLab() {
  vi.resetModules();
  const { default: App } = await import("./App");
  window.history.replaceState(null, "", "/lab");
  render(<App />);
}

describe("the /lab route", () => {
  it("opens the rig lab in development", async () => {
    await openLab();
    expect(await screen.findByText("rig lab here")).toBeTruthy();
  });

  it("does not exist in a production build", async () => {
    vi.stubEnv("DEV", false);
    await openLab();
    expect(await screen.findByText(/404|not found/i)).toBeTruthy();
    expect(screen.queryByText("rig lab here")).toBeNull();
  });
});
