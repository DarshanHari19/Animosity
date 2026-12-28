// The whole way through the app with every still's drawing broken: the picker, the VS screen and the bout all carry on, and the
// verdict is reached. (The route's own error page is the thing that must not appear.)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./home";
import { ErrorBoundary } from "@/components/error-boundary";
import { slug } from "@/components/arena/fighter-card";
import { forgetStills } from "@/components/arena/still-load";
import { animals, jsonResponse, responseFixture } from "../test/fixtures";

vi.mock("@/content/daily", () => ({
  DAILY_EPOCH: "2026-12-15",
  DAILY_BOUTS: [{ a: "Fixture only A", b: "Fixture only B", environment: "land", mode: "forced_fight" }],
}));
// Every still's drawing throws.
vi.mock("@/components/arena/rig/still-kit", async (original) => {
  const real = await original<typeof import("@/components/arena/rig/still-kit")>();
  return { ...real, RigFigure: () => { throw new Error("cannot draw"); } };
});

const BOUT_MS = 16500 + 16;
let clients: QueryClient[];

async function advance(ms = 0) {
  await act(async () => { await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });
  let left = ms;
  do {
    const step = Math.min(left, 250);
    await act(async () => { await vi.advanceTimersByTimeAsync(step); });
    left -= step;
  } while (left > 0);
}

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/");
  clients = [];
  forgetStills();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return jsonResponse(animals);
    if (input === "/api/fight" && init?.method === "POST") return jsonResponse(responseFixture());
    throw new Error(`Unexpected test request: ${String(input)} ${init?.method}`);
  }));
});
afterEach(() => { cleanup(); for (const client of clients) client.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("the app when no still can be drawn", () => {
  it("picks two fighters, calls the bout, rings the bell and reaches the verdict", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
    clients.push(client);
    // As the app mounts it: inside the route's error page, which must stay out of sight.
    render(<ErrorBoundary><QueryClientProvider client={client}><Home /></QueryClientProvider></ErrorBoundary>);
    await advance();
    await advance(6000);
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
    for (const [corner, name] of [["a", animals[0]!.name], ["b", animals[1]!.name]] as const) {
      fireEvent.click(screen.getByTestId(`slot-${corner}`));
      fireEvent.click(screen.getByTestId(`tile-${slug(name)}`));
    }
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "To the ring" }));
    await advance();
    await advance(6000);
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance(BOUT_MS);
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
  });
});
