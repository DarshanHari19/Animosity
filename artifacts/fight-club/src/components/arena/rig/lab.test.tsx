// The lab rehearses the wiring: everything on screen has to follow one playhead.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BEAT_MS, PHASE_MS } from "./clock";
import RigLab from "./lab";

vi.mock("./rig.css", () => ({}));

afterEach(() => window.history.replaceState(null, "", "/"));

const text = (id: string) => screen.queryByTestId(id)?.textContent ?? null;
const scrub = (ms: number) => fireEvent.change(screen.getByTestId("scrub"), { target: { value: String(ms) } });
const open = (query: string) => {
  window.history.replaceState(null, "", `/lab?${query}`);
  render(<RigLab />);
};

describe("rig lab", () => {
  it("drives the narration, the meter, the ring call and the marks from the scrubbed playhead", () => {
    open("red=Lion&blue=Saltwater+crocodile&env=land&mode=forced_fight");
    act(() => { fireEvent.click(screen.getByTestId("play-full")); });
    act(() => { fireEvent.click(screen.getByTestId("toggle-play")); });
    const at = (ms: number) => {
      act(() => { scrub(ms); });
      return {
        beat: text("text-progress"), line: text("text-beat"), meter: screen.getByTestId("edge-marker").style.left,
        call: text("call-banner"), marks: document.querySelectorAll("[data-mark]:not([display])").length,
      };
    };
    const first = at(100);
    expect(first.beat).toMatch(/^Beat 1 of /);
    expect(first.marks).toBe(0);
    const third = at(2 * BEAT_MS + PHASE_MS);
    expect(third.beat).toMatch(/^Beat 3 of /);
    expect(third.line).not.toBe(first.line);
    expect(third.marks).toBeGreaterThan(0);
    // Going back gives back exactly what was there.
    expect(at(100)).toEqual(first);
  });

  it("takes the first drag of the scrub bar while the bout is playing", () => {
    open("red=Lion&blue=Saltwater+crocodile&env=land&mode=forced_fight");
    act(() => { fireEvent.click(screen.getByTestId("play-full")); });
    expect(screen.getByTestId("toggle-play").textContent).toBe("Pause");
    act(() => { scrub(2 * BEAT_MS + PHASE_MS); });
    expect(text("text-progress")).toMatch(/^Beat 3 of /);
    expect(screen.getByTestId("toggle-play").textContent).toBe("Play");
  });

  it("says who the engine favoured only once the bout is over, and restarts", () => {
    open("red=Lion&blue=Saltwater+crocodile&env=land&mode=forced_fight");
    act(() => { fireEvent.click(screen.getByTestId("play-full")); });
    act(() => { fireEvent.click(screen.getByTestId("toggle-play")); });
    expect(text("verdict")).toBeNull();
    act(() => { scrub(1e9); });
    expect(text("verdict")).toBeTruthy();
    act(() => { fireEvent.click(screen.getByTestId("restart")); });
    expect(text("verdict")).toBeNull();
    expect(screen.getByTestId("toggle-play").textContent).toBe("Pause");
  });

  it("plays a grapple with neither side acting as a lock-up", () => {
    open("red=Lion&blue=Gorilla&env=land&mode=forced_fight");
    act(() => { fireEvent.click(screen.getByTestId("actor-neither")); });
    expect(screen.getByTestId("actor-neither").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("actor-red").getAttribute("aria-pressed")).toBe("false");
    act(() => { fireEvent.click(screen.getByTestId("play-grapple")); });
    act(() => { scrub(1500); });
    expect(screen.getByTestId("rig-stage")).toBeTruthy();
  });

  it("steps through beats and follows the floor picked", () => {
    open("red=Orca&blue=Saltwater+crocodile&env=deep_water&mode=realistic");
    act(() => { fireEvent.click(screen.getByTestId("play-full")); });
    act(() => { fireEvent.click(screen.getByTestId("toggle-play")); });
    act(() => { scrub(0); });
    act(() => { fireEvent.click(screen.getByTestId("step-forward")); });
    expect(text("text-progress")).toMatch(/^Beat 2 of /);
    expect(screen.getByTestId("rig-water")).toBeTruthy();
    act(() => { fireEvent.change(screen.getByTestId("pick-env"), { target: { value: "land" } }); });
    expect(screen.queryByTestId("rig-water")).toBeNull();
  });
});
