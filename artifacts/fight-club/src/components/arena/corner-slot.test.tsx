import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CornerSlot } from "./corner-slot";
import { animals } from "../../test/fixtures";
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

const lion = animals[0]!;
const base = { side: "a" as const, disabled: false, environment: "land" as const };

describe("CornerSlot", () => {
  it("activates from anywhere on the card, but not from the clear control", () => {
    const onActivate = vi.fn(); const onClear = vi.fn();
    render(<CornerSlot {...base} animal={lion} active onActivate={onActivate} onClear={onClear} />);
    fireEvent.click(screen.getByTestId("slot-cue-a"));
    fireEvent.click(screen.getByTestId("text-weight-a"));
    fireEvent.click(screen.getByTestId("text-level-a"));
    expect(onActivate).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByTestId("button-clear-a"));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledTimes(3);
  });

  it("never nests a button inside a button", () => {
    render(<CornerSlot {...base} animal={lion} active onActivate={() => {}} onClear={() => {}} />);
    expect(document.querySelector("button button")).toBeNull();
    expect(screen.getByTestId("slot-a")).toContainElement(screen.getByTestId("text-style-a"));
  });

  it("shows the fighter's drawing only when a fighter is chosen", () => {
    const { rerender } = render(<CornerSlot {...base} animal={undefined} active onActivate={() => {}} onClear={() => {}} />);
    expect(screen.queryByTestId("slot-figure-a")).toBeNull();
    rerender(<CornerSlot {...base} animal={lion} active onActivate={() => {}} onClear={() => {}} />);
    expect(screen.getByTestId("slot-figure-a")).toBeInTheDocument();
  });

  it("words the cue by whether the active corner is empty or filled", () => {
    const { rerender } = render(<CornerSlot {...base} animal={undefined} active onActivate={() => {}} onClear={() => {}} />);
    expect(screen.getByTestId("slot-cue-a")).toHaveTextContent("Pick from the grid below");
    rerender(<CornerSlot {...base} animal={lion} active onActivate={() => {}} onClear={() => {}} />);
    expect(screen.getByTestId("slot-cue-a")).toHaveTextContent("Tap a fighter to replace");
    rerender(<CornerSlot {...base} animal={lion} active={false} onActivate={() => {}} onClear={() => {}} />);
    expect(screen.queryByTestId("slot-cue-a")).toBeNull();
  });

  it("does not activate when disabled", () => {
    const onActivate = vi.fn();
    render(<CornerSlot {...base} animal={lion} active={false} disabled onActivate={onActivate} onClear={() => {}} />);
    fireEvent.click(screen.getByTestId("text-weight-a"));
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("disables the clear control with the slot", () => {
    const onClear = vi.fn();
    render(<CornerSlot {...base} animal={lion} active={false} disabled onActivate={() => {}} onClear={onClear} />);
    expect(screen.getByTestId("button-clear-a")).toBeDisabled();
    fireEvent.click(screen.getByTestId("button-clear-a"));
    expect(onClear).not.toHaveBeenCalled();
  });

  it("names the card button by corner and fighter, and hides the drawing from assistive tech", () => {
    render(<CornerSlot {...base} animal={lion} active onActivate={() => {}} onClear={() => {}} />);
    expect(screen.getByRole("button", { name: /red corner lion/i })).toBe(screen.getByTestId("slot-a"));
    expect(screen.getByTestId("slot-figure-a")).toHaveAttribute("aria-hidden", "true");
  });

  it("returns focus to the card button after clear", () => {
    render(<CornerSlot {...base} animal={lion} active onActivate={() => {}} onClear={() => {}} />);
    fireEvent.click(screen.getByTestId("button-clear-a"));
    expect(document.activeElement).toBe(screen.getByTestId("slot-a"));
  });

  it("draws the chosen fighter as a rig still, mirrored in the blue corner, and loads only that animal", async () => {
    const { rerender } = render(<CornerSlot {...base} side="b" animal={lion} active onActivate={() => {}} onClear={() => {}} />);
    const figure = screen.getByTestId("slot-figure-b");
    expect(figure.querySelector('[data-still="loading"]')).not.toBeNull();
    await waitFor(() => expect(figure.querySelector('[data-still="rig"]')).not.toBeNull(), { timeout: 8000 });
    expect(figure.querySelector("svg > g")!.getAttribute("transform")).toBe("translate(240 0) scale(-1 1)");
    expect(figure.querySelector("svg")).toHaveAccessibleName("Lion");
    expect(vi.mocked(kit.loadRigs).mock.calls.flatMap(([names]) => [...names])).toEqual(["Lion"]);
    rerender(<CornerSlot {...base} side="b" animal={animals[1]} active onActivate={() => {}} onClear={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("slot-figure-b").querySelector('[data-still="rig"]')).toHaveAttribute("data-still", "rig"), { timeout: 8000 });
    expect(screen.getByTestId("slot-figure-b").querySelector("svg")).toHaveAccessibleName("Grizzly bear");
  });

  it("loads nothing for an empty corner", () => {
    render(<CornerSlot {...base} animal={undefined} active onActivate={() => {}} onClear={() => {}} />);
    expect(kit.loadRigs).not.toHaveBeenCalled();
  });

  it("keeps the card usable and drawn when the rigs cannot be loaded", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    render(<CornerSlot {...base} animal={lion} active onActivate={() => {}} onClear={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("slot-figure-a").querySelector('[data-still="fallback"]')).not.toBeNull(), { timeout: 8000 });
    expect(screen.getByRole("button", { name: /red corner lion/i })).toBe(screen.getByTestId("slot-a"));
  });
});
