import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Beat } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
import { renderedMarks, renderedPolygons, signedSeparation } from "./rig/dom";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

vi.mock("./rig/rig.css", () => ({}));

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const sel: Selection = { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" };
const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `t ${action}`, facts_used: [] });
const beats = [beat("approach", "Lion"), beat("bite", "Lion"), beat("charge", "Grizzly bear"), beat("grapple", "Lion"), beat("finish", "Lion")];

// The marks are drawn on the animals by the rig stage, which is fetched on its own: wait for it before stepping.
async function show(reducedMotion = false) {
  render(<BoutStage sel={sel} red={red} blue={blue} response={{ ...responseFixture(), beats }} error={null} onRetry={() => {}}
    reducedMotion={reducedMotion} onVerdict={() => {}} onChange={() => {}} />);
  fireEvent.click(screen.getByTestId("button-play-pause"));
  await screen.findByTestId("rig-stage", undefined, { timeout: 20_000 });
}
const next = () => fireEvent.click(screen.getByTestId("button-next"));
const prev = () => fireEvent.click(screen.getByTestId("button-prev"));
const marks = (side: string) => [...screen.getByTestId("rig-stage").querySelectorAll(`[data-side="${side}"] [data-mark]:not([display])`)];
const kinds = (side: string) => marks(side).map((m) => m.getAttribute("data-mark"));

/** Every polygon of every mark showing on a side is on that animal: at least one corner of it lies within the body as drawn. */
const markedOn = (side: "red" | "blue", kind?: string) => {
  const body = renderedPolygons(screen.getByTestId("rig-stage"), side);
  const polygons = renderedMarks(screen.getByTestId("rig-stage"), side, kind);
  expect(polygons.length, `${kind ?? "marks"} showing on ${side}`).toBeGreaterThan(0);
  for (const polygon of polygons) {
    expect(Math.min(...polygon.map((corner) => signedSeparation(corner, body))), `a ${kind ?? "mark"} polygon lies on the ${side} body`).toBeLessThanOrEqual(0);
  }
};

afterEach(cleanup);

describe("hit marks and reactions", () => {
  it("builds marks on the target and removes them when stepping back or restarting", async () => {
    await show();
    expect(marks("blue")).toHaveLength(0);
    next(); // Lion bites Bear
    expect(marks("blue")).toHaveLength(1);
    expect(kinds("blue")).toEqual(["scratch"]);
    markedOn("blue", "scratch");
    expect(marks("red")).toHaveLength(0);
    next(); // Bear charges Lion: the favored side gets marked too
    expect(marks("red")).toHaveLength(1);
    expect(kinds("red")).toEqual(["scuff"]);
    markedOn("red", "scuff");
    next(); // grapple on Bear
    expect(marks("blue")).toHaveLength(2);
    markedOn("blue");
    prev();
    expect(marks("blue")).toHaveLength(1);
    next(); next();
    expect(marks("blue")).toHaveLength(2); // finish adds none
    fireEvent.click(screen.getByTestId("button-replay"));
    expect(marks("blue")).toHaveLength(0);
    expect(marks("red")).toHaveLength(0);
  }, 30_000);

  /** The burst as drawn: its corners, their middle, and the area they enclose. */
  const burst = () => {
    const points = (screen.getByTestId("rig-stage").querySelector('[data-fx="burst"]')!.getAttribute("points") ?? "").trim().split(/\s+/).filter(Boolean)
      .map((pair) => pair.split(",").map(Number) as [number, number]);
    const middle: [number, number] = [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
    const area = Math.abs(points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]!; return sum + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    const opacity = (fx: string) => Number(screen.getByTestId("rig-stage").querySelector(`[data-fx="${fx}"]`)!.getAttribute("opacity"));
    return { points, middle, area, opacity: opacity("burst"), coreOpacity: opacity("burst-core") };
  };
  const fromBody = (side: "red" | "blue", at: [number, number]) => signedSeparation(at, renderedPolygons(screen.getByTestId("rig-stage"), side));

  it("shows the contact of a hit as a burst with real shape, on the animal it landed on", async () => {
    await show();
    next(); // Lion bites Bear
    const bite = burst();
    expect(bite.opacity, "the burst can be seen").toBeGreaterThan(0);
    expect(bite.coreOpacity, "and so can its core").toBeGreaterThan(0);
    expect(bite.points.length).toBeGreaterThanOrEqual(8);
    expect(bite.area).toBeGreaterThan(50);
    // At the strike point: on or against the body of the animal that was bitten.
    expect(fromBody("blue", bite.middle)).toBeLessThanOrEqual(8);
    next(); // Bear charges Lion
    const charge = burst();
    expect(charge.opacity).toBeGreaterThan(0);
    expect(charge.area).toBeGreaterThan(50);
    expect(fromBody("red", charge.middle)).toBeLessThanOrEqual(8);
    // And it moved: the two blows did not land in the same place.
    expect(Math.hypot(charge.middle[0] - bite.middle[0], charge.middle[1] - bite.middle[1])).toBeGreaterThan(20);
  }, 30_000);

  it("keeps the marks under reduced motion, held with the rest of the still", async () => {
    await show(true);
    next();
    expect(marks("blue")).toHaveLength(1);
    markedOn("blue", "scratch");
    expect(screen.getByTestId("rig-stage")).toHaveAttribute("data-motion", "reduced");
  }, 30_000);

  it("draws a bite as a scratch and a charge as a scuff, on the animal it landed on", async () => {
    await show();
    next(); next(); // bite on blue (scratch), charge on red (scuff)
    expect(kinds("blue")).toEqual(["scratch"]);
    expect(kinds("red")).toEqual(["scuff"]);
    markedOn("blue", "scratch");
    markedOn("red", "scuff");
  }, 30_000);

  it("shows no marks in a mirror match, where nobody can be said to have been hit", async () => {
    render(<BoutStage sel={{ ...sel, b: red.name }} red={red} blue={red} response={{ ...responseFixture(), beats }} error={null} onRetry={() => {}}
      reducedMotion={false} onVerdict={() => {}} onChange={() => {}} />);
    fireEvent.click(screen.getByTestId("button-play-pause"));
    await screen.findByTestId("rig-stage", undefined, { timeout: 20_000 });
    next(); next();
    expect(marks("red")).toHaveLength(0);
    expect(marks("blue")).toHaveLength(0);
    // A blow still lands, with the same burst, against one of the two: nobody is marked, but the impact is drawn.
    const hit = burst();
    expect(hit.opacity, "the impact can be seen").toBeGreaterThan(0);
    expect(hit.area).toBeGreaterThan(50);
    expect(Math.min(fromBody("red", hit.middle), fromBody("blue", hit.middle))).toBeLessThanOrEqual(8);
    next();
    expect(marks("red")).toHaveLength(0);
    expect(marks("blue")).toHaveLength(0);
  }, 30_000);

  it("shows no numbers or bars with the marks", async () => {
    await show();
    next(); next(); next();
    expect(screen.getByTestId("arena-stage").textContent).not.toMatch(/\d/);
    expect(screen.queryByRole("progressbar")).toBeNull();
  }, 30_000);
});
