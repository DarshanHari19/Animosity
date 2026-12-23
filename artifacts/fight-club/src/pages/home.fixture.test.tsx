// `?fixture=bout` is for the screenshots, which forbid every write: in development the fight is answered in the page, and in a
// production build the parameter does nothing at all.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { animals, jsonResponse } from "../test/fixtures";

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");

async function advance(ms = 0) {
  await act(async () => { await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });
  for (let left = ms; left > 0; left -= 250) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 250)); });
}

async function openHome(search: string) {
  window.history.replaceState(null, "", `/${search}`);
  const { default: Home } = await import("./home");
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><Home /></QueryClientProvider>);
  await advance();
  fireEvent.click(screen.getByTestId("slot-a"));
  fireEvent.click(screen.getByTestId("tile-lion"));
  fireEvent.click(screen.getByTestId("slot-b"));
  fireEvent.click(screen.getByTestId("tile-grizzly-bear"));
  fireEvent.click(screen.getByRole("button", { name: "To the ring" }));
  await advance();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return jsonResponse(animals);
    return jsonResponse({ error: "Unexpected" }, 500);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.devFixture;
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});

describe("?fixture=bout", () => {
  it("plays a canned bout to its verdict in development without sending a single write", async () => {
    await openHome("?fixture=bout");
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    expect(screen.getByTestId("rig-stage")).toBeInTheDocument();
    expect(screen.getByTestId("text-beat").textContent).toMatch(/^Fixture/);
    await advance(8 * 3000 + 1500 + 100);
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("marks the page while it is answering, so a run that needs it can tell it is on", async () => {
    await openHome("?fixture=bout");
    expect(document.documentElement.dataset.devFixture).toBe("bout");
  });

  it("is ignored by a production build, which asks the API as it always did", async () => {
    vi.stubEnv("DEV", false);
    await openHome("?fixture=bout");
    expect(posts()).toHaveLength(1);
    expect(String(posts()[0]![0])).toBe("/api/fight");
    expect(document.documentElement.dataset.devFixture).toBeUndefined();
  });

  it("is not there without the parameter", async () => {
    await openHome("");
    expect(posts()).toHaveLength(1);
    expect(document.documentElement.dataset.devFixture).toBeUndefined();
  });
});
