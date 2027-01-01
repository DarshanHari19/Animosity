// A picture that cannot be drawn is a picture that is not there, not a page that is not there: when the drawing throws (a rig's own
// code, or measuring where its feet stand), that figure shows the named placeholder and everything around it carries on.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Animal } from "@workspace/api-client-react";
import traits from "../../../../api-server/server/traits.json";
import type { Selection } from "@/lib/arena";
import { FighterGrid } from "./fighter-grid";
import { StillFigure } from "./still-figure";
import { forgetStills } from "./still-load";
import { VsStage } from "./vs-stage";
import * as drawing from "./rig/still-kit";
import { hasRig } from "./rig/rigs/registry";

const actual = vi.hoisted(() => ({ RigFigure: null as unknown as typeof import("./rig/still-kit").RigFigure, rigFigureBottom: null as unknown as typeof import("./rig/still-kit").rigFigureBottom }));
vi.mock("./rig/still-kit", async (original) => {
  const real = await original<typeof import("./rig/still-kit")>();
  actual.RigFigure = real.RigFigure;
  actual.rigFigureBottom = real.rigFigureBottom;
  return { ...real, RigFigure: vi.fn(real.RigFigure), rigFigureBottom: vi.fn(real.rigFigureBottom) };
});

const roster = traits as unknown as Animal[];
const lion = { name: "Lion", primary_weapon: "bite" as const };
const tiger = { name: "Tiger", primary_weapon: "claws" as const };
const stateOf = (name: string) => screen.getByRole("img", { name }).closest("[data-still]")!.getAttribute("data-still");

/** The drawing throws for these animals, and only these. */
function breakDrawing(names: string[], where: "drawing" | "feet" = "drawing") {
  vi.mocked(drawing.RigFigure).mockImplementation(((props: { species: string }) => {
    if (where === "drawing" && names.includes(props.species)) throw new Error(`cannot draw ${props.species}`);
    return actual.RigFigure(props as never);
  }) as never);
  vi.mocked(drawing.rigFigureBottom).mockImplementation((species) => {
    if (where === "feet" && names.includes(species)) throw new Error(`cannot measure ${species}`);
    return actual.rigFigureBottom(species);
  });
}

beforeEach(() => {
  forgetStills();
  vi.mocked(drawing.RigFigure).mockImplementation(actual.RigFigure as never);
  vi.mocked(drawing.rigFigureBottom).mockImplementation(actual.rigFigureBottom);
  vi.spyOn(console, "error").mockImplementation(() => {}); // React reports what a boundary catches
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("a figure that throws while it is drawn", () => {
  it("shows the named placeholder and leaves its neighbour as a rig", async () => {
    breakDrawing(["Lion"]);
    render(<><StillFigure animal={lion} /><StillFigure animal={tiger} /></>);
    await waitFor(() => expect(stateOf("Tiger")).toBe("rig"), { timeout: 8000 });
    expect(stateOf("Lion")).toBe("fallback");
    expect(screen.getByRole("img", { name: "Lion" }).hasAttribute("data-body")).toBe(false);
    expect(screen.getByRole("img", { name: "Lion" }).querySelectorAll("polygon")).toHaveLength(0);
    expect(screen.getByRole("img", { name: "Lion" }).getAttribute("viewBox")).toBe("0 0 240 140");
  });

  it("does the same when it is measuring where the feet stand that throws", async () => {
    breakDrawing(["Lion"], "feet");
    render(<><StillFigure animal={lion} /><StillFigure animal={tiger} /></>);
    await waitFor(() => expect(stateOf("Tiger")).toBe("rig"), { timeout: 8000 });
    expect(stateOf("Lion")).toBe("fallback");
  });

  it("tries again for another animal, and for the same one when it is mounted afresh", async () => {
    breakDrawing(["Lion"]);
    const { rerender, unmount } = render(<StillFigure animal={lion} />);
    await waitFor(() => expect(stateOf("Lion")).toBe("fallback"), { timeout: 8000 });
    rerender(<StillFigure animal={tiger} />);
    await waitFor(() => expect(stateOf("Tiger")).toBe("rig"), { timeout: 8000 });
    unmount();
    breakDrawing([]);
    render(<StillFigure animal={lion} />);
    expect(stateOf("Lion")).toBe("rig");
  });
});

describe("the pages around a figure that throws", () => {
  it("keep the picker's buttons, picking, and the other rigs", async () => {
    breakDrawing(["Lion"]);
    const onPick = vi.fn();
    render(<FighterGrid list={roster} a="" b="" onPick={onPick} />);
    const group = screen.getByRole("group", { name: "Fighters" });
    // Every rigged animal but Lion is drawn; Lion, and any animal with no rig yet, is the placeholder.
    const rigged = roster.filter((x) => hasRig(x.name)).length;
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(rigged - 1), { timeout: 15000 });
    expect(document.querySelectorAll('[data-still="fallback"]')).toHaveLength(roster.length - rigged + 1);
    expect(within(group).getAllByRole("button")).toHaveLength(roster.length);
    fireEvent.click(within(group).getByRole("button", { name: "Lion" }));
    expect(onPick).toHaveBeenCalledWith("Lion");
  });

  it("keep the VS screen's controls, and the way on to the bout", async () => {
    breakDrawing(["Lion", "Hippopotamus"]);
    const find = (name: string) => roster.find((x) => x.name === name)!;
    const sel: Selection = { a: "Hippopotamus", b: "Lion", environment: "land", mode: "forced_fight" };
    const onRing = vi.fn(), onCall = vi.fn();
    render(<VsStage sel={sel} red={find("Hippopotamus")} blue={find("Lion")} call={null} onCall={onCall} onRing={onRing} onChange={() => {}} />);
    await waitFor(() => expect(document.querySelectorAll('[data-still="fallback"]')).toHaveLength(2), { timeout: 8000 });
    fireEvent.click(screen.getByTestId("call-a"));
    expect(onCall).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getByTestId("button-ring"));
    expect(onRing).toHaveBeenCalledTimes(1);
  });
});
