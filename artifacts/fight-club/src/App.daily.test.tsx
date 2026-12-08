import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { animals, jsonResponse, responseFixture } from "./test/fixtures";

vi.mock("@/content/daily", () => ({
  DAILY_EPOCH: "2026-12-15",
  DAILY_BOUTS: [{ a: "Lion", b: "Grizzly bear", environment: "land", mode: "forced_fight" }],
}));

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

async function advance(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 15, 10));
  window.localStorage.clear();
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return jsonResponse(animals);
    if (input === "/api/fight" && init?.method === "POST") return jsonResponse(responseFixture());
    throw new Error(`Unexpected test request: ${String(input)} ${init?.method}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Daily routes", () => {
  it.each(["/daily", "/daily/0", "/daily/abc"])("%s opens the daily VS screen, not Not Found", async (path) => {
    window.history.replaceState(null, "", path);
    render(<App />);
    await advance();
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(screen.getByTestId("text-vs-daily")).toBeInTheDocument();
  });

  it("keeps the same page mounted when leaving a daily for the home path (no remount, no refetch)", async () => {
    window.history.replaceState(null, "", "/daily/0");
    render(<App />);
    await advance();
    fireEvent.click(screen.getByTestId("call-a"));
    fireEvent.click(screen.getByTestId("button-change"));
    await advance();
    expect(window.location.pathname).toBe("/");
    expect(screen.getByTestId("button-start")).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/animals")).toHaveLength(1);
    // The picker is the same instance: the daily's fighters are still in the corners.
    expect(screen.getByTestId("slot-name-a")).toHaveTextContent("Lion");
    expect(screen.getByTestId("slot-name-b")).toHaveTextContent("Grizzly bear");
  });
});
