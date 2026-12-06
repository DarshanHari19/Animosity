import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import { FighterCard } from "./fighter-card";
import { animals } from "../../test/fixtures";

const lion: Animal = {
  ...animals[0]!,
  name: "Lion",
  mass_kg: 188,
  bite_force_n: null,
  environments: { land: "full", shallow_water: "hampered", deep_water: "cannot" },
  field_sources: { mass_kg: { citation: "Haas, Hayssen & Krausman (2005), Mammalian Species 762.", tier: 1 } },
};

describe("FighterCard", () => {
  it("shows weight with its tier label", () => {
    render(<FighterCard animal={lion} />);
    expect(screen.getByTestId("stat-weight-lion")).toHaveTextContent("188 kg");
    expect(screen.getByTestId("stat-weight-lion")).toHaveTextContent("Measured");
  });

  it("shows a missing bite as No sourced value with No reliable source", () => {
    render(<FighterCard animal={lion} />);
    const bite = screen.getByTestId("stat-bite-lion");
    expect(bite).toHaveTextContent("No sourced value");
    expect(bite).toHaveTextContent("No reliable source");
    expect(bite).not.toHaveTextContent(/null|undefined|tier/i);
  });

  it("lists only full-strength floors as home floors", () => {
    render(<FighterCard animal={lion} />);
    expect(screen.getByTestId("stat-floors-lion")).toHaveTextContent("On land");
    expect(screen.getByTestId("stat-floors-lion")).not.toHaveTextContent(/shallows|deep water/i);
  });

  it("renders no nickname element when content has none", () => {
    render(<FighterCard animal={lion} content={{}} />);
    expect(screen.queryByTestId("text-nickname-lion")).toBeNull();
  });

  it("renders the nickname when present", () => {
    render(<FighterCard animal={lion} content={{ nickname: "Test Name" }} />);
    expect(screen.getByTestId("text-nickname-lion")).toHaveTextContent("Test Name");
  });

  it("renders the myth with a source link when present, and nothing when absent", () => {
    const content = {
      myth: {
        claim: "A claim.",
        finding: "A finding.",
        citation: "Christiansen & Wroe (2007): https://doi.org/10.1890/06-0103",
      },
    };
    const { rerender } = render(<FighterCard animal={lion} content={content} />);
    const myth = screen.getByTestId("card-myth-lion");
    expect(within(myth).getByRole("link")).toHaveAttribute("href", "https://doi.org/10.1890/06-0103");
    rerender(<FighterCard animal={lion} />);
    expect(screen.queryByTestId("card-myth-lion")).toBeNull();
  });
});
