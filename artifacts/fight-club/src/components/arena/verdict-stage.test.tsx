import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("Share button", () => {
  const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const mount = (daily: { n: number } | null = null, mode: "forced_fight" | "realistic" = "forced_fight") =>
    render(<VerdictStage sel={{ ...sel, mode }} red={lion} blue={grizzly} response={responseFixture()} call={null} daily={daily} onSwap={() => undefined} onNew={() => undefined} />);
  const pointer = (coarse: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: coarse && query === "(pointer: coarse)", media: query }));
  beforeEach(() => pointer(true)); // a phone or tablet unless a test says otherwise
  afterEach(() => vi.unstubAllGlobals());

  it("uses the native share sheet with a title and the poster link when the device has one", async () => {
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    mount(null, "realistic");
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    expect(share).toHaveBeenCalledTimes(1);
    const arg = (share.mock.calls[0] as unknown as [{ title: string; url: string }])[0];
    expect(arg.title).toBe("Lion vs Grizzly bear · Open Savannah · Animosity");
    expect(new URL(arg.url).pathname).toBe("/share/lion-vs-grizzly-bear-land-wild.html");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("shares a daily with a spoiler-free title and the daily page", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share });
    mount({ n: 4 });
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    const arg = (share.mock.calls[0] as unknown as [{ title: string; url: string }])[0];
    expect(arg.title).toBe("Today's bout: Lion vs Grizzly bear · Open Savannah · Animosity");
    expect(arg.title).not.toMatch(/favored/i);
    expect(new URL(arg.url).pathname).toMatch(/^\/share\/daily-\d+\.html$/);
  });

  it("stays quiet when the person closes the share sheet", async () => {
    const share = vi.fn(async () => { throw new DOMException("closed", "AbortError"); });
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    mount();
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByTestId("status-share")).toHaveTextContent("");
  });

  it("falls back to copying the link when the share sheet fails", async () => {
    const share = vi.fn(async () => { throw new Error("no"); });
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    mount();
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/share/lion-vs-grizzly-bear-land.html"));
    expect(screen.getByTestId("status-share")).toHaveTextContent("Link copied.");
  });

  it("copies the link with the existing messages when there is no share sheet", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    mount();
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    expect(screen.getByTestId("status-share")).toHaveTextContent("Link copied.");
    vi.stubGlobal("navigator", {});
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    expect(screen.getByTestId("status-share")).toHaveTextContent("Could not copy. Copy the address bar instead.");
  });

  it("skips the native sheet on a mouse-and-keyboard device even when the browser has one, and copies the link", async () => {
    pointer(false);
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    mount();
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    expect(share).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("status-share")).toHaveTextContent("Link copied.");
  });

  it("copies the link when the browser cannot answer the pointer query", async () => {
    vi.stubGlobal("matchMedia", undefined);
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    mount();
    fireEvent.click(screen.getByTestId("button-share"));
    await flush();
    expect(share).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
