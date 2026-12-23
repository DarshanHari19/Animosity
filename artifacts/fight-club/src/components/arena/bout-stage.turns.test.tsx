import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Beat, FightResponse } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
import { renderedPolygons, signedSeparation } from "./rig/dom";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
// Shallows, so the synthetic "hampered" floor factor is something the engine could really output.
const sel: Selection = { a: red.name, b: blue.name, environment: "shallow_water", mode: "forced_fight" };

const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `Fictional ${action}.`, facts_used: [] });

function make(score: number | null, factors: { name: string; value: number; reason: string }[], beats: Beat[], outcome: FightResponse["result"]["outcome"]): FightResponse {
  const base = responseFixture(outcome);
  return { ...base, beats, result: { ...base.result, advantage_score: score, factors } };
}

const factors = [
  { name: "Size", value: 1.2, reason: "Lion outweighs the Grizzly bear." },
  { name: "Bite force", value: 0, reason: "Not compared: a value is missing." },
  { name: "Environment", value: -0.4, reason: "Lion is hampered." },
];
const favoredLion = make(0.8, factors, [
  beat("approach", "Lion"), beat("bite", "Lion"), beat("dodge", "Grizzly bear"), beat("charge", "Grizzly bear"), beat("finish", "Lion"),
], { kind: "favored", animal: "Lion" });

function show(response: FightResponse | null, reducedMotion = false) {
  render(<BoutStage sel={sel} red={red} blue={blue} response={response} error={null} onRetry={() => {}}
    reducedMotion={reducedMotion} onVerdict={() => {}} onChange={() => {}} />);
  // Paused steps land on the "contact" moment, where effects show.
  if (response) fireEvent.click(screen.getByTestId("button-play-pause"));
}
const next = () => fireEvent.click(screen.getByTestId("button-next"));
const prev = () => fireEvent.click(screen.getByTestId("button-prev"));

afterEach(cleanup);

describe("turn indicator", () => {
  it("names the acting animal in its corner color, and follows the beats", () => {
    show(favoredLion);
    const turn = screen.getByTestId("turn-indicator");
    expect(turn).toHaveTextContent("Lion's turn");
    expect(turn).toHaveAttribute("data-side", "red");
    next(); next();
    expect(turn).toHaveTextContent("Grizzly bear's turn");
    expect(turn).toHaveAttribute("data-side", "blue");
    prev();
    expect(turn).toHaveTextContent("Lion's turn");
  });

  it("says so when no animal acts", () => {
    show(make(0.1, factors, [beat("approach", "Lion"), beat("finish", null)], { kind: "even" }));
    next();
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent("No winner");
    expect(screen.getByTestId("turn-indicator")).toHaveAttribute("data-side", "none");
  });
});

describe("the stage follows the beat", () => {
  const stage = () => screen.getByTestId("rig-stage");
  const banner = () => screen.getByTestId("rig-banner");
  const loaded = () => screen.findByTestId("rig-stage", undefined, { timeout: 20_000 });

  it("tags the stage with each beat's action and names it on the banner", async () => {
    show(favoredLion);
    await loaded();
    expect(stage()).toHaveAttribute("data-action", "approach");
    expect(banner()).toHaveTextContent("LION CLOSES IN");
    next();
    expect(stage()).toHaveAttribute("data-action", "bite");
    expect(banner()).toHaveTextContent("LION BITES");
    next();
    expect(stage()).toHaveAttribute("data-action", "dodge");
    expect(banner()).toHaveTextContent("GRIZZLY BEAR DODGES");
    next();
    expect(stage()).toHaveAttribute("data-action", "charge");
    expect(banner()).toHaveTextContent("GRIZZLY BEAR CHARGES");
  });

  /** Where a fighter stands on the stage, as its figure's matrix says. */
  const standsAt = (side: "red" | "blue") => Number(stage().querySelector(`[data-side="${side}"]`)!.getAttribute("transform")!.slice(7, -1).split(" ")[4]);
  /** The least distance between the two silhouettes: positive while there is air between them, negative where they overlap. */
  const between = () => {
    const blue = renderedPolygons(stage(), "blue");
    return Math.min(...renderedPolygons(stage(), "red").flat().map((point) => signedSeparation(point, blue)));
  };

  it("has no burst before anything has landed", async () => {
    show(make(0.8, factors, [beat("approach", "Lion"), beat("grapple", "Lion")], { kind: "favored", animal: "Lion" }));
    await loaded();
    expect(stage().querySelector('[data-fx="burst"]')!.getAttribute("points")).toBe("");
  });

  it("closes both fighters in for a grapple: stepping to its contact leaves each nearer the other, and holding on", async () => {
    show(make(0.8, factors, [beat("approach", "Lion"), beat("grapple", "Lion")], { kind: "favored", animal: "Lion" }));
    await loaded();
    const apart = { red: standsAt("red"), blue: standsAt("blue"), gap: between() };
    expect(apart.gap).toBeGreaterThan(40);
    next();
    expect(stage()).toHaveAttribute("data-action", "grapple");
    expect(banner()).toHaveTextContent("LION GRAPPLES");
    // The red corner is on the left: it comes in to the right, and the blue one, which is being held, gives ground to the left.
    expect(standsAt("red") - apart.red).toBeGreaterThan(20);
    expect(apart.blue - standsAt("blue")).toBeGreaterThan(10);
    expect(between()).toBeLessThanOrEqual(2);
  });

  it("holds still poses under reduced motion: no shake, no dust or speed lines, and the banner and captions as before", async () => {
    show(favoredLion, true);
    await loaded();
    next(); // bite
    expect(stage()).toHaveAttribute("data-motion", "reduced");
    expect(screen.getByTestId("rig-scene")).toHaveAttribute("transform", "translate(0 0)");
    for (const kind of ["dust", "dash"]) for (const el of stage().querySelectorAll(`[data-fx="${kind}"]`)) expect(el.getAttribute("points")).toBe("");
    expect(banner()).toHaveTextContent("LION BITES");
    next(); // dodge
    expect(banner()).toHaveTextContent("GRIZZLY BEAR DODGES");
    expect(screen.getByTestId("turn-indicator")).toHaveTextContent("Grizzly bear's turn");
  });
});

describe("edge meter", () => {
  const meter = () => screen.getByTestId("edge-meter");
  const caption = () => screen.getByTestId("edge-caption");

  it("starts centered, reveals factors on their beats, and steps back with the beats", () => {
    show(favoredLion);
    // 3 factors over 5 beats land on beats 1, 3, 4; the non-scoring bite lands first
    expect(meter()).toHaveAttribute("data-position", "0");
    expect(meter()).toHaveAttribute("data-lean", "even");
    expect(meter()).toHaveAccessibleName("Edge: too close to call");
    next();
    expect(caption()).toHaveTextContent("Bite: not compared");
    expect(meter()).toHaveAttribute("data-position", "0");
    next(); // no factor on beat 2: caption stays on the latest factor
    expect(caption()).toHaveTextContent("Bite: not compared");
    next();
    expect(caption()).toHaveTextContent("Size favors Lion");
    expect(Number(meter().getAttribute("data-position"))).toBeCloseTo(0.4);
    expect(meter()).toHaveAttribute("data-lean", "red");
    expect(meter()).toHaveAccessibleName("Edge: Lion");
    next();
    expect(caption()).toHaveTextContent("Floor: Lion hampered in shallows");
    expect(Number(meter().getAttribute("data-position"))).toBeCloseTo(0.8 / 3);
    expect(meter()).toHaveAttribute("data-lean", "red");
    prev(); prev(); prev(); prev();
    expect(meter()).toHaveAttribute("data-position", "0");
    expect(meter()).toHaveAccessibleName("Edge: too close to call");
  });

  it("ends on the blue side when the engine favors the blue corner", () => {
    show(make(-1.2, [{ name: "Size", value: -1.2, reason: "x" }], [beat("approach", "Lion"), beat("finish", "Grizzly bear")], { kind: "favored", animal: "Grizzly bear" }));
    next();
    expect(meter()).toHaveAttribute("data-lean", "blue");
    expect(meter()).toHaveAccessibleName("Edge: Grizzly bear");
    expect(Number(meter().getAttribute("data-position"))).toBeLessThan(0);
  });

  const pct = (el: HTMLElement, prop: "left" | "width") => parseFloat(el.style[prop]);
  const toEnd = () => { for (let i = 0; i < 4; i++) next(); };

  it("grows toward the red label (left) when A leads: marker left of center, fill ends at center", () => {
    show(favoredLion);
    toEnd();
    const marker = screen.getByTestId("edge-marker"), fill = screen.getByTestId("edge-fill");
    expect(pct(marker, "left")).toBeLessThan(50);
    expect(pct(fill, "left") + pct(fill, "width")).toBeCloseTo(50);
    expect(fill).toHaveClass("edge-fill-red");
  });

  it("mirrors for B: marker right of center, fill starts at center, blue", () => {
    show(make(-1.2, [{ name: "Size", value: -1.2, reason: "x" }], [beat("approach", "Lion"), beat("finish", "Grizzly bear")], { kind: "favored", animal: "Grizzly bear" }));
    next();
    const marker = screen.getByTestId("edge-marker"), fill = screen.getByTestId("edge-fill");
    expect(pct(marker, "left")).toBeGreaterThan(50);
    expect(pct(fill, "left")).toBeCloseTo(50);
    expect(fill).toHaveClass("edge-fill-blue");
  });

  it("sits within the band for an even result", () => {
    show(make(0.1, [{ name: "Size", value: 0.1, reason: "x" }], [beat("approach", "Lion"), beat("finish", null)], { kind: "even" }));
    next();
    expect(Math.abs(pct(screen.getByTestId("edge-marker"), "left") - 50)).toBeLessThan(5);
  });

  it("stays centered and dimmed, with an outcome caption, when no score exists", () => {
    show(make(null, [], [beat("approach", "Lion"), beat("finish", null)], { kind: "favored", animal: "Lion" }));
    next();
    expect(meter()).toHaveAttribute("data-state", "unscored");
    expect(meter()).toHaveAttribute("data-position", "0");
    expect(caption()).toHaveTextContent("Floor decides: Grizzly bear can't fight in shallows");
    expect(meter()).toHaveAccessibleName("Edge: not scored");
  });

  it("shows no numbers", () => {
    show(favoredLion);
    for (let i = 0; i < 4; i++) next();
    expect(within(meter()).queryByText(/\d/)).toBeNull();
    expect(screen.getByTestId("edge-meter-wrap").textContent).not.toMatch(/\d/);
  });

  it("announces only the factor caption, politely", () => {
    show(favoredLion);
    const live = screen.getByTestId("edge-caption");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveAttribute("role", "status");
  });

  it("is absent while the fight is pending", () => {
    show(null);
    expect(screen.queryByTestId("edge-meter")).not.toBeInTheDocument();
  });
});
