import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DailyCard } from "./daily-card";
import { boutForIndex, dailyIndex } from "@/lib/daily";
import type { Animal } from "@workspace/api-client-react";
import { animals } from "../../test/fixtures";

describe("DailyCard", () => {
  it("draws both fighters with their names and keeps the headline text for screen readers", () => {
    const bout = boutForIndex(dailyIndex(new Date()));
    const list = [bout.a, bout.b].map((name) => ({ ...animals[0]!, name }) as Animal);
    render(<DailyCard list={list} onOpen={() => {}} />);
    expect(screen.getByTestId("text-daily-bout")).toHaveTextContent(`${bout.a} vs ${bout.b}`);
    const card = screen.getByTestId("card-daily");
    expect(within(card).getByTestId("daily-figure-a")).toBeInTheDocument();
    expect(within(card).getByTestId("daily-figure-b")).toBeInTheDocument();
    expect(within(card).getByTestId("daily-name-a")).toHaveTextContent(bout.a);
    expect(within(card).getByTestId("daily-name-b")).toHaveTextContent(bout.b);
  });
});
