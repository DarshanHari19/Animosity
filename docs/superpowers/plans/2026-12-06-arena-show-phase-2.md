# Arena Show Phase 2: Picker Redesign Implementation Plan

> **For agentic workers:** Work task by task, test-first (CLAUDE.md rule 7): failing test, see it fail, minimum code, see it pass, refactor. Don't invoke superpowers skills. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the two dropdowns, the big terrain cards and the "Start the bout" button with a fighter grid (tiles with the existing drawings), two corner slots, compact floor and rules chips, a suggested matchup for the empty state and one primary "To the ring" button.

**Architecture:**
- **State stays in `Home`.** `Selection` (`a`, `b`, `environment`, `mode`), URL sync, shared-link auto-start and the POST timing are untouched. The picker only gets a smarter way to produce the same `setSel` patches.
- **"Active corner" is local picker state.** `PickerStage` keeps `active: "a" | "b"`. A tile tap fills the active slot and, if the other slot is empty, moves the active slot to it. Each tap sends one combined patch to `setSel` (never two calls in one event, because `setSel` reads the current `sel`).
- **Small pure helper** `applyTilePick(sel, active, name)` in `lib/arena.ts` returns `{ patch, nextActive }` so the rules are unit-tested without rendering.
- **New components** in `components/arena/`: `fighter-grid.tsx` (tiles) and `corner-slot.tsx`. Floor and rules chips and the suggestion stay in `picker-stage.tsx`.
- **No backend change.** Nothing under `artifacts/api-server/server`.

**Tech Stack:** React 19, Vite, vitest + Testing Library (jsdom), Playwright script `scripts/screenshots.mjs`. Node 24, pnpm 10.26.1.

**Spec:** `docs/superpowers/specs/2026-12-06-arena-show-design.md` section 3 "Picker". Roadmap: `docs/ARENA_SHOW_PLAN.md` Phase 2.

## Global Constraints

- Test-first (rule 7). Rule 1 untouched: no change to engine, `traits.json`, tiers, verdict text or narration checks. No paid calls; nothing here sends `POST /api/fight` except the existing user path.
- This phase deliberately replaces the dropdown UI. Tests that drive the corner dropdowns ("Red corner" / "Blue corner" labelled selects) may be rewritten to drive the grid, keeping the same behavior asserted. Every changed expectation is listed in the report. Nothing else in tests changes.
- Kept as-is: the `?a=&b=&environment=&mode=` URL round-trip, shared-link auto-start, the `button-terrain-*` and `mode-*` testids, `text-mode-caption`, `text-summary`, the compact "How it works" block and the "Fighters & sources" link.
- Mirror matches (same animal in both corners) stay allowed.
- Run after every task: `pnpm --filter @workspace/fight-club test`; before finishing, `pnpm test` and `pnpm typecheck` from the repo root.

## Interfaces

```ts
// lib/arena.ts
export type Corner = "a" | "b";
export function applyTilePick(sel: Selection, active: Corner, name: string): { patch: Partial<Selection>; nextActive: Corner };
export const SUGGESTED_MATCHUP: { a: string; b: string; environment: Env }; // Hippopotamus vs Lion on land
```

Testids: `tile-<slug>` (button, `aria-pressed`), `slot-a` / `slot-b` (button, `aria-pressed` = active), `slot-name-a` / `slot-name-b`, `button-clear-a` / `button-clear-b`, `text-weight-a|b`, `text-style-a|b`, `text-level-a|b` (kept), `button-suggested`, `button-terrain-<env>` and `mode-*` (kept), `button-start` (kept, text "To the ring").

## Review Focus

1. **Second tap overwrites the wrong corner.** After red is filled, the next tap must fill blue; a third replaces blue; tapping a slot first lets the user replace red. (Task 1 tests.)
2. **Selected state not announced or not visible.** Tiles are real buttons with `aria-pressed` and a described corner ("Red corner" / "Blue corner"), plus a visible colored border and tag, not color alone. (Task 2 tests, screenshot.)
3. **Mirror match or clear leaves stale state.** The same animal in both corners marks both; clearing a corner empties it, updates the URL, disables "To the ring" and makes that corner active. (Task 2 tests.)
4. **Empty or failed animal list.** Loading, error with Retry, and empty list still render; no tiles, slots disabled, no suggestion, "To the ring" disabled. (Task 2 tests.)
5. **Layout on a 360 px phone.** 12 tiles, long names ("African bush elephant"), slots and chips don't overflow or force sideways scroll, and the page is far shorter than 4,600 px. (Task 4 screenshot step.)

---

### Task 1: Tile-pick rules (pure helper)

**Files:** Modify `artifacts/fight-club/src/lib/arena.ts`; test in `artifacts/fight-club/src/lib/arena.test.tsx`.

- [ ] Write failing tests: first pick fills red and moves active to blue; second fills blue and keeps active blue; third replaces blue; active red with blue already set replaces red and stays red; the same animal in both corners is allowed.
- [ ] Run, confirm failure (`applyTilePick` is not exported). Implement. Run, confirm pass. Commit.

### Task 2: Grid, slots, chips, suggestion, "To the ring"

**Files:** Create `components/arena/fighter-grid.tsx`, `components/arena/corner-slot.tsx`; modify `components/arena/picker-stage.tsx`, `src/index.css`; rewrite picker tests in `pages/home.test.tsx`.

Tests first (in `home.test.tsx`, Picker block): tiles are buttons named by animal with `aria-pressed`; the tap-tap-tap sequence through the UI; a slot tap makes it active; clear (x) empties a corner; mirror match; corner stats and level on the slot follow the floor; start disabled until both are set; error and empty states (tiles absent, slots disabled); the suggestion fills both slots and the floor and is hidden once a corner is chosen; floor and rules chips keep `aria-pressed`; the button is named "To the ring".

- [ ] Write the failing tests, run, confirm they fail for the expected reasons. Implement. Run, confirm pass. Rewrite the `selectAnimals` helper and the dropdown assertions in the other `home.test.tsx` blocks to drive and read the grid (same behavior). Commit.

### Task 3: Screenshot script

**Files:** Modify `scripts/screenshots.mjs` and `scripts/measure-figures.mjs` (same selectors).

- [ ] Replace `selectOption` and the option waits with tile clicks, keeping `--pair`, the non-GET block and "never click Ring the bell". Commit.

### Task 4: Screenshots and polish

- [ ] Serve Vite on 5191 against a GET-only mock, run `pnpm screenshots --base-url http://localhost:5191`, confirm zero writes, read the picker shots at 360, 390 and 1280, fix layout, record the 390 px page height. Commit.
