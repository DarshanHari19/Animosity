import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Beat } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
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

afterEach(cleanup);

describe("hit marks and reactions", () => {
  it("builds marks on the target and removes them when stepping back or restarting", async () => {
    await show();
    expect(marks("blue")).toHaveLength(0);
    next(); // Lion bites Bear
    expect(marks("blue")).toHaveLength(1);
    expect(kinds("blue")).toEqual(["scratch"]);
    expect(marks("red")).toHaveLength(0);
    next(); // Bear charges Lion: the favored side gets marked too
    expect(marks("red")).toHaveLength(1);
    expect(kinds("red")).toEqual(["scuff"]);
    next(); // grapple on Bear
    expect(marks("blue")).toHaveLength(2);
    prev();
    expect(marks("blue")).toHaveLength(1);
    next(); next();
    expect(marks("blue")).toHaveLength(2); // finish adds none
    fireEvent.click(screen.getByTestId("button-replay"));
    expect(marks("blue")).toHaveLength(0);
    expect(marks("red")).toHaveLength(0);
  }, 30_000);

  it("shows the contact of a hit as a burst where it lands", async () => {
    await show();
    next();
    expect(screen.getByTestId("rig-stage").querySelector('[data-fx="burst"]')!.getAttribute("points")).not.toBe("");
  }, 30_000);

  it("keeps the marks under reduced motion, held with the rest of the still", async () => {
    await show(true);
    next();
    expect(marks("blue")).toHaveLength(1);
    expect(screen.getByTestId("rig-stage")).toHaveAttribute("data-motion", "reduced");
  }, 30_000);

  it("draws a bite as a scratch and a charge as a scuff, on the animal it landed on", async () => {
    await show();
    next(); next(); // bite on blue (scratch), charge on red (scuff)
    expect(kinds("blue")).toEqual(["scratch"]);
    expect(kinds("red")).toEqual(["scuff"]);
  }, 30_000);

  it("shows no marks in a mirror match, where nobody can be said to have been hit", async () => {
    render(<BoutStage sel={{ ...sel, b: red.name }} red={red} blue={red} response={{ ...responseFixture(), beats }} error={null} onRetry={() => {}}
      reducedMotion={false} onVerdict={() => {}} onChange={() => {}} />);
    fireEvent.click(screen.getByTestId("button-play-pause"));
    await screen.findByTestId("rig-stage", undefined, { timeout: 20_000 });
    next(); next(); next();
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
