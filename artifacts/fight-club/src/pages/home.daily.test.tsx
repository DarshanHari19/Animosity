import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./home";
import { DAILY_STORAGE_KEY } from "@/lib/daily-storage";
import { animals, jsonResponse, responseFixture } from "../test/fixtures";
import { claimBout } from "@/components/arena/rig/lazy-stage";

// The real stage loader, watched.
vi.mock("@/components/arena/rig/lazy-stage", async (original) => {
  const real = await original<typeof import("@/components/arena/rig/lazy-stage")>();
  return { ...real, claimBout: vi.fn(real.claimBout) };
});

// A small, known schedule so these tests do not depend on the curated list. Day 0 is 2026-12-15.
vi.mock("@/content/daily", () => ({
  DAILY_EPOCH: "2026-12-15",
  DAILY_BOUTS: [
    { a: "Lion", b: "Grizzly bear", environment: "land", mode: "forced_fight", blurb: "Fixture blurb." },
    { a: "Grizzly bear", b: "Lion", environment: "shallow_water", mode: "realistic" },
    { a: "Lion", b: "Grizzly bear", environment: "deep_water", mode: "forced_fight" },
  ],
}));

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let fightReply: () => Promise<Response>;
let clients: QueryClient[];

/** Five 3 s beats and the 1.5 s hold, plus the one 16 ms frame the verdict is delivered on. */
const BOUT_MS = 16500 + 16;

async function advance(ms = 0) {
  // The rig stage and its two animals are fetched on demand, and fake timers can't advance an import: let those land, and let
  // React mount what they bring, before any time passes. The stage then starts the clock at once, as it does in a browser.
  await act(async () => { await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(0); });
  let left = ms;
  do {
    const step = Math.min(left, 250); // divides the 750 ms phase and 1500 ms hold
    await act(async () => { await vi.advanceTimersByTimeAsync(step); });
    left -= step;
  } while (left > 0);
}

const setDay = (n: number, hour = 10) => vi.setSystemTime(new Date(2026, 11, 15 + n, hour));
const openAt = (path: string) => window.history.replaceState(null, "", path);
const stored = () => window.localStorage.getItem(DAILY_STORAGE_KEY);
const fightBodies = () => fetchMock.mock.calls.filter(([url]) => url === "/api/fight").map(([, init]) => JSON.parse(init!.body as string));

function mountHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  return render(<QueryClientProvider client={client}><Home /></QueryClientProvider>);
}

async function openDaily(day: number, path = `/daily/${day}`) {
  setDay(day);
  openAt(path);
  const view = mountHome();
  await advance();
  return view;
}

const ring = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
  await advance(BOUT_MS);
};

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  openAt("/");
  clients = [];
  fightReply = async () => jsonResponse(responseFixture({ kind: "favored", animal: "Lion" }));
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return jsonResponse(animals);
    if (input === "/api/fight" && init?.method === "POST") return fightReply();
    throw new Error(`Unexpected test request: ${String(input)} ${init?.method}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  for (const client of clients) client.clear();
  window.localStorage.clear();
  openAt("/");
});

describe("Daily entry: VS first, never the verdict", () => {
  it("opens on the VS screen with the day's matchup, floor, rules and blurb, and no verdict anywhere", async () => {
    await openDaily(0);
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(screen.getByTestId("text-vs-daily")).toHaveTextContent("Today's bout");
    expect(screen.getByTestId("text-vs-name-red")).toHaveTextContent("Lion");
    expect(screen.getByTestId("text-vs-name-blue")).toHaveTextContent("Grizzly bear");
    expect(screen.getByTestId("text-vs-context").textContent).toBe("Open Savannah · Arena rules · No retreat");
    expect(screen.getByTestId("text-vs-blurb")).toHaveTextContent("Fixture blurb.");
    expect(screen.getByRole("button", { name: "Ring the bell" })).toBeInTheDocument();
    // Even with the response long since back, nothing reveals it before the player rings.
    await advance(30000);
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(screen.queryByTestId("text-outcome")).not.toBeInTheDocument();
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-kicker")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Lion favored|judges' card|too close to call\./i);
  });

  it("fetches the day's two animals and the stage while the VS screen shows", async () => {
    await openDaily(0);
    expect(claimBout).toHaveBeenCalledTimes(1);
    expect(claimBout).toHaveBeenCalledWith(["Lion", "Grizzly bear"], "sand");
  });

  it("sends the fight POST once, with the entry's pair, floor and rules, and nothing else", async () => {
    await openDaily(1);
    expect(fightBodies()).toEqual([{ animalA: "Grizzly bear", animalB: "Lion", environment: "shallow_water", mode: "realistic", encounter: "face_off" }]);
    await ring();
    expect(fightBodies()).toHaveLength(1);
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual(["/api/animals", "/api/fight"]);
  });

  it("labels an older daily as a daily bout, not today's", async () => {
    setDay(2);
    openAt("/daily/1");
    mountHome();
    await advance();
    expect(screen.getByTestId("text-vs-daily")).toHaveTextContent("Daily bout");
    expect(screen.getByTestId("text-vs-daily")).not.toHaveTextContent("Today's");
  });

  it("wraps the list: day 4 shows entry 1", async () => {
    await openDaily(4);
    expect(screen.getByTestId("text-vs-name-red")).toHaveTextContent("Grizzly bear");
  });

  it.each(["/daily", "/daily/abc", "/daily/-1", "/daily/1.5", "/daily/", "/daily/1e2"])("resolves %s to today's daily and fixes the URL", async (path) => {
    await openDaily(2, path);
    expect(window.location.pathname).toBe("/daily/2");
    expect(screen.getByTestId("text-vs-context").textContent).toBe("Open Ocean · Arena rules · No retreat");
    expect(screen.getByTestId("text-vs-daily")).toHaveTextContent("Today's bout");
  });

  it("ignores stray query parameters on a daily URL", async () => {
    await openDaily(0, "/daily/0?a=Grizzly+bear&b=Lion&environment=deep_water&mode=realistic");
    expect(screen.getByTestId("text-vs-name-red")).toHaveTextContent("Lion");
    expect(window.location.search).toBe("");
  });

  it("keeps normal shared links auto-starting the bout, with no daily label and no storage", async () => {
    setDay(0);
    openAt("/?a=Lion&b=Grizzly+bear&environment=land&mode=forced_fight");
    mountHome();
    await advance();
    expect(screen.queryByTestId("stage-vs")).not.toBeInTheDocument();
    expect(screen.getByTestId("stage-bout")).toBeInTheDocument();
    expect(screen.queryByTestId("text-vs-daily")).not.toBeInTheDocument();
    expect(stored()).toBeNull();
  });
});

describe("Daily call, record and streak", () => {
  it("shows the call and a quiet streak line after a right call, and records raw data", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Lion favored");
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Lion");
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 1 day · 1 right call");
    expect(JSON.parse(stored()!)).toEqual({ version: 1, calls: { "2026-12-15": { n: 0, call: "a", result: "right" } } });
  });

  it("counts a wrong call toward the streak but not the right count", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-b"));
    await ring();
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Grizzly bear");
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 1 day · 0 right calls");
    expect(JSON.parse(stored()!).calls["2026-12-15"]).toEqual({ n: 0, call: "b", result: "wrong" });
  });

  it("scores Too close to call as right only on an even outcome", async () => {
    fightReply = async () => jsonResponse(responseFixture({ kind: "even" }));
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-even"));
    await ring();
    expect(JSON.parse(stored()!).calls["2026-12-15"]).toEqual({ n: 0, call: "even", result: "right" });
  });

  it("records nothing and shows no streak copy when the player skips", async () => {
    await openDaily(0);
    await ring();
    expect(screen.getByTestId("text-outcome")).toBeInTheDocument();
    expect(screen.queryByTestId("text-your-call")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
    expect(stored()).toBeNull();
  });

  it("extends across days, and a skipped day does not extend it", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 1 day · 1 right call");
    cleanupMount();
    await openDaily(1);
    fireEvent.click(screen.getByTestId("call-a")); // Grizzly bear; engine says Lion
    await ring();
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 2 days · 1 right call");
    cleanupMount();
    await openDaily(2); // skipped
    await ring();
    expect(screen.queryByTestId("text-daily-streak")).toBeInTheDocument(); // yesterday's streak still stands, quietly
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 2 days · 1 right call");
    expect(Object.keys(JSON.parse(stored()!).calls)).toEqual(["2026-12-15", "2026-12-16"]);
    cleanupMount();
    await openDaily(4); // day 3 was missed: the streak is gone, the lifetime count stays
    fireEvent.click(screen.getByTestId("call-a")); // Grizzly bear (entry 1); engine says Lion
    await ring();
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 1 day · 1 right call");
  });

  it("locks the first call: revisiting shows it, disables the buttons, and never re-records", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    const before = stored();
    cleanupMount();
    await openDaily(0);
    expect(screen.getByTestId("call-a")).toHaveAttribute("aria-pressed", "true");
    for (const c of ["a", "even", "b"]) expect(screen.getByTestId(`call-${c}`)).toBeDisabled();
    expect(screen.getByTestId("text-vs-call-locked")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("call-b"));
    expect(screen.getByTestId("call-a")).toHaveAttribute("aria-pressed", "true");
    await ring();
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Lion");
    expect(stored()).toBe(before);
  });

  it("shows the recorded call even if another tab recorded a different one meanwhile", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-b"));
    window.localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ version: 1, calls: { "2026-12-15": { n: 0, call: "a", result: "right" } } }));
    await ring();
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Lion");
    expect(JSON.parse(stored()!).calls["2026-12-15"].call).toBe("a");
  });

  it("lets a player who skipped earlier today still call on a revisit", async () => {
    await openDaily(0);
    await ring();
    cleanupMount();
    await openDaily(0);
    expect(screen.getByTestId("call-a")).toBeEnabled();
    expect(screen.queryByTestId("text-vs-call-locked")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(JSON.parse(stored()!).calls["2026-12-15"].result).toBe("right");
  });

  it("scores an older daily on the verdict but records nothing", async () => {
    setDay(2);
    openAt("/daily/0");
    mountHome();
    await advance();
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Lion");
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
    expect(stored()).toBeNull();
  });

  it("records nothing for a gated outcome, and the call is not scored", async () => {
    fightReply = async () => jsonResponse(responseFixture({ kind: "no_contest", reason: "fixture" } as never));
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance(BOUT_MS);
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("isn't scored");
    expect(stored()).toBeNull();
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
  });

  it("keeps working when localStorage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Lion favored");
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Lion");
  });

  it("starts clean from corrupt storage", async () => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, "{oops");
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 1 day · 1 right call");
  });

  it("copies the spoiler-free daily share page, not a fight link, when sharing a daily verdict", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await openDaily(0);
    await ring();
    fireEvent.click(screen.getByTestId("button-share"));
    await advance();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/share/daily-0.html?n=0`);
  });
});

describe("Dates, midnight and clamping", () => {
  it("records under the date the daily was entered when the verdict lands after midnight, and the streak counts it", async () => {
    vi.setSystemTime(new Date(2026, 11, 15, 23, 58));
    openAt("/daily/0");
    mountHome();
    await advance();
    fireEvent.click(screen.getByTestId("call-a"));
    vi.setSystemTime(new Date(2026, 11, 16, 0, 1));
    await ring();
    expect(screen.getByTestId("text-outcome")).toBeInTheDocument();
    expect(JSON.parse(stored()!).calls).toEqual({ "2026-12-15": { n: 0, call: "a", result: "right" } });
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 1 day · 1 right call");
  });

  it("records two different pre-epoch days independently, even though both are day 0", async () => {
    vi.setSystemTime(new Date(2026, 11, 6, 10));
    openAt("/daily");
    mountHome();
    await advance();
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    cleanupMount();
    vi.setSystemTime(new Date(2026, 11, 7, 10));
    openAt("/daily");
    mountHome();
    await advance();
    expect(screen.getByTestId("call-a")).toBeEnabled(); // yesterday's call does not lock today's
    fireEvent.click(screen.getByTestId("call-b"));
    await ring();
    expect(JSON.parse(stored()!).calls).toEqual({
      "2026-12-06": { n: 0, call: "a", result: "right" },
      "2026-12-07": { n: 0, call: "b", result: "wrong" },
    });
    expect(screen.getByTestId("text-daily-streak").textContent).toBe("Streak: 2 days · 1 right call");
  });

  it("does not lock today's bout with an old call when the epoch has moved", async () => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ version: 1, calls: { "2026-12-15": { n: 5, call: "b", result: "wrong" } } }));
    await openDaily(0);
    expect(screen.getByTestId("call-a")).toBeEnabled();
    expect(screen.queryByTestId("text-vs-call-locked")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(JSON.parse(stored()!).calls["2026-12-15"]).toEqual({ n: 0, call: "a", result: "right" });
  });

  it("never overwrites a blob of another version, and the daily still plays", async () => {
    const foreign = JSON.stringify({ version: 2, calls: { later: "format" } });
    window.localStorage.setItem(DAILY_STORAGE_KEY, foreign);
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Lion");
    expect(stored()).toBe(foreign);
  });

  it("shows the call locked when Back returns to the VS screen after recording", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    for (let i = 0; i < 2; i++) {
      window.history.back();
      await advance(1);
      await advance(1);
    }
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(screen.getByTestId("text-vs-call-locked")).toBeInTheDocument();
    expect(screen.getByTestId("call-a")).toBeDisabled();
    expect(screen.getByTestId("call-a")).toHaveAttribute("aria-pressed", "true");
  });

  it("clamps a future day to today's, replacing the URL", async () => {
    await openDaily(2, "/daily/5");
    expect(window.location.pathname).toBe("/daily/2");
    expect(screen.getByTestId("text-vs-context").textContent).toBe("Open Ocean · Arena rules · No retreat");
    expect(screen.getByTestId("text-vs-daily")).toHaveTextContent("Today's bout");
  });

  it("clamps any day before the epoch to day 0", async () => {
    await openDaily(-3, "/daily/4");
    expect(window.location.pathname).toBe("/daily/0");
  });

  it("keeps past days playable but never recorded", async () => {
    await openDaily(2, "/daily/1");
    expect(window.location.pathname).toBe("/daily/1");
    expect(screen.getByTestId("text-vs-daily")).toHaveTextContent("Daily bout");
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(stored()).toBeNull();
  });
});

describe("Leaving a daily", () => {
  it("Change fighters goes to the picker at the home URL, and a normal bout then touches no storage", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("button-change"));
    await advance();
    expect(window.location.pathname).toBe("/");
    expect(screen.getByTestId("button-start")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("slot-a"));
    fireEvent.click(screen.getByTestId("tile-lion"));
    fireEvent.click(screen.getByTestId("slot-b"));
    fireEvent.click(screen.getByTestId("tile-grizzly-bear"));
    fireEvent.click(screen.getByRole("button", { name: "To the ring" }));
    await advance();
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    expect(screen.getByTestId("text-your-call")).toHaveTextContent("Your call: Lion");
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
    expect(stored()).toBeNull();
  });

  it("Swap the floor from a daily verdict is a normal bout: home URL, no streak line, no new record", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("call-a"));
    await ring();
    const before = stored();
    fireEvent.click(screen.getByTestId("button-swap-deep_water"));
    await advance();
    expect(window.location.pathname).toBe("/");
    expect(screen.queryByTestId("text-vs-daily")).not.toBeInTheDocument();
    expect(screen.queryByTestId("text-vs-call-locked")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("call-b"));
    await ring();
    expect(screen.queryByTestId("text-daily-streak")).not.toBeInTheDocument();
    expect(stored()).toBe(before);
  });

  it("Back from the picker to the daily URL re-opens the daily on its VS screen, never its verdict", async () => {
    await openDaily(0);
    fireEvent.click(screen.getByTestId("button-change"));
    await advance();
    expect(screen.getByTestId("button-start")).toBeInTheDocument();
    window.history.back();
    await advance(1);
    await advance(1);
    await advance(30000);
    expect(window.location.pathname).toBe("/daily/0");
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(screen.queryByTestId("text-outcome")).not.toBeInTheDocument();
  });

  it("New matchup from a daily verdict returns to a picker whose URL is no longer the daily", async () => {
    await openDaily(0);
    await ring();
    fireEvent.click(screen.getByTestId("button-new"));
    await advance();
    expect(window.location.pathname).toBe("/");
    expect(screen.getByTestId("button-start")).toBeInTheDocument();
  });
});

const cleanupMount = () => cleanup();
