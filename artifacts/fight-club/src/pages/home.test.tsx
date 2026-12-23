import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Animal, FightInputEnvironment, FightInputMode, FightResponse } from "@workspace/api-client-react";
import Home from "./home";
import { slug } from "@/components/arena/fighter-card";
import { animals, deferred, jsonResponse, responseFixture } from "../test/fixtures";
import { claimBout } from "@/components/arena/rig/lazy-stage";
import { renderedPolygons, heightOf } from "@/components/arena/rig/dom";
import { DEEP, SAND } from "@/components/arena/rig/arena-backdrop";
import { OCEAN_LINE, SHALLOW_MAX } from "@/components/arena/rig/scene";
import { rigExtent } from "@/components/arena/rig/pose";
import { RIGS } from "@/components/arena/rig/rigs/registry";
import type { Species } from "@/components/arena/rig/types";

// Keep these picker and bout tests independent of the real clock and the real daily schedule: a daily
// whose animals aren't in the fixture roster never shows the Today's bout card. Daily behavior is
// covered in home.daily.test.tsx and home.picker-daily.test.tsx.
vi.mock("@/content/daily", () => ({
  DAILY_EPOCH: "2026-12-15",
  DAILY_BOUTS: [{ a: "Fixture only A", b: "Fixture only B", environment: "land", mode: "forced_fight" }],
}));

// The real stage loader, watched: what the pages ask it to fetch, when, and when they let go of it.
const claimed = vi.hoisted(() => ({ releases: [] as ReturnType<typeof vi.fn>[] }));
vi.mock("@/components/arena/rig/lazy-stage", async (original) => {
  const real = await original<typeof import("@/components/arena/rig/lazy-stage")>();
  return {
    ...real,
    claimBout: vi.fn((...args: Parameters<typeof real.claimBout>) => {
      const claim = real.claimBout(...args);
      const release = vi.fn(claim.release);
      claimed.releases.push(release);
      return { ...claim, release };
    }),
  };
});

// Exercise the real generated hooks and JSON transport, but forbid live requests.
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let animalReply: () => Promise<Response>;
let fightReply: () => Promise<Response>;
let clients: QueryClient[];

/** The clock counts in 16 ms frames: a moment is on screen from the first frame at or after it. */
const FRAME = 16;
/** Five 3 s beats and the 1.5 s hold, plus the one frame the verdict is delivered on. */
const BOUT_MS = 16500 + FRAME;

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

/** jsdom queues history traversal as two nested zero-delay timers. */
async function goBack() {
  window.history.back();
  await advance(1);
  await advance(1);
}

function mountHome() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  clients.push(client);
  return render(<QueryClientProvider client={client}><Home /></QueryClientProvider>);
}

const tile = (name: string) => screen.getByTestId(`tile-${slug(name)}`);
const slotName = (side: "a" | "b") => screen.getByTestId(`slot-name-${side}`);

/** Activates each corner, then taps its fighter, so it works from any picker state. */
function selectAnimals(a = "Lion", b = "Grizzly bear") {
  fireEvent.click(screen.getByTestId("slot-a"));
  fireEvent.click(tile(a));
  fireEvent.click(screen.getByTestId("slot-b"));
  fireEvent.click(tile(b));
}

const startButton = () => screen.getByRole("button", { name: "To the ring" });

async function toVs(environment?: string) {
  const view = mountHome();
  await advance();
  selectAnimals();
  if (environment) fireEvent.click(screen.getByTestId(`button-terrain-${environment}`));
  fireEvent.click(startButton());
  await advance();
  return view;
}

async function toBout() {
  await toVs();
  fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
  await advance();
}

function fightBodies() {
  return fetchMock.mock.calls.filter(([url]) => url === "/api/fight").map(([, init]) => JSON.parse(init!.body as string));
}

const beatText = () => screen.getByTestId("text-beat").textContent;
const arena = () => screen.getByTestId("arena-stage");
const stage = () => screen.getByTestId("rig-stage");
const drawn = () => screen.getByTestId("rig-scene").innerHTML;
/** A figure's matrix on the stage: its size, then where it stands. */
const placed = (side: "red" | "blue") => stage().querySelector(`[data-side="${side}"]`)!.getAttribute("transform")!.slice(7, -1).split(" ").map(Number) as [number, number, number, number, number, number];
const scaleOf = (side: "red" | "blue") => Math.abs(placed(side)[0]);
/** How big a figure is painted, as the geometric mean of its width and height: what the cube-root mass rule governs. */
const paintedSize = (side: "red" | "blue", species: Species) => { const [w, h] = rigExtent(RIGS[species]); return scaleOf(side) * Math.sqrt(w * h); };
/** Whether a figure's eyes have gone to the dazed ones: the knocked-out loser's, and nobody else's. */
const dazed = (side: "red" | "blue") => stage().querySelectorAll(`[data-side="${side}"] [data-eyes="dazed"]:not([display])`).length > 0;
/** Each matrix entry is written to the SVG to three decimals, so a painted size can be off by 0.0005 in its scale. */
const MATRIX_STEP = 0.0005;
/** The most a ratio of the two painted sizes can differ from its true value through that rounding alone. */
const sizeTolerance = (ratio: number) => ratio * (MATRIX_STEP / scaleOf("red") + MATRIX_STEP / scaleOf("blue"));
const viewBox = () => stage().querySelector("svg")!.getAttribute("viewBox")!.split(" ").map(Number) as [number, number, number, number];
const extent = (side: "red" | "blue") => {
  const points = renderedPolygons(stage(), side).flat();
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
};
/** Whether a fighter, as painted, is wholly inside the picture. */
const fits = (side: "red" | "blue") => {
  const [, , width, height] = viewBox(), box = extent(side);
  return box.minX >= 0 && box.maxX <= width && box.minY >= 0 && box.maxY <= height;
};
/** Both fighters, as drawn, on their own: no backdrop, effects or banner in it. */
const fighters = () => ["red", "blue"].map((side) => stage().querySelector(`[data-side="${side}"]`)!.outerHTML).join("");
const stars = () => [...stage().querySelectorAll('[data-fx="star"]')].filter((el) => el.getAttribute("points")).length;

function heavyAnimals(): Animal[] {
  return [
    { ...animals[0]!, name: "Hippopotamus", mass_kg: 1500, fighting_style: "charge",
      field_sources: { mass_kg: { tier: 3, citation: "https://en.wikipedia.org/wiki/Hippopotamus" } } },
    { ...animals[1]!, name: "Lion", mass_kg: 190, bite_force_n: 5500, fighting_style: "ambush",
      field_sources: { mass_kg: { tier: 3, citation: "https://en.wikipedia.org/wiki/Lion" } } },
  ];
}

beforeEach(() => {
  claimed.releases.length = 0;
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/");
  clients = [];
  animalReply = async () => jsonResponse(animals);
  fightReply = async () => jsonResponse(responseFixture());
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return animalReply();
    if (input === "/api/fight" && init?.method === "POST") return fightReply();
    throw new Error(`Unexpected test request: ${String(input)} ${init?.method}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  for (const client of clients) client.clear();
});

describe("Picker", () => {
  it("defaults to Arena and shows both rule labels with their captions", async () => {
    mountHome();
    await advance();
    expect(screen.getByText("ANIMOSITY")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fighters & sources" })).toHaveAttribute("href", "/fighters");
    expect(screen.getByText("Who's favored, and why. Every number shows its source.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Arena" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("text-mode-caption").textContent).toBe("No retreat. Environmental disadvantages still count.");
    fireEvent.click(screen.getByRole("button", { name: "In the wild" }));
    expect(screen.getByRole("button", { name: "In the wild" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("text-mode-caption").textContent).toBe("Animals may back off, the way most real encounters end.");
  });

  it("shows corner stats and the environment level for the chosen terrain", async () => {
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    expect(screen.getByTestId("text-weight-a")).toHaveTextContent("1,500 kg");
    expect(screen.getByTestId("text-style-a")).toHaveTextContent("Charge");
    expect(screen.getByTestId("text-level-a")).toHaveTextContent("Full strength");
    fireEvent.click(screen.getByTestId("button-terrain-deep_water"));
    expect(screen.getByTestId("text-level-b")).toHaveTextContent("Can't fight");
    expect(screen.getByTestId("text-summary")).toHaveTextContent("Hippopotamus vs Lion · Open Ocean · Arena rules");
  });

  it("disables To the ring until both corners are set, including identical selections", async () => {
    mountHome();
    await advance();
    expect(startButton()).toBeDisabled();
    fireEvent.click(tile("Lion"));
    expect(startButton()).toBeDisabled();
    fireEvent.click(tile("Lion"));
    expect(startButton()).toBeEnabled();
    fireEvent.click(startButton());
    await advance();
    expect(fightBodies()).toEqual([{ animalA: "Lion", animalB: "Lion", environment: "land", mode: "forced_fight", encounter: "face_off" }]);
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance(BOUT_MS);
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Lion favored");
  });

  const contexts: [FightInputEnvironment, FightInputMode, string][] = [
    ["land", "realistic", "Open Savannah · In the wild · Retreat allowed"],
    ["shallow_water", "forced_fight", "Riverbank Shallows · Arena rules · No retreat"],
    ["deep_water", "forced_fight", "Open Ocean · Arena rules · No retreat"],
  ];
  it.each(contexts)("submits %s / %s / face_off and labels the VS reveal from the snapshot", async (environment, mode, line) => {
    const pending = deferred<Response>();
    fightReply = () => pending.promise;
    mountHome();
    await advance();
    selectAnimals();
    fireEvent.click(screen.getByTestId(`button-terrain-${environment}`));
    fireEvent.click(screen.getByTestId(mode === "realistic" ? "mode-realistic" : "mode-forced-fight"));
    fireEvent.click(startButton());
    await advance();
    expect(fightBodies()).toEqual([{ animalA: "Lion", animalB: "Grizzly bear", environment, mode, encounter: "face_off" }]);
    expect(screen.getByText("Sanctioned bout")).toBeInTheDocument();
    expect(screen.getByTestId("text-vs-context").textContent).toBe(line);
    expect(screen.getByTestId("text-vs-name-red")).toHaveTextContent("Lion");
    expect(screen.getByTestId("text-vs-name-blue")).toHaveTextContent("Grizzly bear");
    expect(screen.getByText("Silhouettes drawn to scale by body mass.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    expect(screen.getByTestId("status-fight-pending")).toBeInTheDocument();
    pending.resolve(jsonResponse(responseFixture()));
    await advance();
    expect(beatText()).toBe("Fictional beat 1.");
  });

  it("shows animal loading, readable failure, and a working Retry", async () => {
    const pending = deferred<Response>();
    animalReply = () => pending.promise;
    mountHome();
    expect(screen.getByTestId("status-animals-loading")).toHaveTextContent("Loading animals...");
    pending.resolve(jsonResponse({ error: "Fixture animals unavailable", code: "fixture-error" }, 503));
    await advance();
    expect(screen.getByTestId("status-animals-error")).toHaveTextContent("Could not load animals: Fixture animals unavailable (fixture-error)");
    expect(screen.getByTestId("slot-a")).toBeDisabled();
    expect(screen.queryByTestId("tile-lion")).not.toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    animalReply = async () => jsonResponse(animals);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await advance();
    expect(screen.queryByTestId("status-animals-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("slot-a")).toBeEnabled();
    expect(tile("Lion")).toBeEnabled();
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/animals")).toHaveLength(2);
  });

  it("renders one real button per animal with an announced pressed state and corner", async () => {
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    const hippo = screen.getByRole("button", { name: "Hippopotamus" });
    expect(hippo).toBe(tile("Hippopotamus"));
    expect(hippo).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(hippo);
    expect(hippo).toHaveAttribute("aria-pressed", "true");
    expect(hippo).toHaveAccessibleDescription("Red corner");
    fireEvent.click(tile("Lion"));
    expect(tile("Lion")).toHaveAccessibleDescription("Blue corner");
    expect(within(tile("Lion")).getByText("Blue")).toBeInTheDocument();
  });

  it("fills red, then blue, then replaces blue on a third tap", async () => {
    mountHome();
    await advance();
    expect(screen.getByTestId("slot-a")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tile("Lion"));
    expect(slotName("a")).toHaveTextContent("Lion");
    expect(screen.getByTestId("slot-b")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tile("Grizzly bear"));
    expect(slotName("b")).toHaveTextContent("Grizzly bear");
    fireEvent.click(tile("Lion"));
    expect(slotName("a")).toHaveTextContent("Lion");
    expect(slotName("b")).toHaveTextContent("Lion");
    fireEvent.click(tile("Grizzly bear"));
    expect(slotName("a")).toHaveTextContent("Lion");
    expect(slotName("b")).toHaveTextContent("Grizzly bear");
    expect(new URLSearchParams(window.location.search).get("b")).toBe("Grizzly bear");
  });

  it("lets a slot tap choose which corner the next tile replaces", async () => {
    mountHome();
    await advance();
    selectAnimals("Lion", "Grizzly bear");
    fireEvent.click(screen.getByTestId("slot-a"));
    expect(screen.getByTestId("slot-a")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("slot-b")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(tile("Grizzly bear"));
    expect(slotName("a")).toHaveTextContent("Grizzly bear");
    expect(slotName("b")).toHaveTextContent("Grizzly bear");
    expect(tile("Grizzly bear")).toHaveAccessibleDescription("Red corner and Blue corner");
  });

  it("clears a corner, updates the URL, disables the button and makes that corner active", async () => {
    mountHome();
    await advance();
    selectAnimals();
    expect(startButton()).toBeEnabled();
    fireEvent.click(screen.getByTestId("button-clear-a"));
    expect(slotName("a")).toHaveTextContent("Choose a fighter");
    expect(startButton()).toBeDisabled();
    expect(new URLSearchParams(window.location.search).get("a")).toBeNull();
    expect(screen.getByTestId("slot-a")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("button-clear-a")).not.toBeInTheDocument();
    fireEvent.click(tile("Lion"));
    expect(slotName("a")).toHaveTextContent("Lion");
  });

  it("moves focus to the corner's slot button after clearing it", async () => {
    mountHome();
    await advance();
    selectAnimals();
    fireEvent.click(screen.getByTestId("button-clear-a"));
    expect(document.activeElement).toBe(screen.getByTestId("slot-a"));
  });

  it("makes the first empty corner active after URL validation clears an unknown animal", async () => {
    window.history.replaceState(null, "", "/?a=Lion&b=Bogus&environment=land&mode=forced_fight");
    mountHome();
    await advance();
    expect(slotName("a")).toHaveTextContent("Lion");
    expect(slotName("b")).toHaveTextContent("Choose a fighter");
    expect(screen.getByTestId("slot-b")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tile("Grizzly bear"));
    expect(slotName("a")).toHaveTextContent("Lion");
    expect(slotName("b")).toHaveTextContent("Grizzly bear");
  });

  it("shows a text cue on the active slot only", async () => {
    mountHome();
    await advance();
    expect(screen.getByTestId("slot-cue-a")).toHaveTextContent("Pick from the grid below");
    expect(screen.queryByTestId("slot-cue-b")).not.toBeInTheDocument();
    fireEvent.click(tile("Lion"));
    expect(screen.queryByTestId("slot-cue-a")).not.toBeInTheDocument();
    expect(screen.getByTestId("slot-cue-b")).toHaveTextContent("Pick from the grid below");
  });

  it("announces picks and clears in a polite live region", async () => {
    mountHome();
    await advance();
    const live = screen.getByTestId("status-pick");
    expect(live).toHaveAttribute("aria-live", "polite");
    fireEvent.click(tile("Lion"));
    expect(live).toHaveTextContent("Lion is in the Red corner");
    fireEvent.click(tile("Grizzly bear"));
    expect(live).toHaveTextContent("Grizzly bear is in the Blue corner");
    fireEvent.click(screen.getByTestId("button-clear-a"));
    expect(live).toHaveTextContent("Red corner cleared");
  });

  it("offers a suggested matchup that fills both corners and the floor, then goes away", async () => {
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    fireEvent.click(screen.getByTestId("button-terrain-deep_water"));
    expect(screen.getByTestId("button-suggested")).toHaveTextContent("Try Hippopotamus vs Lion on land");
    fireEvent.click(screen.getByTestId("button-suggested"));
    expect(slotName("a")).toHaveTextContent("Hippopotamus");
    expect(slotName("b")).toHaveTextContent("Lion");
    expect(screen.getByTestId("button-terrain-land")).toHaveAttribute("aria-pressed", "true");
    expect(startButton()).toBeEnabled();
    expect(screen.queryByTestId("button-suggested")).not.toBeInTheDocument();
    expect(fightBodies()).toEqual([]);
  });

  it("hides the suggestion once a corner is chosen or when the roster lacks its animals", async () => {
    const first = mountHome();
    await advance();
    expect(screen.queryByTestId("button-suggested")).not.toBeInTheDocument();
    first.unmount();
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    fireEvent.click(tile("Lion"));
    expect(screen.queryByTestId("button-suggested")).not.toBeInTheDocument();
  });

  it("marks the floor and rules chips as pressed and keeps the level on each slot", async () => {
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    expect(screen.getByTestId("button-terrain-land")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("button-terrain-land")).toHaveTextContent("Land");
    expect(screen.getByTestId("button-terrain-shallow_water")).toHaveTextContent("Shallows");
    expect(screen.getByTestId("button-terrain-deep_water")).toHaveTextContent("Deep water");
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(screen.getByTestId("button-terrain-shallow_water"));
    expect(screen.getByTestId("button-terrain-shallow_water")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("button-terrain-land")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("text-level-b")).toHaveTextContent("Can't fight");
  });

  it("handles an empty animal list without enabling corners or Start", async () => {
    animalReply = async () => jsonResponse([]);
    mountHome();
    await advance();
    expect(screen.getByText("No animals available.")).toBeInTheDocument();
    expect(screen.getByTestId("slot-a")).toBeDisabled();
    expect(screen.queryByTestId("tile-lion")).not.toBeInTheDocument();
    expect(startButton()).toBeDisabled();
  });
});

describe("VS announcer and call", () => {
  const callBtn = (id: "a" | "b" | "even") => screen.getByTestId(`call-${id}`);

  it("announces each corner from the animal data", async () => {
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    expect(screen.getByTestId("text-announcer-red").textContent).toBe("In the red corner, weighing in at 1,500 kg, the Hippopotamus!");
    expect(screen.getByTestId("text-announcer-blue").textContent).toBe("In the blue corner, weighing in at 190 kg, the Lion!");
    expect(screen.getByTestId("text-vs-context")).toBeInTheDocument();
  });

  it("drops the weight when the mass is missing", async () => {
    await toVs(); // fixture animals carry mass 0
    expect(screen.getByTestId("text-announcer-red").textContent).toBe("In the red corner, the Lion!");
    expect(screen.getByTestId("text-announcer-blue").textContent).toBe("In the blue corner, the Grizzly bear!");
  });

  it("offers three unpressed call buttons named for the corners", async () => {
    await toVs();
    expect(screen.getByRole("group", { name: "Who's favored?" })).toBeInTheDocument();
    expect(callBtn("a")).toHaveTextContent("Lion");
    expect(callBtn("even")).toHaveTextContent("Too close to call");
    expect(callBtn("b")).toHaveTextContent("Grizzly bear");
    for (const id of ["a", "even", "b"] as const) expect(callBtn(id)).toHaveAttribute("aria-pressed", "false");
  });

  it("gives the call buttons descriptive accessible names", async () => {
    await toVs();
    expect(callBtn("a")).toHaveAccessibleName("Lion is favored");
    expect(callBtn("even")).toHaveAccessibleName("Too close to call");
    expect(callBtn("b")).toHaveAccessibleName("Grizzly bear is favored");
  });

  it("makes, changes and clears a call before ringing", async () => {
    await toVs();
    fireEvent.click(callBtn("a"));
    expect(callBtn("a")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(callBtn("b"));
    expect(callBtn("a")).toHaveAttribute("aria-pressed", "false");
    expect(callBtn("b")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(callBtn("even"));
    expect(callBtn("b")).toHaveAttribute("aria-pressed", "false");
    expect(callBtn("even")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(callBtn("even"));
    expect(callBtn("even")).toHaveAttribute("aria-pressed", "false");
  });

  it("lets the user skip the call and ring", async () => {
    await toVs();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    expect(screen.getByTestId("stage-bout")).toBeInTheDocument();
  });

  it("never shows the verdict on the VS screen, even with the response in memory", async () => {
    await toVs(); // the fight reply has already resolved
    await advance(2000);
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    const text = screen.getByTestId("stage-vs").textContent ?? "";
    expect(text).not.toMatch(/favored by|favored on|The verdict|Fictional/i);
    expect(screen.queryByTestId("text-outcome")).not.toBeInTheDocument();
  });

  it("sends the fight request exactly once however the call changes", async () => {
    await toVs();
    fireEvent.click(callBtn("a"));
    fireEvent.click(callBtn("b"));
    fireEvent.click(callBtn("b"));
    await advance();
    expect(fightBodies()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance(BOUT_MS);
    expect(fightBodies()).toHaveLength(1);
  });

  it("ties each call button to its corner in a mirror match", async () => {
    mountHome();
    await advance();
    selectAnimals("Lion", "Lion");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(callBtn("b"));
    expect(callBtn("a")).toHaveAttribute("aria-pressed", "false");
    expect(callBtn("b")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Fight requests", () => {
  it.each(["api", "network"] as const)("shows %s fight errors without inventing playback and recovers on Try again", async (kind) => {
    fightReply = kind === "api"
      ? async () => jsonResponse({ error: "Scoring is not implemented", code: "scoring-not-implemented" }, 501)
      : async () => { throw new Error("Fixture network failure"); };
    await toBout();
    expect(screen.getByRole("alert")).toHaveTextContent(kind === "api"
      ? "Fight failed: Scoring is not implemented (scoring-not-implemented)"
      : "Fight failed: Fixture network failure");
    expect(screen.queryByTestId("text-beat")).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
    const pending = deferred<Response>();
    fightReply = () => pending.promise;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await advance();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    pending.resolve(jsonResponse(responseFixture()));
    await advance();
    expect(beatText()).toBe("Fictional beat 1.");
  });

  it("ignores a stale response after Change fighters and a new matchup", async () => {
    const pending = deferred<Response>();
    fightReply = () => pending.promise;
    await toVs();
    fireEvent.click(screen.getByRole("button", { name: "Change fighters" }));
    await advance(1);
    await advance(1);
    expect(slotName("a")).toHaveTextContent("Lion");
    fightReply = async () => jsonResponse(responseFixture({ kind: "even" }));
    selectAnimals("Grizzly bear", "Lion");
    fireEvent.click(startButton());
    await advance();
    pending.resolve(jsonResponse(responseFixture()));
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance(BOUT_MS);
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Too close to call");
  });

  it.each(["success", "failure"] as const)("ignores a late %s from an unmounted request", async (settlement) => {
    const pending = deferred<Response>();
    fightReply = () => pending.promise;
    const old = mountHome();
    await advance();
    selectAnimals();
    fireEvent.click(startButton());
    await advance();
    old.unmount();
    window.history.replaceState(null, "", "/");
    fightReply = async () => jsonResponse(responseFixture({ kind: "even" }));
    await toBout();
    if (settlement === "success") pending.resolve(jsonResponse(responseFixture()));
    else pending.reject(new Error("Late fictional failure"));
    await advance();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await advance(BOUT_MS);
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Too close to call");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Loading the bout", () => {
  it("starts fetching the two animals and the stage on the VS screen, before the bell", async () => {
    await toVs();
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    expect(screen.queryByTestId("stage-bout")).not.toBeInTheDocument();
    expect(claimBout).toHaveBeenCalledWith(["Lion", "Grizzly bear"], "sand");
  });

  it("asks for the bout's own floor, so that the water is measured ahead for a bout in water", async () => {
    await toVs("deep_water");
    expect(claimBout).toHaveBeenCalledWith(["Lion", "Grizzly bear"], "ocean");
  });

  it("starts nothing for a picker visitor", async () => {
    mountHome();
    await advance();
    selectAnimals();
    expect(claimBout).not.toHaveBeenCalled();
  });

  it("lets go of what it asked for when the VS screen is left, and again for everything when the page goes", async () => {
    const { unmount } = await toVs();
    const onVs = claimed.releases.length;
    expect(onVs).toBeGreaterThan(0);
    for (const release of claimed.releases) expect(release).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    expect(claimed.releases[0]).toHaveBeenCalledTimes(1);
    unmount();
    for (const release of claimed.releases) expect(release).toHaveBeenCalledTimes(1);
  });

  it("plays to the verdict, on a still view of the two, when an animal can't be fetched", async () => {
    // The rigs have no Nile crocodile: its chunk can't come, as if the network had dropped it. Nothing may be left unhandled.
    animalReply = async () => jsonResponse([{ ...animals[0]!, name: "Nile crocodile" }, animals[1]!]);
    mountHome();
    await advance();
    selectAnimals("Nile crocodile", "Grizzly bear");
    fireEvent.click(startButton());
    await advance();
    expect(claimBout).toHaveBeenCalledWith(["Nile crocodile", "Grizzly bear"], "sand");
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance(2000);
    expect(screen.getByTestId("stage-fallback")).toHaveTextContent("Nile crocodile against Grizzly bear");
    expect(beatText()).toBe("Fictional beat 1.");
    await advance(BOUT_MS);
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
  });
});

describe("Bout playback", () => {
  it("autoplays every 3 seconds, then moves to the verdict after the last beat", async () => {
    const response = responseFixture();
    await toBout();
    expect(beatText()).toBe(response.beats[0]!.text);
    expect(screen.getByTestId("text-progress")).toHaveTextContent("Beat 1 of 5");
    // Times are from the first frame, which the stage paints as soon as the bell has rung.
    let now = 0;
    const at = async (t: number) => { await advance(t - now); now = t; };
    for (let i = 1; i < response.beats.length; i++) {
      await at(3000 * i - 1);
      expect(beatText()).toBe(response.beats[i - 1]!.text);
      await at(3000 * i + FRAME);
      expect(beatText()).toBe(response.beats[i]!.text);
    }
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
    await at(15000 + FRAME);
    expect(screen.getByTestId("text-verdict-hold")).toHaveTextContent("The verdict is in");
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
    await at(16500 - 1);
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
    await at(16500 + FRAME);
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    expect(screen.getByTestId("text-climax")).toHaveTextContent("Fictional beat 5.");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pauses, steps with labeled icon buttons, replays, and offers See the verdict when paused at the end", async () => {
    await toBout();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await advance(20000);
    expect(beatText()).toBe("Fictional beat 1.");
    expect(screen.getByRole("button", { name: "Previous moment" })).toBeDisabled();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Next moment" }));
    expect(beatText()).toBe("Fictional beat 5.");
    expect(screen.getByRole("button", { name: "Next moment" })).toBeDisabled();
    await advance(10000);
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous moment" }));
    expect(beatText()).toBe("Fictional beat 4.");
    fireEvent.click(screen.getByRole("button", { name: "Next moment" }));
    fireEvent.click(screen.getByRole("button", { name: "See the verdict" }));
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    await goBack();
    expect(screen.getByTestId("stage-bout")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(beatText()).toBe("Fictional beat 1.");
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("shows facts behind a toggle and skips straight to the verdict", async () => {
    await toBout();
    expect(screen.queryByTestId("list-facts")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show facts" }));
    expect(screen.getByTestId("list-facts")).toHaveTextContent("Fixture factor: Fictional fixture reason only.");
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["Lion", "Grizzly bear"])("advances only %s at a favored Arena finish: it drives in, and the loser is knocked down", async (animal) => {
    fightReply = async () => jsonResponse(responseFixture({ kind: "favored", animal }));
    await toBout();
    const [win, lose] = animal === "Lion" ? ["red", "blue"] as const : ["blue", "red"] as const;
    // The red corner drives to the right, the blue to the left.
    const toward = win === "red" ? 1 : -1;
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Next moment" }));
    expect(stage()).toHaveAttribute("data-action", "finish");
    expect(screen.getByTestId("rig-banner")).toHaveTextContent(`${animal.toUpperCase()} FINISHES IT`);
    expect([dazed("red"), dazed("blue")]).toEqual([false, false]);
    const before = {
      win: placed(win)[4], lose: placed(lose)[4], winner: heightOf(renderedPolygons(stage(), win)),
      top: extent(lose).minY, loser: extent(lose),
    };
    const ground = extent(lose).maxY;
    const winnerGround = extent(win).maxY;
    // At the blow, the one named drives in, and the other is not the one that moved.
    await advance(750);
    expect((placed(win)[4] - before.win) * toward).toBeGreaterThan(20);
    expect((placed(win)[4] - before.win) * toward).toBeGreaterThan(Math.abs(placed(lose)[4] - before.lose));
    // Played on to the settle, the loser is knocked out: pushed back, its posture changed and still on the floor, with stars and
    // dazed eyes; the winner is on its feet and the same height.
    await advance(2400);
    expect(dazed(lose)).toBe(true);
    expect(dazed(win)).toBe(false);
    expect(stars()).toBeGreaterThan(0);
    const after = extent(lose);
    const pushed = ((after.minX + after.maxX) - (before.loser.minX + before.loser.maxX)) / 2 * toward;
    expect(pushed, "the loser is driven back").toBeGreaterThan(5);
    expect(Math.abs(after.minY - before.top), "the loser's posture changes").toBeGreaterThanOrEqual(8);
    expect(Math.abs(after.maxY - ground), "the loser is still on the floor").toBeLessThanOrEqual(3);
    const standing = heightOf(renderedPolygons(stage(), win));
    expect(Math.abs(extent(win).maxY - winnerGround), "the winner is still on the floor").toBeLessThanOrEqual(3);
    expect(standing).toBeGreaterThan(before.winner * 0.9);
    expect(standing).toBeLessThan(before.winner * 1.2);
  });

  it("keeps both figures on their feet for an even finish", async () => {
    fightReply = async () => jsonResponse(responseFixture({ kind: "even" }));
    await toBout();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Next moment" }));
    expect(screen.getByTestId("text-beat-actor")).toHaveTextContent("No winner");
    expect(stage()).toHaveAttribute("data-action", "breakoff");
    expect(screen.getByTestId("rig-banner")).toHaveTextContent("BOTH BREAK OFF");
    await advance(2400);
    expect([dazed("red"), dazed("blue")]).toEqual([false, false]);
    expect(stars()).toBe(0);
  });

  it("turns off movement under prefers-reduced-motion while text still advances", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"), media: query,
      addEventListener: () => {}, removeEventListener: () => {},
    }));
    await toBout();
    await advance(3000 + FRAME); // charge beat
    expect(beatText()).toBe("Fictional beat 2.");
    expect(stage()).toHaveAttribute("data-motion", "reduced");
    expect(screen.getByTestId("rig-scene")).toHaveAttribute("transform", "translate(0 0)");
    expect(arena()).toHaveClass("reduced-motion");
  });

  it("moves the charging animal without reduced motion", async () => {
    await toBout();
    await advance(3000 + FRAME);
    const from = placed("blue")[4];
    await advance(750);
    expect(arena().dataset.phase).toBe("contact");
    expect(stage()).toHaveAttribute("data-action", "charge");
    expect(screen.getByTestId("rig-banner")).toHaveTextContent("GRIZZLY BEAR CHARGES");
    // The blue corner charges to the left.
    expect(placed("blue")[4]).toBeLessThan(from);
    expect(stage()).toHaveAttribute("data-motion", "full");
  });

  it("preserves cube-root visible figure sizes across the elephant/Komodo mass range", async () => {
    animalReply = async () => jsonResponse([
      { ...animals[0]!, name: "African bush elephant", mass_kg: 6000 },
      { ...animals[1]!, name: "Komodo dragon", mass_kg: 66 },
    ]);
    mountHome();
    await advance();
    selectAnimals("African bush elephant", "Komodo dragon");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    // As painted, the elephant stands the cube root of the mass ratio taller than the dragon, whatever the stage's size.
    const visible = paintedSize("red", "African bush elephant") / paintedSize("blue", "Komodo dragon");
    const truth = Math.cbrt(6000 / 66);
    // Against the exact ratio, as close as writing each scale to three decimals allows, and no closer or looser than that.
    expect(Math.abs(visible - truth)).toBeLessThanOrEqual(sizeTolerance(truth));
    expect(sizeTolerance(truth)).toBeLessThan(0.01 * truth);
    expect(fits("red")).toBe(true);
    expect(fits("blue")).toBe(true);
  });

  it.each([
    ["land", "sand", false], ["shallow_water", "shallows", true], ["deep_water", "ocean", true],
  ] as const)("terrain %s sets the %s stage floor", async (env, floor, wet) => {
    mountHome();
    await advance();
    selectAnimals();
    fireEvent.click(screen.getByTestId(`button-terrain-${env}`));
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    expect(arena()).toHaveAttribute("data-floor", floor);
    // What is drawn: sand under the fighters, or the same rings as open water.
    const tones = [...screen.getByTestId("arena-backdrop").querySelectorAll("rect")].map((r) => r.getAttribute("fill"));
    expect(tones.includes(SAND[0])).toBe(floor !== "ocean");
    expect(tones.includes(DEEP[0])).toBe(floor === "ocean");
    const water = screen.queryByTestId("rig-water");
    expect(!!water).toBe(wet);
    if (!water) return;
    const [, , , height] = viewBox();
    const surface = Number(water.getAttribute("data-surface"));
    const ground = Number(stage().querySelector("[data-shadow]")!.getAttribute("cy"));
    if (floor === "ocean") {
      // Open water is a flooded arena: the surface stands high, well above the knee-deep shallows' limit.
      expect(surface).toBeCloseTo(height * OCEAN_LINE, 1);
      expect(ground - surface).toBeGreaterThan(height * SHALLOW_MAX);
    } else {
      // The shallows cover the legs: the surface is a little above the ground, never as high as the ocean's.
      expect(ground - surface).toBeGreaterThanOrEqual(8);
      expect(ground - surface).toBeLessThanOrEqual(height * SHALLOW_MAX);
    }
  });

  it("clears the playback timer when unmounted, with the clock really running", async () => {
    const view = mountHome();
    await advance();
    selectAnimals();
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    // Running: the clock says so, and it moves the bout on.
    expect(arena()).toHaveAttribute("data-clock", "running");
    expect(beatText()).toBe("Fictional beat 1.");
    await advance(3000 + FRAME);
    expect(beatText()).toBe("Fictional beat 2.");
    // Pending: the next animation frame, and the stage still solving the beats to come.
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves nothing pending when it unmounts while the VS screen's preload is still on its way", async () => {
    animalReply = async () => jsonResponse([{ ...animals[0]!, name: "Orca" }, { ...animals[1]!, name: "Great white shark" }]);
    mountHome();
    await advance();
    selectAnimals("Orca", "Great white shark");
    fireEvent.click(screen.getByTestId("button-terrain-deep_water"));
    fireEvent.click(startButton());
    // The animals and the stage have been asked for and not yet arrived.
    expect(claimBout).toHaveBeenCalledWith(["Orca", "Great white shark"], "ocean");
    cleanup();
    await advance(5000);
    expect(vi.getTimerCount()).toBe(0);
    for (const release of claimed.releases) expect(release).toHaveBeenCalledTimes(1);
  });
});

describe("Phases, hold, and water", () => {
  it("plays four distinct phases per beat and freezes them when paused", async () => {
    await toBout();
    await advance(3000 + FRAME);
    const seen: { phase: string | undefined; poses: string }[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push({ phase: arena().dataset.phase, poses: fighters() });
      await advance(750);
    }
    expect(seen.map((s) => s.phase)).toEqual(["approach", "contact", "recoil", "settle"]);
    // The fighters themselves look different in each phase, and not only the effects around them.
    expect(new Set(seen.map((s) => s.poses)).size).toBe(4);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const phase = arena().dataset.phase;
    const held = fighters();
    expect(arena()).toHaveClass("paused");
    await advance(9000);
    expect(arena().dataset.phase).toBe(phase);
    expect(fighters()).toBe(held);
    expect(beatText()).toBe("Fictional beat 3.");
    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(arena().dataset.phase).toBe("approach");
    expect(beatText()).toBe("Fictional beat 1.");
  });

  it("holds on The verdict is in, and Skip still works during the hold", async () => {
    await toBout();
    await advance(15000 + FRAME);
    expect(screen.getByTestId("text-verdict-hold")).toBeInTheDocument();
    expect(screen.getByTestId("rig-banner")).toHaveTextContent("LION FINISHES IT");
    expect(vi.getTimerCount()).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("Replay during the hold cancels the automatic verdict", async () => {
    await toBout();
    await advance(15500);
    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    await advance(1500);
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
    expect(beatText()).toBe("Fictional beat 1.");
    expect(screen.queryByTestId("text-verdict-hold")).not.toBeInTheDocument();
  });

  it("pausing during the hold stops the verdict and offers See the verdict", async () => {
    await toBout();
    await advance(15500);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await advance(5000);
    expect(screen.queryByTestId("stage-verdict")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See the verdict" }));
    expect(screen.getByTestId("stage-verdict")).toBeInTheDocument();
  });

  it("holds one still pose for each phase under reduced motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    await toBout();
    await advance(3000 + FRAME); // the charge
    const poses: string[] = [];
    for (let i = 0; i < 4; i++) {
      poses.push(fighters());
      await advance(300);
      expect(fighters(), `phase ${i}`).toBe(poses.at(-1));
      await advance(450);
    }
    expect(new Set(poses).size).toBeGreaterThanOrEqual(3);
    expect(beatText()).toBe("Fictional beat 3.");
  });

  async function toBoutOn(env: string, red = "Lion", blue = "Grizzly bear") {
    mountHome();
    await advance();
    selectAnimals(red, blue);
    fireEvent.click(screen.getByTestId(`button-terrain-${env}`));
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
  }

  it("puts semi-transparent shallow water above the figures, covering their legs", async () => {
    await toBoutOn("shallow_water");
    const water = screen.getByTestId("rig-water");
    const scene = [...screen.getByTestId("rig-scene").children];
    for (const side of ["red", "blue"] as const) {
      expect(scene.indexOf(water)).toBeGreaterThan(scene.indexOf(stage().querySelector(`[data-side="${side}"]`)!));
    }
    // See-through, not invisible and not opaque.
    const opacity = Number(water.querySelector("rect")!.getAttribute("opacity"));
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(1);
    const surface = Number(water.getAttribute("data-surface"));
    const ground = Number(stage().querySelector("[data-shadow]")!.getAttribute("cy"));
    expect(ground - surface).toBeGreaterThanOrEqual(8);
    // Where the feet are painted: well below the surface, so the water is over the legs, and not through the floor.
    for (const side of ["red", "blue"] as const) {
      const feet = extent(side).maxY;
      expect(feet - surface, `${side} feet under the surface`).toBeGreaterThanOrEqual(8);
      expect(feet, `${side} feet on the ground`).toBeLessThanOrEqual(ground + 5);
      expect(feet, `${side} feet on the ground`).toBeGreaterThanOrEqual(ground - 5);
    }
  });

  /** The share of a figure's painted height that is under the surface. */
  const sunk = (side: "red" | "blue") => {
    const ys = renderedPolygons(stage(), side).flat().map((p) => p[1]);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    return Math.max(0, bottom - Number(screen.getByTestId("rig-water").getAttribute("data-surface"))) / (bottom - top);
  };

  it.each(["shallow_water", "deep_water"] as const)("sinks a crocodile into the %s surface by the same share of its height, whatever its mass against the bear's", async (env) => {
    const sunkShare: number[] = [];
    for (const factor of [1, 20]) {
      window.history.replaceState(null, "", "/");
      animalReply = async () => jsonResponse([{ ...animals[0]!, name: "Saltwater crocodile", mass_kg: 500 }, { ...animals[1]!, mass_kg: 500 * factor }]);
      await toBoutOn(env, "Saltwater crocodile");
      const share = sunk("red");
      expect(share).toBeGreaterThan(0.3);
      expect(share).toBeLessThan(0.8);
      sunkShare.push(share);
      // The cube-root mass rule sizes it against the bear whatever the surface, to within what writing the scales rounds away.
      const visible = paintedSize("red", "Saltwater crocodile") / paintedSize("blue", "Grizzly bear");
      const truth = Math.cbrt(1 / factor);
      expect(Math.abs(visible - truth), `mass x${factor}`).toBeLessThanOrEqual(sizeTolerance(truth));
      expect(fits("red")).toBe(true);
      expect(fits("blue")).toBe(true);
      cleanup();
    }
    // Twenty times the mass makes the bear far bigger. In deep water the crocodile sits in the water no differently (0.632 and 0.633
    // measured). In the shallows the water is only as deep as a wading bear can stand in with its head out, so it moves a few points
    // with the bear's size (0.571 and 0.528 measured): the share stays within 0.06 there, which is the water, not the crocodile.
    expect(Math.abs(sunkShare[0]! - sunkShare[1]!)).toBeLessThan(env === "deep_water" ? 0.01 : 0.06);
  });

  it("draws a land crocodile standing dry on the sand under reduced motion, and a wading one with the water over it", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {},
    }));
    animalReply = async () => jsonResponse([{ ...animals[0]!, name: "Saltwater crocodile" }, animals[1]!]);
    // On land: no water at all, and the feet are on the ground.
    window.history.replaceState(null, "", "/");
    await toBoutOn("land", "Saltwater crocodile");
    expect(stage()).toHaveAttribute("data-motion", "reduced");
    expect(screen.queryByTestId("rig-water")).toBeNull();
    const ground = Number(stage().querySelector("[data-shadow]")!.getAttribute("cy"));
    expect(Math.abs(extent("red").maxY - ground)).toBeLessThanOrEqual(5);
    cleanup();
    window.history.replaceState(null, "", "/");
    // In the shallows: the same animal is sunk, with the water drawn over it.
    await toBoutOn("shallow_water", "Saltwater crocodile");
    expect(stage()).toHaveAttribute("data-motion", "reduced");
    expect(sunk("red")).toBeGreaterThan(0.3);
    const scene = [...screen.getByTestId("rig-scene").children];
    expect(scene.indexOf(screen.getByTestId("rig-water"))).toBeGreaterThan(scene.indexOf(stage().querySelector('[data-side="red"]')!));
  });
});

describe("Unavailable and gated outcomes", () => {
  it.each(["INVALID_NARRATION", "LLM_PROVIDER_FAILURE", "NARRATION_DAILY_CAP_REACHED"] as const)(
    "keeps the stage and full tape when narration is unavailable: %s", async (reason) => {
      fightReply = async () => jsonResponse({ ...responseFixture(), beats: [], narration_status: "unavailable", narration_reason: reason });
      await toBout();
      expect(screen.getByTestId("arena-stage")).toBeInTheDocument();
      expect(screen.getByTestId("text-narration-unavailable")).toHaveTextContent("Narration unavailable");
      expect(vi.getTimerCount()).toBe(0);
      fireEvent.click(screen.getByRole("button", { name: "See the verdict" }));
      expect(screen.getByTestId("text-outcome")).toHaveTextContent("Lion favored");
      expect(screen.getByTestId("text-narration-unavailable")).toHaveTextContent("Narration unavailable");
      for (const row of ["weight", "bite", "environment", "style"]) expect(screen.getByTestId(`row-tape-${row}`)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  const gated: [FightResponse["result"]["outcome"], string][] = [
    [{ kind: "indeterminate" }, "Indeterminate"],
    [{ kind: "no_contest" }, "No contest"],
    [{ kind: "no_engagement", animals: ["Grizzly bear"] }, "No fight: Grizzly bear backs off"],
    [{ kind: "no_engagement", animals: ["Lion", "Grizzly bear"] }, "No fight: both animals back off"],
  ];
  it.each(gated)("skips the bout for %j and shows the engine explanation", async (outcome, title) => {
    const response = responseFixture(outcome);
    fightReply = async () => jsonResponse(response);
    await toBout();
    expect(screen.queryByTestId("stage-bout")).not.toBeInTheDocument();
    expect(screen.getByTestId("text-outcome")).toHaveTextContent(title);
    expect(screen.getByTestId("text-explanation").textContent).toBe(response.explanation);
    expect(screen.getByText("Assumes adult males")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("replaces a pending bout with the verdict when a gated result arrives late", async () => {
    const pending = deferred<Response>();
    fightReply = () => pending.promise;
    await toBout();
    expect(screen.getByTestId("stage-bout")).toBeInTheDocument();
    pending.resolve(jsonResponse(responseFixture({ kind: "no_contest" })));
    await advance();
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("No contest");
    await goBack();
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
  });
});

describe("Verdict", () => {
  function scoredResponse(kind: "favored" | "even" = "favored"): FightResponse {
    const base = responseFixture(kind === "favored" ? { kind: "favored", animal: "Hippopotamus" } : { kind: "even" });
    return {
      ...base,
      result: {
        ...base.result, deciding_factor: kind === "favored" ? "fighting_ability" : null,
        advantage_score: kind === "favored" ? 2.3847129416418364 : 0.1234,
        factors: [
          { name: "Size", value: kind === "favored" ? 2.3847129416418364 : 0.1234, reason: "Hippopotamus outweighs Lion about 7.9 to 1." },
          { name: "Bite force", value: 0, reason: "Not compared: bite-force values are missing or have different source tiers." },
        ],
      },
      beats: base.beats.map((b) => ({ ...b, animal: b.animal === "Lion" ? "Lion" : b.animal === null ? null : "Hippopotamus",
        facts_used: ["Lion.mass_kg = 190 [tier 3; https://en.wikipedia.org/wiki/Lion]"] })),
    };
  }
  async function toVerdict(response: FightResponse) {
    animalReply = async () => jsonResponse(heavyAnimals());
    fightReply = async () => jsonResponse(response);
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
  }

  it("marks EDGE by scored factor sign, keeps raw scores in the drawer, and lists linked sources", async () => {
    await toVerdict(scoredResponse());
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Hippopotamus favored");
    expect(within(screen.getByTestId("row-tape-weight")).getByTestId("edge-red")).toBeInTheDocument();
    expect(screen.getAllByText("EDGE")).toHaveLength(1);
    expect(screen.getByTestId("text-tape-note-bite")).toHaveTextContent("Not compared: one value is missing.");
    expect(screen.getByTestId("text-tape-note-style")).toHaveTextContent("Shapes the narration only. Not scored yet.");
    expect(document.body.textContent).not.toContain("2.38");
    expect(document.body.textContent).not.toContain("Deciding factor");
    fireEvent.click(screen.getByRole("button", { name: "Why? Show the math" }));
    expect(screen.getByTestId("text-math-size")).toHaveTextContent("Size: 0.8 × (log2 1,500 − log2 190) = +2.38 (favors the red corner)");
    expect(screen.getByTestId("text-math-total")).toHaveTextContent("Total +2.38. A score of +0.5 or more favors the red corner");
    expect(document.body.textContent).not.toContain("2.3847");
    const lion = within(screen.getByTestId("list-sources")).getAllByRole("link", { name: "Wikipedia" });
    expect(lion.map((a) => a.getAttribute("href"))).toEqual(expect.arrayContaining([
      "https://en.wikipedia.org/wiki/Lion", "https://en.wikipedia.org/wiki/Hippopotamus",
    ]));
  });

  it("labels rows Scored, Not compared, and Not modeled yet, and expands sources", async () => {
    await toVerdict(scoredResponse());
    expect(screen.getByTestId("label-tape-weight")).toHaveTextContent("Scored");
    expect(screen.getByTestId("label-tape-bite")).toHaveTextContent("Not compared");
    expect(screen.getByTestId("label-tape-environment")).toHaveTextContent("Scored");
    expect(screen.getByTestId("label-tape-style")).toHaveTextContent("Not modeled yet");
    const toggle = screen.getByTestId("button-expand-weight");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("text-source-weight-0")).toHaveTextContent("Hippopotamus: Tier 3, Reference summary");
    expect(screen.getByTestId("text-detail-factor-weight")).toHaveTextContent("+2.38 (favors the red corner)");
    fireEvent.click(screen.getByTestId("button-expand-bite"));
    expect(screen.getByTestId("text-detail-bite-reason")).toHaveTextContent("Hippopotamus has no usable bite force value");
    expect(screen.getByTestId("text-source-bite-0")).toHaveTextContent("No peer-reviewed value.");
    expect(screen.getByTestId("text-source-bite-0")).toHaveTextContent("The widely shared 8,100 N ('1,800 psi') figure traces to a TV segment and has been repeated in papers without a measurement.");
    expect(screen.getByTestId("detail-tape-bite")).toHaveTextContent("Bite force is compared only when both values come from the same source tier and were measured at the same kind of tooth.");
    fireEvent.click(screen.getByTestId("button-expand-style"));
    expect(screen.getByTestId("text-source-style-0")).toHaveTextContent("A label that shapes the narration. Not sourced or scored yet.");
    expect(screen.queryByText(/source unknown/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-expand-environment"));
    expect(screen.getByTestId("text-detail-env")).toHaveTextContent("No handicap applied: environment factor 0.");
    fireEvent.click(screen.getAllByRole("link", { name: "See the full math" })[0]!);
    expect(screen.getByTestId("drawer-math")).toBeInTheDocument();
  });

  it("shows each factor's direction in both the breakdown and Why drawer", async () => {
    const response = scoredResponse();
    response.result.factors = [
      { name: "Size", value: -1.38, reason: "Test-only size comparison" },
      { name: "Bite force", value: 0.8, reason: "Test-only comparable bites" },
      { name: "Environment", value: -0.8, reason: "Test-only handicap" },
    ];
    await toVerdict(response);
    for (const id of ["weight", "bite", "environment"]) fireEvent.click(screen.getByTestId(`button-expand-${id}`));
    expect(screen.getByTestId("text-detail-factor-weight")).toHaveTextContent("−1.38 (favors the blue corner)");
    expect(screen.getByTestId("text-detail-factor-bite")).toHaveTextContent("+0.80 (favors the red corner)");
    expect(screen.getByTestId("text-detail-env")).toHaveTextContent("−0.80 (favors the blue corner)");
    fireEvent.click(screen.getByRole("button", { name: "Why? Show the math" }));
    expect(screen.getByTestId("text-math-size")).toHaveTextContent("−1.38 (favors the blue corner)");
    expect(screen.getByTestId("text-math-bite")).toHaveTextContent("+0.80 (favors the red corner)");
    expect(screen.getByTestId("text-math-environment")).toHaveTextContent("−0.80 (favors the blue corner)");
  });

  it("labels an environment-gated bout Scored with a gate explanation, and unscored rows Context", async () => {
    await toBout();
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
    expect(screen.getByTestId("label-tape-environment")).toHaveTextContent("Scored");
    fireEvent.click(screen.getByTestId("button-expand-environment"));
    expect(screen.getByTestId("text-detail-env")).toHaveTextContent("Environment gate");
    expect(screen.getByTestId("text-detail-env")).toHaveTextContent("no numeric factor and no score; it decided the bout before numeric scoring");
    expect(screen.getByTestId("label-tape-weight")).toHaveTextContent("Context");
    expect(screen.queryByText("EDGE")).not.toBeInTheDocument();
  });

  it.each([
    ["both tiers unknown", { bite_force_n: 4000 }, { bite_force_n: 4500 }, "no known source tier"],
    ["zero placeholder", { bite_force_n: 0 }, { bite_force_n: 4500 }, "Hippopotamus has no usable bite force value"],
    ["unequal tiers", { bite_force_n: 4000, field_sources: { bite_force_n: { tier: 1, citation: "Field study" } } },
      { bite_force_n: 4500, field_sources: { bite_force_n: { tier: 3, citation: "Summary" } } }, "tier 1 (Measured)"],
  ] as const)("explains an un-compared bite: %s", async (_n, a, b, text) => {
    const [h, l] = heavyAnimals();
    const pair = [{ ...h!, ...a, field_sources: { ...h!.field_sources, ...("field_sources" in a ? a.field_sources : {}) } },
      { ...l!, ...b, field_sources: { ...l!.field_sources, ...("field_sources" in b ? b.field_sources : {}) } }] as Animal[];
    const response = scoredResponse();
    animalReply = async () => jsonResponse(pair);
    fightReply = async () => jsonResponse(response);
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
    expect(screen.getByTestId("label-tape-bite")).toHaveTextContent("Not compared");
    fireEvent.click(screen.getByTestId("button-expand-bite"));
    const reason = screen.getByTestId("text-detail-bite-reason");
    expect(reason).toHaveTextContent(text);
    expect(reason).toHaveTextContent("Engine note: Not compared");
    if (_n !== "unequal tiers") expect(reason).not.toHaveTextContent("different tiers");
  });

  it("never shows EDGE on a too-close-to-call verdict", async () => {
    await toVerdict(scoredResponse("even"));
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Too close to call");
    expect(screen.queryByText("EDGE")).not.toBeInTheDocument();
  });

  it("copies the share link with feedback, rematches, and starts a new matchup", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await toVerdict(scoredResponse());
    fireEvent.click(screen.getByRole("button", { name: "Share this bout" }));
    await advance();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("a=Hippopotamus&b=Lion&environment=land&mode=forced_fight"));
    expect(screen.getByTestId("status-share")).toHaveTextContent("Link copied.");
    fireEvent.click(screen.getByRole("button", { name: "In shallows" }));
    await advance();
    expect(fightBodies()).toHaveLength(2);
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    expect(screen.getByTestId("stage-bout")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
    fireEvent.click(screen.getByRole("button", { name: "New matchup" }));
    expect(screen.getByRole("button", { name: "To the ring" })).toBeInTheDocument();
    expect(slotName("a")).toHaveTextContent("Hippopotamus");
  });
});

describe("Verdict finish split", () => {
  it("renders the narrated climax in italics and the exact server verdict suffix once", async () => {
    const suffix = "The Hippopotamus is favored: it outweighs the Lion about 7.9 to 1 (1,500 kg vs 190 kg); bite force not compared; the Lion is hampered in shallow water.";
    const climax = "The Hippopotamus drives forward and pins the Lion in the shallows.";
    const base = responseFixture({ kind: "favored", animal: "Hippopotamus" });
    const response: FightResponse = { ...base, beats: base.beats.map((b, i) => i === base.beats.length - 1
      ? { ...b, animal: "Hippopotamus", text: `${climax} ${suffix}` } : { ...b, animal: i % 2 ? "Lion" : "Hippopotamus" }) };
    animalReply = async () => jsonResponse(heavyAnimals());
    fightReply = async () => jsonResponse(response);
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
    expect(screen.getByTestId("text-climax").textContent).toBe(climax);
    expect(screen.getByTestId("text-explanation").textContent).toBe(suffix);
    expect(document.body.textContent!.split(suffix)).toHaveLength(2);
  });
});

describe("Your call on the verdict", () => {
  type Outcome = FightResponse["result"]["outcome"];
  const callLine = () => screen.queryByTestId("text-your-call");

  async function ringWith(outcome: Outcome, call: "a" | "b" | "even" | null) {
    animalReply = async () => jsonResponse(heavyAnimals());
    fightReply = async () => jsonResponse(responseFixture(outcome));
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    if (call) fireEvent.click(screen.getByTestId(`call-${call}`));
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    const skip = screen.queryByRole("button", { name: "Skip to the verdict" });
    if (skip) fireEvent.click(skip);
  }

  it("marks a right animal call", async () => {
    await ringWith({ kind: "favored", animal: "Hippopotamus" }, "a");
    expect(callLine()!.textContent).toBe("Your call: Hippopotamus ✓");
    expect(within(callLine()!).getByRole("img", { name: "right" })).toBeInTheDocument();
  });

  it("marks a wrong animal call", async () => {
    await ringWith({ kind: "favored", animal: "Hippopotamus" }, "b");
    expect(callLine()!.textContent).toBe("Your call: Lion ✗");
    expect(within(callLine()!).getByRole("img", { name: "wrong" })).toBeInTheDocument();
  });

  it("marks Too close to call right only on an even result", async () => {
    await ringWith({ kind: "even" }, "even");
    expect(callLine()!.textContent).toBe("Your call: Too close to call ✓");
  });

  it("marks Too close to call wrong on a favored result", async () => {
    await ringWith({ kind: "favored", animal: "Lion" }, "even");
    expect(callLine()!.textContent).toBe("Your call: Too close to call ✗");
  });

  it.each([
    { kind: "no_contest", animals: ["Hippopotamus", "Lion"] },
    { kind: "indeterminate" },
  ] as unknown as Outcome[])("says a gated %j outcome isn't scored", async (outcome) => {
    await ringWith(outcome, "a");
    expect(callLine()!.textContent).toBe("No fight happened, so your call isn't scored.");
  });

  it("shows nothing when no call was made", async () => {
    await ringWith({ kind: "favored", animal: "Hippopotamus" }, null);
    expect(screen.getByTestId("text-outcome")).toHaveTextContent("Hippopotamus favored");
    expect(callLine()).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Your call");
  });

  it("keeps the engine headline unchanged under a call", async () => {
    await ringWith({ kind: "favored", animal: "Lion" }, "a");
    expect(screen.getByTestId("text-outcome").textContent).toBe("Lion favored");
  });

  it("starts the next bout without the old call after Swap the floor", async () => {
    await ringWith({ kind: "favored", animal: "Hippopotamus" }, "a");
    fireEvent.click(screen.getByRole("button", { name: "In shallows" }));
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance(BOUT_MS);
    expect(callLine()).not.toBeInTheDocument();
  });

  it("starts the next bout without the old call after Change fighters and a new matchup", async () => {
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByTestId("call-a"));
    fireEvent.click(screen.getByRole("button", { name: "Change fighters" }));
    await advance(1);
    await advance(1);
    fireEvent.click(startButton());
    await advance();
    for (const id of ["a", "even", "b"]) expect(screen.getByTestId(`call-${id}`)).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps the call through Try again on the same bout", async () => {
    fightReply = async () => { throw new Error("Fixture network failure"); };
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByTestId("call-b"));
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    fightReply = async () => jsonResponse(responseFixture({ kind: "favored", animal: "Lion" }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await advance(BOUT_MS);
    expect(callLine()!.textContent).toBe("Your call: Lion ✓");
  });
});

describe("URL and history", () => {
  it("round-trips selections through the URL and a shared link auto-starts the bout", async () => {
    const first = mountHome();
    await advance();
    selectAnimals("Grizzly bear", "Lion");
    fireEvent.click(screen.getByTestId("button-terrain-shallow_water"));
    fireEvent.click(screen.getByTestId("mode-realistic"));
    const params = new URLSearchParams(window.location.search);
    expect(Object.fromEntries(params)).toEqual({ a: "Grizzly bear", b: "Lion", environment: "shallow_water", mode: "realistic" });
    const shared = window.location.search;
    first.unmount();

    window.history.replaceState(null, "", `/${shared}`);
    mountHome();
    await advance();
    expect(fightBodies()).toEqual([{ animalA: "Grizzly bear", animalB: "Lion", environment: "shallow_water", mode: "realistic", encounter: "face_off" }]);
    expect(screen.getByTestId("stage-bout")).toBeInTheDocument();
    await goBack();
    expect(slotName("a")).toHaveTextContent("Grizzly bear");
    expect(slotName("b")).toHaveTextContent("Lion");
    expect(screen.getByTestId("button-terrain-shallow_water")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "In the wild" })).toHaveAttribute("aria-pressed", "true");
  });

  it("prefills but does not start for an incomplete or invalid shared link", async () => {
    window.history.replaceState(null, "", "/?a=Lion&b=Unicorn&environment=land&mode=forced_fight");
    mountHome();
    await advance();
    expect(fightBodies()).toHaveLength(0);
    expect(slotName("a")).toHaveTextContent("Lion");
    expect(slotName("b")).toHaveTextContent("Choose a fighter");
  });

  it("browser Back returns from the VS reveal to the picker", async () => {
    await toVs();
    expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
    await goBack();
    expect(screen.getByRole("button", { name: "To the ring" })).toBeInTheDocument();
  });
});

describe("Figure scale", () => {
  it("scales by the cube root of relative body mass on the VS reveal and the stage", async () => {
    animalReply = async () => jsonResponse(heavyAnimals());
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    const expected = Math.cbrt(190 / 1500).toFixed(3);
    expect(screen.getByTestId("vs-figure-red").dataset.scale).toBe("1.000");
    expect(screen.getByTestId("vs-figure-blue").dataset.scale).toBe(expected);
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    // On the stage: the exact ratio (not the VS caption's rounded one), as close as the matrices' three decimals allow.
    const truth = Math.cbrt(1500 / 190);
    const visible = paintedSize("red", "Hippopotamus") / paintedSize("blue", "Lion");
    expect(Math.abs(visible - truth)).toBeLessThanOrEqual(sizeTolerance(truth));
    expect(sizeTolerance(truth)).toBeLessThan(0.01 * truth);
    expect(truth).toBeCloseTo(1.99, 1);
    expect(fits("red")).toBe(true);
    expect(fits("blue")).toBe(true);
  });
});

describe("Verdict poster and receipts", () => {
  const fought = (animal: string, factors: FightResponse["result"]["factors"]): FightResponse => {
    const base = responseFixture({ kind: "favored", animal });
    return { ...base, result: { ...base.result, deciding_factor: "fighting_ability", advantage_score: 1.4, factors } };
  };
  const sizeAndBite = [
    { name: "Size", value: 1.4, reason: "Hippopotamus outweighs Lion about 7.9 to 1." },
    { name: "Bite force", value: 0, reason: "Not compared: a value is missing, or the values come from different source tiers or different teeth." },
  ];

  async function toVerdictWith(list: Animal[], response: FightResponse, opts: { mode?: "realistic"; pair?: [string, string] } = {}) {
    animalReply = async () => jsonResponse(list);
    fightReply = async () => jsonResponse(response);
    mountHome();
    await advance();
    selectAnimals(...(opts.pair ?? ["Hippopotamus", "Lion"] as [string, string]));
    if (opts.mode) fireEvent.click(screen.getByTestId(`mode-${opts.mode}`));
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    const skip = screen.queryByRole("button", { name: "Skip to the verdict" });
    if (skip) fireEvent.click(skip);
  }
  const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("leads with the judges' card: kicker, headline, engine sentence, call, climax, then actions, then receipts", async () => {
    const base = fought("Hippopotamus", sizeAndBite);
    const climax = "The Hippopotamus drives forward and pins the Lion.";
    const response: FightResponse = { ...base, beats: base.beats.map((b, i) => i === base.beats.length - 1
      ? { ...b, animal: "Hippopotamus", text: climax } : { ...b, animal: i % 2 ? "Lion" : "Hippopotamus" }) };
    animalReply = async () => jsonResponse(heavyAnimals());
    fightReply = async () => jsonResponse(response);
    mountHome();
    await advance();
    selectAnimals("Hippopotamus", "Lion");
    fireEvent.click(startButton());
    await advance();
    fireEvent.click(screen.getByTestId("call-a"));
    fireEvent.click(screen.getByRole("button", { name: "Ring the bell" }));
    await advance();
    fireEvent.click(screen.getByRole("button", { name: "Skip to the verdict" }));
    const order = ["text-kicker", "text-outcome", "text-explanation", "text-your-call", "text-climax", "button-share", "button-swap-shallow_water", "button-new", "section-receipts"]
      .map((id) => screen.getByTestId(id));
    expect(order[0]).toHaveTextContent("THE JUDGES' CARD");
    for (let i = 0; i < order.length - 1; i++) expect(before(order[i]!, order[i + 1]!), `${i}`).toBe(true);
  });

  it("shows the engine sentence verbatim with no explanation appended or merged", async () => {
    const response = { ...fought("Hippopotamus", sizeAndBite), explanation: "Engine sentence, exactly as sent." };
    await toVerdictWith(heavyAnimals(), response);
    expect(screen.getByTestId("text-explanation").textContent).toBe("Engine sentence, exactly as sent.");
    expect(screen.getByTestId("text-explanation")).not.toContainElement(screen.getByTestId("text-plain-bites"));
  });

  it("collapses the tape, the math and the sources into one closed receipts section", async () => {
    await toVerdictWith(heavyAnimals(), fought("Hippopotamus", sizeAndBite));
    const receipts = screen.getByTestId("section-receipts") as HTMLDetailsElement;
    expect(receipts.tagName).toBe("DETAILS");
    expect(receipts.open).toBe(false);
    expect(within(receipts).getByText("The receipts")).toBeInTheDocument();
    for (const id of ["section-tape", "button-toggle-math", "list-sources"]) expect(receipts).toContainElement(screen.getByTestId(id));
    fireEvent.click(within(receipts).getByText("The receipts"));
    expect(receipts.open).toBe(true);
  });

  it("explains a reluctant animal forced to fight in the wild, separately from the engine sentence", async () => {
    const list = [
      { ...heavyAnimals()[0]!, name: "Gorilla", temperament: "avoids", fighting_style: "bluff" },
      { ...heavyAnimals()[1]!, name: "Komodo dragon", temperament: "aggressive" },
    ] as Animal[];
    const response = fought("Komodo dragon", [sizeAndBite[0]!]);
    await toVerdictWith(list, response, { mode: "realistic", pair: ["Gorilla", "Komodo dragon"] });
    expect(screen.getByTestId("text-plain-reluctant").textContent)
      .toBe("The Gorilla usually avoids fights, but the Komodo dragon is aggressive, so it can't back off.");
    expect(screen.getByTestId("text-explanation").textContent).not.toContain("back off");
  });

  it("explains bites that are shown but not compared", async () => {
    const tiered = (a: Animal, tier: 1 | 2): Animal => ({ ...a, bite_force_n: 1000, bite_point: "canine", field_sources: { ...a.field_sources, bite_force_n: { tier, citation: "Fictional" } } });
    const [h, l] = heavyAnimals();
    await toVerdictWith([tiered(h!, 2), tiered(l!, 1)], fought("Hippopotamus", sizeAndBite));
    expect(screen.getByTestId("text-plain-bites").textContent)
      .toBe("Bites not compared: the two numbers come from different source tiers.");
  });

  it("explains that a gate decided the bout before size was weighed", async () => {
    const [h, l] = heavyAnimals();
    const gatedList = [{ ...h!, environments: { land: "cannot", shallow_water: "cannot", deep_water: "cannot" } }, l!] as Animal[];
    const base = responseFixture({ kind: "favored", animal: "Lion" });
    await toVerdictWith(gatedList, { ...base, result: { ...base.result, factors: [] } });
    expect(screen.getByTestId("text-plain-size-gate").textContent)
      .toBe("Size wasn't weighed: the Hippopotamus can't fight on land, so the bout was settled first.");
    expect(screen.queryByTestId("text-plain-reluctant")).not.toBeInTheDocument();
  });

  it("shows no plain explanation line when no case applies", async () => {
    const scored = fought("Hippopotamus", [sizeAndBite[0]!, { name: "Bite force", value: 0.2, reason: "Hippopotamus: 1 N; Lion: 2 N." }]);
    await toVerdictWith(heavyAnimals(), scored);
    expect(document.querySelector("[data-testid^='text-plain-']")).toBeNull();
  });

  describe("Swap the floor", () => {
    const swaps = () => [...document.querySelectorAll("[data-testid^='button-swap-']")].map((b) => b.textContent);

    it("offers the other floors and the other rules, never Rematch or the current floor", async () => {
      await toVerdictWith(heavyAnimals(), fought("Hippopotamus", sizeAndBite));
      expect(swaps()).toEqual(["In shallows", "In deep water", "Switch to In the wild"]);
      expect(screen.queryByRole("button", { name: "Rematch" })).not.toBeInTheDocument();
    });

    it("offers Switch to Arena from In the wild", async () => {
      await toVerdictWith(heavyAnimals(), fought("Hippopotamus", sizeAndBite), { mode: "realistic" });
      expect(swaps()).toEqual(["In shallows", "In deep water", "Switch to Arena"]);
    });

    it("keeps the URL and the shown bout consistent on Back and Forward after a swap", async () => {
      await toVerdictWith(heavyAnimals(), fought("Hippopotamus", sizeAndBite));
      fireEvent.click(screen.getByTestId("button-swap-shallow_water"));
      await advance();
      expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
      await goBack();
      const env = () => new URLSearchParams(window.location.search).get("environment");
      expect(env()).toBe("land");
      expect(screen.queryByTestId("stage-vs")).not.toBeInTheDocument();
      expect(screen.getByTestId("button-terrain-land")).toHaveAttribute("aria-pressed", "true");
      window.history.forward();
      await advance(1);
      await advance(1);
      expect(env()).toBe("shallow_water");
      expect(screen.getByTestId("button-terrain-shallow_water")).toHaveAttribute("aria-pressed", "true");
    });

    it.each([
      ["button-swap-shallow_water", { environment: "shallow_water", mode: "forced_fight" }],
      ["button-swap-deep_water", { environment: "deep_water", mode: "forced_fight" }],
      ["button-swap-mode", { environment: "land", mode: "realistic" }],
    ])("%s starts a new bout for the same pair and goes to VS", async (testid, change) => {
      await toVerdictWith(heavyAnimals(), fought("Hippopotamus", sizeAndBite));
      fireEvent.click(screen.getByTestId(testid));
      await advance();
      expect(fightBodies()).toHaveLength(2);
      expect(fightBodies()[1]).toEqual({ animalA: "Hippopotamus", animalB: "Lion", encounter: "face_off", ...change });
      expect(screen.getByTestId("stage-vs")).toBeInTheDocument();
      expect(new URLSearchParams(window.location.search).get("environment")).toBe(change.environment);
      for (const id of ["a", "even", "b"]) expect(screen.getByTestId(`call-${id}`)).toHaveAttribute("aria-pressed", "false");
    });
  });
});
