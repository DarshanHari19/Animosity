import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Beat, FightResponse } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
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

describe("action effects", () => {
  it("marks the actor and the target for each action", () => {
    show(favoredLion);
    // beat 0: approach by Lion (red)
    expect(screen.getByTestId("figure-red")).toHaveAttribute("data-role", "actor");
    expect(screen.getByTestId("figure-red")).toHaveAttribute("data-action", "approach");
    expect(screen.getByTestId("figure-blue")).toHaveAttribute("data-role", "target");
    next(); // bite
    expect(screen.getByTestId("figure-red")).toHaveAttribute("data-action", "bite");
    expect(screen.getByTestId("fx-red")).toHaveClass("fx-snap");
    expect(screen.getByTestId("fx-blue")).toHaveClass("fx-shake");
    expect(screen.getByTestId("fx-impact-blue")).toBeInTheDocument();
    expect(screen.queryByTestId("fx-impact-red")).not.toBeInTheDocument();
    next(); // dodge by blue
    expect(screen.getByTestId("fx-blue")).toHaveClass("fx-hop");
    expect(screen.getByTestId("fx-ghost-blue")).toBeInTheDocument();
    expect(screen.queryByTestId("fx-impact-blue")).not.toBeInTheDocument();
    next(); // charge by blue
    expect(screen.getByTestId("fx-blue")).toHaveClass("fx-dash");
    expect(screen.queryByTestId("fx-ghost-blue")).not.toBeInTheDocument();
  });

  it("closes both figures in on a grapple", () => {
    show(make(0.8, factors, [beat("approach", "Lion"), beat("grapple", "Lion")], { kind: "favored", animal: "Lion" }));
    next();
    expect(screen.getByTestId("fx-red")).toHaveClass("fx-clinch");
    expect(screen.getByTestId("fx-blue")).toHaveClass("fx-clinch");
  });

  it("has no movement classes under reduced motion, only static markers and labels", () => {
    show(favoredLion, true);
    next(); // bite
    for (const id of ["fx-red", "fx-blue"]) expect(screen.getByTestId(id).className).not.toMatch(/fx-/);
    expect(screen.getByTestId("figure-blue")).toHaveAttribute("data-motion", "reduced");
    expect(screen.getByTestId("fx-impact-blue").getAttribute("class")).not.toContain("fx-impact-anim");
    expect(screen.getByTestId("text-action-banner")).toHaveTextContent("LION BITES");
    next(); // dodge: no afterimage without motion
    expect(screen.queryByTestId("fx-ghost-blue")).not.toBeInTheDocument();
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
