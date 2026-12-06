# Arena Show Phase 1: Foundations Implementation Plan

> **For agentic workers:** Work task by task, test-first (CLAUDE.md rule 7): failing test, see it fail, minimum code, see it pass, refactor. Don't invoke superpowers skills. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a voice guide, sourced fighter-card content for the 12 animals, a FighterCard component, and a `/fighters` page that takes over the citation list from the picker.

**Architecture:**
- **Fighters page:** a new wouter route `/fighters` renders a grid of `FighterCard`s, then the existing per-animal trait-source list, which moves out of `picker-stage.tsx` into its own component.
- **Card content:** nicknames and myths live in a frontend content module (`src/content/fighters.ts`), never in `traits.json`. A test ties every entry to the roster and every number to the data.
- **No backend change.** The server's SPA fallback already serves `index.html` for `/fighters`.

**Tech Stack:** React 19, Vite, wouter, @tanstack/react-query with the generated `@workspace/api-client-react` hooks, vitest + Testing Library (jsdom). Node 24, pnpm 10.26.1.

**Spec:** `docs/superpowers/specs/2026-12-06-arena-show-design.md` (sections "Fighter cards", "Picker" sources move, Constraints). Roadmap: `docs/ARENA_SHOW_PLAN.md` Phase 1.

## Global Constraints

- Test-first (CLAUDE.md rule 7): write the failing test, run it and see it fail for the expected reason, write the minimum code, see it pass, refactor.
- Rule 1 untouched. No change to `traits.json`, engine, tiers, verdict text or narration checks. This phase only reads `traits.json` (in a test).
- No paid calls. Nothing here sends `POST /api/fight`.
- Copy rules (from the spec, recorded in `docs/VOICE.md`):
  - no unscored reason for a result
  - no number that isn't in that animal's data or the myth's own citation
  - no percentages
  - nicknames only where one genuinely fits, with no cheesy or forced names; an animal with no fitting nickname has none
- Every myth cites a source. An animal without a sourced myth shows no myth line.
- Tests may change only where this phase deliberately replaces UI. The one known case is `src/pages/home.test.tsx:103`, which expects the picker "Sources" link at `#trait-sources`. List it in the PR.
- Frontend test files must end in `.test.tsx` (vitest `include` is `src/**/*.test.tsx`).
- Run after every task: `pnpm --filter @workspace/fight-club test`, then before the PR, `pnpm test` and `pnpm typecheck` from the repo root.

## Review Focus

1. **Animals request fails or is slow on `/fighters`.** The page shows the loading state, then an error with a working Retry. It must not render a blank page. (Task 1 tests.)
2. **An animal with missing or null-tier data.** The card shows "No sourced value" or "No reliable source", never "tier null", "0 kg" or "undefined". (Task 3 tests.)
3. **A content key that doesn't match a roster name** (a typo, or a future renamed animal). The content test must fail instead of the card silently showing nothing. (Task 2 test.)
4. **The app served under a base path** (`/app`). The Fighters links resolve base-aware (`/app/fighters`, `/app/`). (Task 1 tests.)
5. **Long names on a 360 px phone** ("African bush elephant", "Saltwater crocodile"). Cards don't overflow. (Task 3 screenshot step.)

---

### Task 1: Fighters page takes over the trait-source list

**Files:**
- Create: `artifacts/fight-club/src/components/trait-sources.tsx` (move `SOURCE_FIELDS` and `TraitSources` out of `picker-stage.tsx` unchanged, keeping `id="trait-sources"` and `data-testid="list-trait-sources"`)
- Create: `artifacts/fight-club/src/pages/fighters.tsx`
- Create: `artifacts/fight-club/src/pages/fighters.test.tsx`
- Modify: `artifacts/fight-club/src/App.tsx` (add `<Route path="/fighters" component={Fighters} />` before the NotFound route)
- Modify: `artifacts/fight-club/src/components/arena/picker-stage.tsx`:
  - drop `TraitSources` and its render at about line 181
  - the nav link at about line 100 becomes `<Link href="/fighters" data-testid="link-sources">Fighters & sources</Link>`
  - drop `scrollTo` if it's unused
- Modify: `artifacts/fight-club/src/pages/home.test.tsx:103` (deliberate replacement; see Global Constraints)
- Modify: `artifacts/fight-club/src/pages/how-it-works.test.tsx` (extend the picker base-path test)

**Interfaces:**
- Produces:
  - `TraitSources({ list }: { list: Animal[] }): JSX.Element` from `@/components/trait-sources`
  - default export `Fighters` plus `FIGHTERS_TITLE = "The fighters · Animosity"` and `FIGHTERS_DESCRIPTION = "All 12 fighters in Animosity, their key stats, and where every number comes from."` from `@/pages/fighters`
  - Task 3 inserts the card grid into `Fighters` above `<TraitSources>`

- [ ] **Step 1: Write the failing tests** in `fighters.test.tsx`. Mock `fetch` the way `home.test.tsx` does: real generated hooks, JSON transport, no live requests. Build a fixture from `animals` in `src/test/fixtures.ts`, with Lion's `field_sources.mass_kg = { citation: "Haas, Hayssen & Krausman (2005), Mammalian Species 762.", tier: 1 }`.

```tsx
it("lists trait sources from the loaded animals and sets metadata", async () => {
  // render <Fighters/> inside QueryClientProvider + wouter Router(base "/app")
  expect(await screen.findByTestId("list-trait-sources")).toHaveTextContent("Lion weight (tier 1)");
  expect(document.title).toBe(FIGHTERS_TITLE);
  expect(screen.getByTestId("link-back-picker")).toHaveAttribute("href", "/app/");
});
it("shows loading, then an error with a retry that refetches", async () => {
  // first animals reply rejects (500), second succeeds
  expect(screen.getByTestId("status-fighters-loading")).toBeInTheDocument();
  expect(await screen.findByTestId("status-fighters-error")).toBeInTheDocument();
  fireEvent.click(screen.getByTestId("button-retry-fighters"));
  expect(await screen.findByTestId("list-trait-sources")).toBeInTheDocument();
});
```

In `how-it-works.test.tsx`'s "picker links to the page with base-aware hrefs", add:

```tsx
expect(screen.getByTestId("link-sources").getAttribute("href")).toBe("/app/fighters");
expect(screen.queryByTestId("list-trait-sources")).toBeNull();
```

In `home.test.tsx:103`, replace the `#trait-sources` expectation with:

```tsx
expect(screen.getByRole("link", { name: "Fighters & sources" })).toHaveAttribute("href", "/fighters");
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run: `pnpm --filter @workspace/fight-club test -- fighters how-it-works home`. Expected:
  - `fighters.test.tsx` fails to import `./fighters`
  - the picker assertions fail on the `#trait-sources` href and the list still being present

- [ ] **Step 3: Implement.**
  - Move `TraitSources` into `src/components/trait-sources.tsx`.
  - Build `Fighters`:
    - `useGetAnimals`
    - page metadata set and restored the way `how-it-works.tsx` does it (title, description and `og:title`, restored on unmount), and the same back-link markup
    - testids `status-fighters-loading`, `status-fighters-error`, `button-retry-fighters` (calls `refetch`) and `link-back-picker` (`<Link href="/">`)
    - the `ArcadeBand` header like the other pages
  - Add the route and update the picker link.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `pnpm --filter @workspace/fight-club test`. Expected: all pass, with the frontend count up by at least 2 from the baseline you record before Step 1.

- [ ] **Step 5: Commit**

```bash
git add artifacts/fight-club/src
git commit -m "Move trait sources from the picker to a Fighters page"
```

### Task 2: Voice guide and fighter content

**Files:**
- Create: `docs/VOICE.md`
- Create: `artifacts/fight-club/src/content/fighters.ts`
- Create: `artifacts/fight-club/src/content/fighters.test.tsx`

**Interfaces:**
- Produces, from `@/content/fighters`:

```ts
export type FighterMyth = { claim: string; finding: string; citation: string };
export type FighterContent = { nickname?: string; myth?: FighterMyth };
export const FIGHTER_CONTENT: Readonly<Record<string, FighterContent>>; // keyed by exact Animal.name
```

- [ ] **Step 1: Write `docs/VOICE.md`** (one page). It is the copy standard for all non-model text: announcer lines, cards, posters, daily blurbs. Content:
  - **The voice:** a fight-night ring announcer, energetic and playful, short sentences.
  - **Hard rules, copied from the spec:**
    - never give a reason for a result that the engine didn't score
    - never state a number that isn't in the animal's data or the cited source
    - no percentages
    - no gore
  - **Nicknames:** only where one genuinely fits and sounds good. No cheesy, punny or forced names; for example, "The River Horse" was rejected. A short, strong one is fine. When in doubt, leave it out.
  - **Myths:** a claim people actually repeat, plus what the cited data says. One sentence each.
  - **Do and don't examples** drawn from the announcer templates in the spec, section 1.

- [ ] **Step 2: Write the failing test** `fighters.test.tsx`. Import the roster with `import traits from "../../../api-server/server/traits.json"`.

```tsx
const roster = new Map(traits.map((t) => [t.name, t]));
const digits = (s: string) => (s.replace(/(\d),(\d)/g, "$1$2").match(/\d+(\.\d+)?/g) ?? []);

it("keys every entry to a roster animal", () => {
  for (const name of Object.keys(FIGHTER_CONTENT)) expect(roster.has(name), name).toBe(true);
});
it("gives every myth a claim, a finding and a citation", () => {
  for (const [name, c] of Object.entries(FIGHTER_CONTENT)) if (c.myth) {
    expect(c.myth.claim.trim(), name).not.toBe("");
    expect(c.myth.finding.trim(), name).not.toBe("");
    expect(c.myth.citation, name).toMatch(/https?:\/\/|\(\d{4}\)/);
  }
});
it("uses only numbers from the animal's data or the myth's citation in findings", () => {
  for (const [name, c] of Object.entries(FIGHTER_CONTENT)) if (c.myth) {
    const allowed = new Set([...digits(JSON.stringify(roster.get(name))), ...digits(c.myth.citation)]);
    for (const n of digits(c.myth.finding)) expect(allowed.has(n), `${name}: ${n}`).toBe(true);
  }
});
it("has no percentages anywhere", () => {
  expect(JSON.stringify(FIGHTER_CONTENT)).not.toMatch(/%|percent/i);
});
it("keeps nicknames short", () => {
  for (const [name, c] of Object.entries(FIGHTER_CONTENT))
    if (c.nickname) expect(c.nickname.trim().split(/\s+/).length, name).toBeLessThanOrEqual(3);
});
it("carries the two myths already published on How it works", () => {
  expect(FIGHTER_CONTENT["Lion"]?.myth?.claim).toMatch(/5,500 N/);
  expect(FIGHTER_CONTENT["Hippopotamus"]?.myth?.claim).toMatch(/1,800 psi/);
});
```

- [ ] **Step 3: Run the test and confirm it fails.** Run: `pnpm --filter @workspace/fight-club test -- content/fighters`. Expected: FAIL, the module `./fighters` doesn't exist.

- [ ] **Step 4: Seed `fighters.ts`** with the Lion and Hippopotamus myths. Take their wording from `src/pages/how-it-works.tsx` ("Popular numbers we do not use") and their citations from the same sources the page uses, then run the test. Expected: PASS.

- [ ] **Step 5: Research the other 10 myths.**
  - **The 10 animals:** grizzly bear, saltwater crocodile, gorilla, great white shark, rhinoceros, tiger, polar bear, African bush elephant, orca, Komodo dragon.
  - **What to look for:** a claim that's widely repeated online and that a primary source corrects or qualifies. Use the tier rules in SOURCES.md to judge sources: trace each number to its origin, and avoid viral figures.
  - **If nothing solid exists for an animal,** add no myth.
  - **Nicknames:** propose them only where `docs/VOICE.md` allows, and expect several animals to have none.
  - **Record:** add each entry and rerun the test after each. Expected: PASS.
  - **PR list:** list every nickname and myth with its source, for the owner's review.

- [ ] **Step 6: Commit**

```bash
git add docs/VOICE.md artifacts/fight-club/src/content
git commit -m "Add the voice guide and sourced fighter-card content"
```

### Task 3: FighterCard and the card grid on /fighters

**Files:**
- Create: `artifacts/fight-club/src/components/arena/fighter-card.tsx`
- Create: `artifacts/fight-club/src/components/arena/fighter-card.test.tsx`
- Modify: `artifacts/fight-club/src/pages/fighters.tsx` (grid above the sources)
- Modify: `artifacts/fight-club/src/pages/fighters.test.tsx`
- Modify: `scripts/screenshots.mjs` (add a GET-only `fighters` screen at `/fighters`, waiting for `list-fighter-cards`)

**Interfaces:**
- Consumes:
  - `FighterContent` and `FIGHTER_CONTENT` (Task 2)
  - `AnimalFigure` (`components/arena/animal-figure.tsx`)
  - `TIER_LABEL` (`components/arena/tale-of-the-tape.tsx`)
  - `formatMass`, `formatBite`, `TERRAINS`, `ENVIRONMENTS`, `sourceLinks`, `sourceNote` (`lib/arena.ts`)
- Produces: `FighterCard({ animal, content }: { animal: Animal; content?: FighterContent }): JSX.Element`. Phase 2 reuses it in the picker grid.
- Testids are suffixed with `slug(name)`, i.e. lowercase with non-alphanumerics turned into `-`:
  - `card-fighter-<slug>`, `text-nickname-<slug>`
  - `stat-weight-<slug>`, `stat-bite-<slug>`, `stat-floors-<slug>`
  - `card-myth-<slug>`

- [ ] **Step 1: Write the failing tests** in `fighter-card.test.tsx`, using the `animals` fixture with overrides.

```tsx
it("shows weight with its tier label", () => {
  // Lion: mass_kg 188, field_sources.mass_kg.tier 1
  expect(screen.getByTestId("stat-weight-lion")).toHaveTextContent("188 kg");
  expect(screen.getByTestId("stat-weight-lion")).toHaveTextContent("Measured");
});
it("shows a missing bite as No sourced value with No reliable source", () => {
  // bite_force_n null, no field_sources.bite_force_n
  expect(screen.getByTestId("stat-bite-lion")).toHaveTextContent("No sourced value");
  expect(screen.getByTestId("stat-bite-lion")).toHaveTextContent("No reliable source");
  expect(screen.getByTestId("stat-bite-lion")).not.toHaveTextContent(/null|undefined|tier/i);
});
it("lists only full-strength floors as home floors", () => {
  // environments { land: "full", shallow_water: "hampered", deep_water: "cannot" }
  expect(screen.getByTestId("stat-floors-lion")).toHaveTextContent("On land");
  expect(screen.getByTestId("stat-floors-lion")).not.toHaveTextContent(/shallows|deep water/i);
});
it("renders no nickname element when content has none", () => {
  expect(screen.queryByTestId("text-nickname-lion")).toBeNull();
});
it("renders the myth with a source link when present, and nothing when absent", () => {
  // content.myth = { claim, finding, citation: "Christiansen & Wroe (2007): https://doi.org/10.1890/06-0103" }
  const myth = screen.getByTestId("card-myth-lion");
  expect(within(myth).getByRole("link")).toHaveAttribute("href", "https://doi.org/10.1890/06-0103");
  // rerender without myth
  expect(screen.queryByTestId("card-myth-lion")).toBeNull();
});
```

In `fighters.test.tsx` add:

```tsx
it("shows a card for every loaded animal above the sources", async () => {
  const cards = await screen.findByTestId("list-fighter-cards");
  expect(within(cards).getAllByTestId(/^card-fighter-/)).toHaveLength(animals.length);
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run: `pnpm --filter @workspace/fight-club test -- fighter-card fighters`. Expected: FAIL, `./fighter-card` doesn't exist and `list-fighter-cards` isn't found.

- [ ] **Step 3: Implement `FighterCard`.**
  - **Tier text:** `TIER_LABEL[tier]`, or "No reliable source" when the field's tier is null or missing.
  - **Home floors:** the `TERRAINS[env].short` labels for each floor whose level is `full`, joined with " · ", or "None" if there are none.
  - **Myth block:** "The myth" (claim), then "What the data says" (finding), then the citation through `sourceLinks` and `sourceNote`, as `TraitSources` does.
  - **Styling:** reuse the existing `panel` and display classes and the existing palette. No new animation.
  - **The grid:** add it to `Fighters` (`data-testid="list-fighter-cards"`, responsive, one column at 360 px), passing `FIGHTER_CONTENT[animal.name]`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `pnpm --filter @workspace/fight-club test`. Expected: PASS.

- [ ] **Step 5: Add the screenshot screen and check it.**
  - Add the `fighters` screen to `scripts/screenshots.mjs`.
  - Start `pnpm dev`, then run `pnpm screenshots`. Expected: `fighters-360x640.png` through `fighters-1280x800.png` written, and "API writes blocked: N, reached network: 0".
  - Look at the 360 and 1280 shots. Long names wrap inside their cards, and nothing overflows horizontally.

- [ ] **Step 6: Full verification.** Run from the repo root: `pnpm test` and `pnpm typecheck`. Expected: all pass. Record the backend and frontend counts for the PR.

- [ ] **Step 7: Commit**

```bash
git add artifacts/fight-club/src scripts/screenshots.mjs
git commit -m "Add fighter cards and show them on the Fighters page"
```

---

**Finish:** open a PR (don't merge; merging to main needs the owner).

The PR body lists:
- the changed test expectation (`home.test.tsx:103`)
- every nickname and myth with its source, for owner review
- test counts
- the screenshot check

Then the Reviewer runs. Then update the vault note.
