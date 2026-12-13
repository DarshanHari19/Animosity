import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Beat, FightResponse } from "@workspace/api-client-react";
import { CallBanner } from "./call-banner";
import { BoutStage } from "./bout-stage";
import { ANNOUNCER_STORAGE_KEY, readAnnouncerMuted, writeAnnouncerMuted } from "@/lib/announcer-storage";
import { animals, responseFixture } from "@/test/fixtures";
import type { Selection } from "@/lib/arena";

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

describe("CallBanner", () => {
  it("is decorative: aria-hidden, no live region", () => {
    render(<CallBanner call={{ event: "factor", text: "Size tells! Edge to red!" }} reducedMotion={false} />);
    const banner = screen.getByTestId("call-banner");
    expect(banner).toHaveAttribute("aria-hidden", "true");
    expect(banner).toHaveTextContent("Size tells! Edge to red!");
    expect(banner.closest("[aria-live]")).toBeNull();
    expect(banner.querySelector("[aria-live]")).toBeNull();
    expect(banner).not.toHaveAttribute("role");
  });
  it("animates in normally and applies no animation class under reduced motion", () => {
    const { unmount } = render(<CallBanner call={{ event: "bell", text: "It's fight night!" }} reducedMotion={false} />);
    expect(screen.getByTestId("call-banner").className).toContain("pop");
    unmount();
    render(<CallBanner call={{ event: "bell", text: "It's fight night!" }} reducedMotion />);
    expect(screen.getByTestId("call-banner").className).not.toMatch(/pop|call-in/);
  });
  it("keeps its row (so nothing jumps) but shows no banner when there is no call", () => {
    render(<CallBanner call={null} reducedMotion={false} />);
    expect(screen.queryByTestId("call-banner")).toBeNull();
    expect(screen.getByTestId("call-row")).toBeInTheDocument();
  });
});

describe("announcer mute storage", () => {
  it("defaults to on, remembers the choice under a versioned key, and survives bad data", () => {
    expect(readAnnouncerMuted()).toBe(false);
    writeAnnouncerMuted(true);
    expect(ANNOUNCER_STORAGE_KEY).toMatch(/\.v1$/);
    expect(JSON.parse(window.localStorage.getItem(ANNOUNCER_STORAGE_KEY)!)).toEqual({ version: 1, muted: true });
    expect(readAnnouncerMuted()).toBe(true);
    writeAnnouncerMuted(false);
    expect(readAnnouncerMuted()).toBe(false);
    window.localStorage.setItem(ANNOUNCER_STORAGE_KEY, "{nope");
    expect(readAnnouncerMuted()).toBe(false);
    window.localStorage.setItem(ANNOUNCER_STORAGE_KEY, JSON.stringify({ version: 2, muted: true }));
    expect(readAnnouncerMuted()).toBe(false);
  });
});

const [red, blue] = animals as [typeof animals[number], typeof animals[number]];
const sel: Selection = { a: red.name, b: blue.name, environment: "land", mode: "forced_fight" };
const beat = (action: Beat["action"], animal: string | null): Beat => ({ action, animal, text: `Fictional ${action}.`, facts_used: ["x"] });
const base = responseFixture({ kind: "favored", animal: "Lion" });
const response: FightResponse = {
  ...base,
  beats: [beat("approach", "Lion"), beat("bite", "Lion"), beat("dodge", "Grizzly bear"), beat("charge", "Grizzly bear"), beat("finish", "Lion")],
  result: { ...base.result, advantage_score: 0.8, factors: [
    { name: "Size", value: 1.2, reason: "Lion outweighs the Grizzly bear." },
    { name: "Bite force", value: 0, reason: "Not compared: a value is missing." },
    { name: "Environment", value: -0.4, reason: "Lion is hampered." },
  ] },
};
function show(reducedMotion = false) {
  render(<BoutStage sel={sel} red={red} blue={blue} response={response} error={null} onRetry={() => {}}
    reducedMotion={reducedMotion} onVerdict={() => {}} onChange={() => {}} />);
}

describe("BoutStage announcer", () => {
  it("shows the opening call, hidden from screen readers, and leaves the narration as the one live region", () => {
    show();
    const banner = screen.getByTestId("call-banner");
    expect(banner).toHaveAttribute("aria-hidden", "true");
    expect(banner.closest("[aria-live]")).toBeNull();
    const live = screen.getByTestId("panel-beat");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).not.toContainElement(banner);
  });
  it("follows the turn stepping, and stepping back returns the earlier call", () => {
    show();
    fireEvent.click(screen.getByTestId("button-play-pause"));
    const first = screen.getByTestId("call-banner").textContent;
    fireEvent.click(screen.getByTestId("button-next"));
    fireEvent.click(screen.getByTestId("button-next"));
    fireEvent.click(screen.getByTestId("button-next"));
    fireEvent.click(screen.getByTestId("button-prev"));
    fireEvent.click(screen.getByTestId("button-prev"));
    fireEvent.click(screen.getByTestId("button-prev"));
    expect(screen.getByTestId("call-banner").textContent).toBe(first);
  });
  it("names the favored animal on the final beat", () => {
    show();
    fireEvent.click(screen.getByTestId("button-play-pause"));
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByTestId("button-next"));
    const text = screen.getByTestId("call-banner").textContent!;
    expect(text).toContain("Lion");
    expect(text).not.toContain("Grizzly bear");
  });
  it("mutes with a toggle that is remembered; muted shows no banner but keeps the row so nothing moves", () => {
    show();
    const toggle = screen.getByTestId("button-announcer");
    // One constant label; pressed means the calls are on.
    expect(toggle).toHaveAttribute("aria-label", "Announcer calls");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-label", "Announcer calls");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("call-banner")).toBeNull();
    expect(screen.getByTestId("call-row")).toBeInTheDocument();
    expect(readAnnouncerMuted()).toBe(true);
    cleanup();
    show();
    expect(screen.getByTestId("button-announcer")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("call-banner")).toBeNull();
    expect(screen.getByTestId("call-row")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-announcer"));
    expect(screen.getByTestId("call-banner")).toBeInTheDocument();
    expect(readAnnouncerMuted()).toBe(false);
  });
  it("has no call row when narration is unavailable", () => {
    render(<BoutStage sel={sel} red={red} blue={blue} response={{ ...response, narration_status: "unavailable", beats: [] }} error={null}
      onRetry={() => {}} reducedMotion={false} onVerdict={() => {}} onChange={() => {}} />);
    expect(screen.queryByTestId("call-row")).toBeNull();
    cleanup();
    render(<BoutStage sel={sel} red={red} blue={blue} response={{ ...response, narration_status: "unavailable" }} error={null}
      onRetry={() => {}} reducedMotion={false} onVerdict={() => {}} onChange={() => {}} />);
    expect(screen.queryByTestId("call-row")).toBeNull();
  });
  it("has no call row when there are no beats", () => {
    render(<BoutStage sel={sel} red={red} blue={blue} response={{ ...response, beats: [] }} error={null}
      onRetry={() => {}} onVerdict={() => {}} onChange={() => {}} reducedMotion={false} />);
    expect(screen.queryByTestId("call-row")).toBeNull();
    cleanup();
    render(<BoutStage sel={sel} red={red} blue={blue} response={null} error={null}
      onRetry={() => {}} onVerdict={() => {}} onChange={() => {}} reducedMotion={false} />);
    expect(screen.queryByTestId("call-row")).toBeNull();
  });
});
