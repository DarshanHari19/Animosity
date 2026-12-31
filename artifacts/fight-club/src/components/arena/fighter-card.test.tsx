import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import { FighterCard } from "./fighter-card";
import { animals } from "../../test/fixtures";
import { parseGridTracks } from "../../test/css";
import { forgetStills } from "./still-load";
import * as kit from "./rig/rigs/registry";

const actual = vi.hoisted(() => ({ loadRigs: null as null | ((names: readonly string[]) => Promise<void>) }));
vi.mock("./rig/rigs/registry", async (original) => {
  const real = await original<typeof import("./rig/rigs/registry")>();
  actual.loadRigs = real.loadRigs;
  return { ...real, loadRigs: vi.fn(real.loadRigs) };
});

beforeEach(() => {
  forgetStills();
  vi.mocked(kit.loadRigs).mockImplementation(actual.loadRigs!);
});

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

  it("labels tier 2 and tier 3 values and treats a null tier as No reliable source", () => {
    const a: Animal = {
      ...lion, bite_force_n: 1315,
      field_sources: { mass_kg: { citation: "x (2000)", tier: 3 }, bite_force_n: { citation: "y (2001)", tier: 2 } },
    };
    const { rerender } = render(<FighterCard animal={a} />);
    expect(screen.getByTestId("stat-weight-lion")).toHaveTextContent("Reference summary");
    expect(screen.getByTestId("stat-bite-lion")).toHaveTextContent("Modeled estimate");
    rerender(<FighterCard animal={{ ...a, field_sources: { mass_kg: { citation: "x (2000)", tier: null } } }} />);
    expect(screen.getByTestId("stat-weight-lion")).toHaveTextContent("No reliable source");
  });

  it("names the card with an h2 and hides the drawing from assistive tech", () => {
    render(<FighterCard animal={lion} />);
    expect(screen.getByRole("heading", { level: 2, name: "Lion" })).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("renders a URL-less citation as plain text and warns that links open a new tab", () => {
    const withUrl = { myth: { claim: "c", finding: "f", citation: "Plain Paper (2007), Ecology 88." } };
    const { rerender } = render(<FighterCard animal={lion} content={withUrl} />);
    const myth = screen.getByTestId("card-myth-lion");
    expect(within(myth).queryByRole("link")).toBeNull();
    expect(myth).toHaveTextContent("Plain Paper (2007), Ecology 88.");
    rerender(<FighterCard animal={lion} content={{ myth: { ...withUrl.myth, citation: "P (2007): https://doi.org/10.1/x" } }} />);
    expect(within(screen.getByTestId("card-myth-lion")).getByRole("link")).toHaveAccessibleName(/opens in a new tab/);
  });

  it("renders no nickname element when content has none", () => {
    render(<FighterCard animal={lion} content={{}} />);
    expect(screen.queryByTestId("text-nickname-lion")).toBeNull();
  });

  it("renders home floors as separate chips", () => {
    const multi: Animal = { ...lion, environments: { land: "full", shallow_water: "full", deep_water: "cannot" } };
    render(<FighterCard animal={multi} />);
    expect(screen.getAllByTestId(/^chip-floor-lion-/)).toHaveLength(2);
    expect(screen.getByTestId("stat-floors-lion")).toHaveTextContent("On land");
  });

  it("stacks the Home floors label above its chips but keeps other rows label-left", () => {
    render(<FighterCard animal={lion} />);
    expect(parseGridTracks(screen.getByTestId("stat-floors-lion").style.gridTemplateColumns)).toEqual([{ minPx: 0, fr: 1 }]);
    expect(screen.getByTestId("stat-weight-lion").style.gridTemplateColumns).toMatch(/^108px/);
  });

  it("shows one Source line, with a 44px link when there is a URL and plain text otherwise", () => {
    const withUrl = { myth: { claim: "c", finding: "f", citation: "Erickson et al. (2012), PLoS ONE 7:e31781: https://doi.org/10.1371/journal.pone.0031781" } };
    const { rerender } = render(<FighterCard animal={lion} content={withUrl} />);
    const line = screen.getByTestId("text-source-lion");
    expect(line).toHaveTextContent(/^Source: Erickson et al\. \(2012\), PLoS ONE 7:e31781/);
    const link = within(line).getByRole("link");
    expect(link).toHaveAttribute("href", "https://doi.org/10.1371/journal.pone.0031781");
    expect(link.style.minHeight).toBe("44px");
    rerender(<FighterCard animal={lion} content={{ myth: { claim: "c", finding: "f", citation: "Plain Paper (2007), Ecology 88." } }} />);
    expect(screen.getByTestId("text-source-lion")).toHaveTextContent("Source: Plain Paper (2007), Ecology 88.");
    expect(within(screen.getByTestId("text-source-lion")).queryByRole("link")).toBeNull();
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

  it("draws the fighter as a rig still, hidden from assistive tech, loading only that animal", async () => {
    render(<FighterCard animal={lion} />);
    const card = screen.getByTestId("card-fighter-lion");
    expect(card.querySelector('[data-still="loading"]')).not.toBeNull();
    await waitFor(() => expect(card.querySelector('[data-still="rig"]')).not.toBeNull(), { timeout: 8000 });
    expect(card.querySelector("[data-still]")!.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(vi.mocked(kit.loadRigs).mock.calls.flatMap(([names]) => [...names])).toEqual(["Lion"]);
  });

  it("shows the named placeholder when the rigs cannot be loaded", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    render(<FighterCard animal={lion} />);
    await waitFor(() => expect(screen.getByTestId("card-fighter-lion").querySelector('[data-still="fallback"]')).not.toBeNull(), { timeout: 8000 });
    expect(screen.getByRole("heading", { level: 2, name: "Lion" })).toBeInTheDocument();
  });
});
