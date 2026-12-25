import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DailyCard } from "./daily-card";
import { boutForIndex, dailyIndex } from "@/lib/daily";
import type { Animal } from "@workspace/api-client-react";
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

const today = () => boutForIndex(dailyIndex(new Date()));
const todaysList = () => [today().a, today().b].map((name) => ({ ...animals[0]!, name }) as Animal);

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

  it("draws both fighters as rig stills, mirrored for the second, asking for those two animals only", async () => {
    render(<DailyCard list={todaysList()} onOpen={() => {}} />);
    const card = screen.getByTestId("card-daily");
    expect(card.querySelectorAll('[data-still="loading"]')).toHaveLength(2);
    await waitFor(() => expect(card.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect([...vi.mocked(kit.loadRigs).mock.calls.flatMap(([names]) => [...names])].sort()).toEqual([today().a, today().b].sort());
    // The duel is hidden from assistive tech, so look the drawings up by their label rather than their role.
    expect(within(screen.getByTestId("daily-figure-a")).getByLabelText(today().a)).toBeInTheDocument();
    expect(within(screen.getByTestId("daily-figure-b")).getByLabelText(today().b).querySelector("g")!.getAttribute("transform")).toBe("translate(240 0) scale(-1 1)");
  });

  it("keeps the duel hidden from assistive tech, with the headline text for readers", async () => {
    render(<DailyCard list={todaysList()} onOpen={() => {}} />);
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    expect(screen.getByTestId("daily-figure-a").closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByTestId("text-daily-bout")).toHaveTextContent(`${today().a} vs ${today().b}`);
  });

  it("stays spoiler-free: both stand with their eyes open, no marks, and nothing says who is favored", async () => {
    render(<DailyCard list={todaysList()} onOpen={() => {}} />);
    await waitFor(() => expect(document.querySelectorAll('[data-still="rig"]')).toHaveLength(2), { timeout: 8000 });
    const card = screen.getByTestId("card-daily");
    expect(card.querySelectorAll('[data-eyes="dazed"]:not([display])')).toHaveLength(0);
    expect(card.querySelectorAll('[data-mark]:not([display="none"])')).toHaveLength(0);
    expect(card.textContent).not.toMatch(/favou?red|wins?\b|beats|knock|ko\b|verdict/i);
  });

  it("falls back to the old drawings, in the same boxes, when the rigs cannot be loaded", async () => {
    vi.mocked(kit.loadRigs).mockRejectedValue(new Error("offline"));
    render(<DailyCard list={todaysList()} onOpen={() => {}} />);
    await waitFor(() => expect(document.querySelectorAll('[data-still="fallback"]')).toHaveLength(2), { timeout: 8000 });
    expect(screen.getByTestId("button-daily")).toBeEnabled();
  });
});
