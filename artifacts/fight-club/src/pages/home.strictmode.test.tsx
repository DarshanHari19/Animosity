// React.StrictMode mounts a page's effects, cleans them up and mounts them again. A page that opens straight to a bout (a shared link,
// a daily) must survive that with its one paid POST /api/fight answered and shown, and never sent twice.
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetAnimalsQueryKey } from "@workspace/api-client-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./home";
import { animals, jsonResponse, responseFixture } from "../test/fixtures";

// A small, known schedule, as in home.daily.test.tsx. Day 0 is 2026-12-15.
vi.mock("@/content/daily", () => ({
  DAILY_EPOCH: "2026-12-15",
  DAILY_BOUTS: [{ a: "Lion", b: "Grizzly bear", environment: "land", mode: "forced_fight", blurb: "Fixture blurb." }],
}));

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let clients: QueryClient[];

/** Five 3 s beats and the 1.5 s hold, plus a frame. A bout that no VS screen preloaded starts its clock a little later, so allow double. */
const BOUT_MS = 16500 + 16;
const SHARED = "/?a=Lion&b=Grizzly%20bear&environment=land&mode=forced_fight";

async function advance(ms = 0) {
  await act(async () => { await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });
  let left = ms;
  do {
    const step = Math.min(left, 250);
    await act(async () => { await vi.advanceTimersByTimeAsync(step); });
    left -= step;
  } while (left > 0);
}

/** Lets the bout play, a second at a time, until the verdict is up. It gives up after twice the bout's length, and the test then fails on what is on screen. */
async function untilVerdict() {
  for (let ms = 0; ms < 2 * BOUT_MS && !screen.queryByTestId("stage-verdict"); ms += 1000) await advance(1000);
}

const fightBodies = () => fetchMock.mock.calls.filter(([url]) => url === "/api/fight").map(([, init]) => JSON.parse(init!.body as string));

/** `cached`: the roster is already in the query cache when the page mounts, as it is when the visitor arrives from another page of the app. */
function mountHome({ cached }: { cached: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  if (cached) client.setQueryData(getGetAnimalsQueryKey(), animals);
  clients.push(client);
  return render(<StrictMode><QueryClientProvider client={client}><Home /></QueryClientProvider></StrictMode>);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 15, 10));
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  clients = [];
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return jsonResponse(animals);
    if (input === "/api/fight" && init?.method === "POST") return jsonResponse(responseFixture({ kind: "favored", animal: "Lion" }));
    throw new Error(`Unexpected test request: ${String(input)} ${init?.method}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  for (const client of clients) client.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe.each([{ cached: true }, { cached: false }])("under StrictMode, roster cached: $cached", ({ cached }) => {
  it("a shared link straight to a bout sends one fight and plays its response to the verdict", async () => {
    window.history.replaceState(null, "", SHARED);
    mountHome({ cached });
    await advance();
    expect(fightBodies()).toEqual([{ animalA: "Lion", animalB: "Grizzly bear", environment: "land", mode: "forced_fight", encounter: "face_off" }]);
    expect(screen.getByTestId("stage-bout")).toBeInTheDocument();
    await untilVerdict();
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    expect(fightBodies()).toHaveLength(1);
  });

  it("a daily opens on the VS screen with one fight, and ringing the bell plays its response to the verdict", async () => {
    window.history.replaceState(null, "", "/daily/0");
    mountHome({ cached });
    await advance();
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(fightBodies()).toEqual([{ animalA: "Lion", animalB: "Grizzly bear", environment: "land", mode: "forced_fight", encounter: "face_off" }]);
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await untilVerdict();
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    expect(fightBodies()).toHaveLength(1);
  });
});
