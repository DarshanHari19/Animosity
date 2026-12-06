import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { Animal } from "@workspace/api-client-react";
import Fighters, { FIGHTERS_DESCRIPTION, FIGHTERS_TITLE } from "./fighters";
import { animals, jsonResponse } from "../test/fixtures";

const loaded: Animal[] = animals.map((a) =>
  a.name === "Lion"
    ? { ...a, field_sources: { mass_kg: { citation: "Haas, Hayssen & Krausman (2005), Mammalian Species 762.", tier: 1 } } }
    : a,
);

let replies: (() => Promise<Response>)[];
let clients: QueryClient[];

function mountFighters() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  const { hook } = memoryLocation({ path: "/fighters" });
  return render(
    <QueryClientProvider client={client}>
      <Router hook={hook} base="/app"><Fighters /></Router>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  clients = [];
  replies = [async () => jsonResponse(loaded)];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    if (input === "/api/animals" && init?.method === "GET") return (replies.length > 1 ? replies.shift()! : replies[0]!)();
    throw new Error(`Unexpected test request: ${String(input)} ${init?.method}`);
  }));
});

afterEach(() => {
  for (const c of clients) c.clear();
  vi.unstubAllGlobals();
});

describe("Fighters page", () => {
  it("lists trait sources from the loaded animals and sets metadata", async () => {
    mountFighters();
    expect(await screen.findByTestId("list-trait-sources")).toHaveTextContent("Lion weight (tier 1)");
    expect(document.title).toBe(FIGHTERS_TITLE);
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(FIGHTERS_DESCRIPTION);
    expect(FIGHTERS_DESCRIPTION).not.toMatch(/\d/);
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Sources" })).toBeInTheDocument();
    expect(screen.getByTestId("link-back-picker")).toHaveAttribute("href", "/app/");
  });

  it("shows a card for every loaded animal above the sources", async () => {
    mountFighters();
    const cards = await screen.findByTestId("list-fighter-cards");
    expect(within(cards).getAllByTestId(/^card-fighter-/)).toHaveLength(loaded.length);
    expect(cards.compareDocumentPosition(screen.getByTestId("list-trait-sources")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows loading, then an error with a retry that refetches", async () => {
    replies = [
      async () => jsonResponse({ error: "boom" }, 500),
      async () => jsonResponse(loaded),
    ];
    mountFighters();
    expect(await screen.findByTestId("status-fighters-loading")).toBeInTheDocument();
    expect(await screen.findByTestId("status-fighters-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-retry-fighters"));
    expect(await screen.findByTestId("list-trait-sources")).toBeInTheDocument();
  });
});
