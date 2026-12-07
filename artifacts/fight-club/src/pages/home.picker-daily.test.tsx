import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./home";
import { DAILY_STORAGE_KEY } from "@/lib/daily-storage";
import { animals, deferred, jsonResponse, responseFixture } from "../test/fixtures";

vi.mock("@/content/daily", () => ({
  DAILY_EPOCH: "2026-12-15",
  DAILY_BOUTS: [
    { a: "Lion", b: "Grizzly bear", environment: "shallow_water", mode: "realistic" },
    { a: "Lion", b: "Hippopotamus", environment: "land", mode: "forced_fight" }, // not in the fixture roster
  ],
}));

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let animalReply: () => Promise<Response>;
let clients: QueryClient[];

async function advance(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
const setDay = (n: number) => vi.setSystemTime(new Date(2026, 11, 15 + n, 10));
function mountHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  return render(<QueryClientProvider client={client}><Home /></QueryClientProvider>);
}
const seed = (calls: Record<string, { n: number; call: string; result: string }>) =>
  window.localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ version: 1, calls }));

beforeEach(() => {
  vi.useFakeTimers();
  setDay(0);
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  clients = [];
  animalReply = async () => jsonResponse(animals);
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return animalReply();
    if (input === "/api/fight" && init?.method === "POST") return jsonResponse(responseFixture());
    throw new Error(`Unexpected test request: ${String(input)} ${init?.method}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  for (const client of clients) client.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Picker: Today's bout card", () => {
  it("shows today's matchup, floor and rules, with Make your call going to the daily", async () => {
    mountHome();
    await advance();
    const card = screen.getByTestId("card-daily");
    expect(card).toHaveTextContent("Today's bout");
    expect(screen.getByTestId("text-daily-bout")).toHaveTextContent("Lion vs Grizzly bear");
    expect(card).toHaveTextContent("Riverbank Shallows · In the wild");
    expect(card).not.toHaveTextContent(/favored|streak/i);
    fireEvent.click(screen.getByRole("button", { name: "Make your call" }));
    await advance();
    expect(window.location.pathname).toBe("/daily/0");
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(screen.getByTestId("text-vs-daily")).toHaveTextContent("Today's bout");
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
  });

  it("Back from a daily opened from the card returns to the picker", async () => {
    mountHome();
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Make your call" }));
    await advance();
    fireEvent.click(screen.getByTestId("button-change"));
    await advance(1); // jsdom queues history traversal as two nested zero-delay timers
    await advance(1);
    expect(screen.getByTestId("button-start")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("has no streak line for a first-time player", async () => {
    mountHome();
    await advance();
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
  });

  it("shows the current streak, including one that ended yesterday", async () => {
    seed({ "2026-12-15": { n: 0, call: "a", result: "right" }, "2026-12-16": { n: 1, call: "b", result: "wrong" } });
    setDay(2);
    mountHome();
    await advance();
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 2 days · 1 right call");
    expect(screen.getByRole("button", { name: "Make your call" })).toBeInTheDocument();
  });

  it("drops the streak line once a day is missed", async () => {
    seed({ "2026-12-15": { n: 0, call: "a", result: "right" } });
    setDay(3);
    mountHome();
    await advance();
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
  });

  it("offers to look at the bout again, not to call it again, once today is played", async () => {
    seed({ "2026-12-15": { n: 0, call: "a", result: "right" } });
    mountHome();
    await advance();
    expect(screen.queryByRole("button", { name: "Make your call" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See today's bout" })).toBeInTheDocument();
  });

  it("keeps the card (without a streak) when localStorage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    mountHome();
    await advance();
    expect(screen.getByTestId("card-daily")).toBeInTheDocument();
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
  });

  it("is hidden while animals load, and when the roster lacks today's fighters", async () => {
    const pending = deferred<Response>();
    animalReply = () => pending.promise;
    mountHome();
    expect(screen.queryByTestId("card-daily")).not.toBeInTheDocument();
    pending.resolve(jsonResponse(animals));
    await advance();
    expect(screen.getByTestId("card-daily")).toBeInTheDocument();
  });

  it("falls back to the picker, with no card, when the day's animals are missing from the roster", async () => {
    setDay(1);
    mountHome();
    await advance();
    expect(screen.queryByTestId("card-daily")).not.toBeInTheDocument();
    expect(screen.getByTestId("button-start")).toBeInTheDocument();
  });

  it("leaves the Phase 2 suggestion in place below the card", async () => {
    animalReply = async () => jsonResponse([...animals, { ...animals[0]!, name: "Hippopotamus" }]);
    mountHome();
    await advance();
    expect(screen.getByTestId("card-daily")).toBeInTheDocument();
    expect(screen.getByTestId("button-suggested")).toBeInTheDocument();
  });
});

describe("Picker: card refresh", () => {
  it("re-reads today's bout when the tab becomes visible again after midnight", async () => {
    animalReply = async () => jsonResponse([...animals, { ...animals[0]!, name: "Hippopotamus" }]);
    mountHome();
    await advance();
    expect(screen.getByTestId("text-daily-bout")).toHaveTextContent("Lion vs Grizzly bear");
    setDay(1);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByTestId("text-daily-bout")).toHaveTextContent("Lion vs Hippopotamus");
  });

  it("does not refresh while the tab is hidden", async () => {
    animalReply = async () => jsonResponse([...animals, { ...animals[0]!, name: "Hippopotamus" }]);
    mountHome();
    await advance();
    setDay(1);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByTestId("text-daily-bout")).toHaveTextContent("Lion vs Grizzly bear");
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("shows See today's bout only when today's record is for today's bout", async () => {
    seed({ "2026-12-15": { n: 5, call: "a", result: "right" } }); // an old epoch's bout
    mountHome();
    await advance();
    expect(screen.getByRole("button", { name: "Make your call" })).toBeInTheDocument();
  });
});

describe("Picker: header link", () => {
  it("links Today's bout to /daily and opens the daily VS in the app", async () => {
    mountHome();
    await advance();
    const link = screen.getByTestId("link-daily");
    expect(link).toHaveTextContent("Today's bout");
    expect(link).toHaveAttribute("href", "/daily");
    fireEvent.click(link);
    await advance();
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/daily/0");
  });

  it("is present even while animals are loading", async () => {
    animalReply = () => new Promise<Response>(() => undefined);
    mountHome();
    expect(screen.getByTestId("link-daily")).toBeInTheDocument();
  });
});
