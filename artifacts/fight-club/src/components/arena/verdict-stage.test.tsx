import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { VerdictStage } from "./verdict-stage";
import { animals, responseFixture } from "../../test/fixtures";

const [lion, grizzly] = animals as [typeof animals[number], typeof animals[number]];
const sel = { a: "Lion", b: "Grizzly bear", environment: "land", mode: "forced_fight" } as const;

describe("Swap the floor group", () => {
  it("is a labelled group holding exactly the other two floors", () => {
    const onSwap = vi.fn();
    render(<VerdictStage sel={sel} red={lion} blue={grizzly} response={responseFixture()} call={null} onSwap={onSwap} onNew={() => undefined} />);
    expect(screen.getByTestId("label-swap")).toHaveTextContent("Try another floor:");
    const group = screen.getByRole("group", { name: "Try another floor:" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["In shallows", "In deep water"]);
    fireEvent.click(buttons[1]!);
    expect(onSwap).toHaveBeenCalledWith({ ...sel, environment: "deep_water" });
  });
});
