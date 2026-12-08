import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CornerSlot } from "./corner-slot";
import { animals } from "../../test/fixtures";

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
});
