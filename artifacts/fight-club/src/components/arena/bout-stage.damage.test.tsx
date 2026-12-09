import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Beat } from "@workspace/api-client-react";
import { BoutStage } from "./bout-stage";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const sel: Selection = { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" };
const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `t ${action}`, facts_used: [] });
const beats = [beat("approach", "Lion"), beat("bite", "Lion"), beat("charge", "Grizzly bear"), beat("grapple", "Lion"), beat("finish", "Lion")];

function show(reducedMotion = false) {
  render(<BoutStage sel={sel} red={red} blue={blue} response={{ ...responseFixture(), beats }} error={null} onRetry={() => {}}
    reducedMotion={reducedMotion} onVerdict={() => {}} onChange={() => {}} />);
  fireEvent.click(screen.getByTestId("button-play-pause"));
}
const next = () => fireEvent.click(screen.getByTestId("button-next"));
const prev = () => fireEvent.click(screen.getByTestId("button-prev"));
const marks = (side: string) => screen.queryAllByTestId(new RegExp(`^hit-mark-${side}-`));

afterEach(cleanup);

describe("hit marks and reactions", () => {
  it("builds marks on the target and removes them when stepping back or restarting", () => {
    show();
    expect(marks("blue")).toHaveLength(0);
    next(); // Lion bites Bear
    expect(marks("blue")).toHaveLength(1);
    expect(marks("blue")[0]).toHaveAttribute("data-kind", "scratch");
    expect(marks("red")).toHaveLength(0);
    next(); // Bear charges Lion: the favored side gets marked too
    expect(marks("red")).toHaveLength(1);
    expect(marks("red")[0]).toHaveAttribute("data-kind", "scuff");
    next(); // grapple on Bear
    expect(marks("blue")).toHaveLength(2);
    prev();
    expect(marks("blue")).toHaveLength(1);
    next(); next();
    expect(marks("blue")).toHaveLength(2); // finish adds none
    fireEvent.click(screen.getByTestId("button-replay"));
    expect(marks("blue")).toHaveLength(0);
    expect(marks("red")).toHaveLength(0);
  });

  it("flashes the target on a hit", () => {
    show();
    next();
    expect(screen.getByTestId("fx-blue")).toHaveClass("fx-flash");
    expect(screen.getByTestId("fx-red")).not.toHaveClass("fx-flash");
  });

  it("keeps marks but drops the flash and stagger under reduced motion", () => {
    show(true);
    next();
    expect(marks("blue")).toHaveLength(1);
    expect(screen.getByTestId("fx-blue").className).toBe("");
  });

  it("puts dust puffs on the ground line and keeps scratches on the body", () => {
    show();
    next(); next(); // bite on blue (scratch), charge on red (scuff)
    expect(parseFloat((marks("blue")[0] as unknown as HTMLElement).style.top)).toBeLessThan(70);
    expect(parseFloat((marks("red")[0] as unknown as HTMLElement).style.top)).toBeGreaterThan(80);
    for (const m of [...marks("blue"), ...marks("red")]) expect(m.getAttribute("preserveAspectRatio")).not.toBe("none");
  });

  it("shows no marks and no flash in a mirror match", () => {
    render(<BoutStage sel={{ ...sel, b: red.name }} red={red} blue={red} response={{ ...responseFixture(), beats }} error={null} onRetry={() => {}}
      reducedMotion={false} onVerdict={() => {}} onChange={() => {}} />);
    fireEvent.click(screen.getByTestId("button-play-pause"));
    next(); next(); next();
    expect(marks("red")).toHaveLength(0);
    expect(marks("blue")).toHaveLength(0);
    expect(screen.getByTestId("fx-red").className).not.toMatch(/fx-flash/);
    expect(screen.getByTestId("fx-blue").className).not.toMatch(/fx-flash/);
  });

  it("shows no numbers or bars with the marks", () => {
    show();
    next(); next(); next();
    expect(screen.getByTestId("arena-stage").textContent).not.toMatch(/\d/);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
