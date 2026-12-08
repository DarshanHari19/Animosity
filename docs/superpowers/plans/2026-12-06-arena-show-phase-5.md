# Arena Show Phase 5: Daily Bout and Streak Implementation Plan

> **For agentic workers:** Work task by task, test-first (CLAUDE.md rule 7): failing test, see it fail, minimum code, see it pass, refactor. Don't invoke superpowers skills.

**Goal:** One curated bout per local calendar date at `/daily/<n>`. The player lands on the VS screen, makes (or skips) the call, rings the bell, and sees the verdict with "Your call" and a quiet streak line. The streak and the lifetime right-call count live on the device only, in a format that can later be attached to an account.

**Architecture:**
- **No backend change** (rule 1). A daily bout is the same single `POST /api/fight` as any bout. No new requests.
- **Data:** `src/content/daily.ts` exports `DAILY_EPOCH` and `DAILY_BOUTS` (64 entries). **`DAILY_EPOCH = "2026-12-15"` is a placeholder; the owner sets the real ship date at merge.** Changing it only shifts which bout is "today"; stored records keep their own dates, so streaks survive.
- **Date math (pure):** `src/lib/daily.ts` has `localDateString`, `dailyIndex(today, epoch)` and `boutForIndex(n)`. Index is a difference of local calendar dates computed from year/month/day fields (UTC arithmetic on those fields), so DST days are never 23 or 25 hours long to it.
- **Storage (pure + guarded):** `src/lib/daily-storage.ts`. Raw records only, keyed by local date (revised after review: index keys collided pre-epoch and on an epoch move): `{ version: 1, calls: { "YYYY-MM-DD": { n, call, result } } }` under `localStorage["animosity.daily.v1"]`. The streak and the correct count are derived (`dailyStats`), never stored. Reads and writes are wrapped; a throwing or corrupt storage behaves as empty.
- **Routing:** `/daily` and `/daily/:n` render the same `Home` component as `/` (so wouter does not remount it when the path changes). `Home` reads its mode once from the URL at mount. Invalid `n` becomes today's number and the URL is replaced with `/daily/<today>`.
- **Flow:** daily entry (card, header link or shared URL) -> VS (call, ring or skip) -> bout -> verdict. The fight POST is prefetched when VS opens, exactly like a picker bout, and the VS stage never receives the response. A daily never skips VS. Leaving a daily ("Change fighters", "New matchup", Swap the floor) goes to a normal bout or picker at the home path; those never touch storage.
- **Recording rule:** at the moment the verdict shows, if the bout is today's daily, a call was made, and `scoreCall` is `right` or `wrong`, record it unless the day already has a record (first call is locked). A locked day reopens on VS with the recorded call pre-selected and its buttons disabled. Skips and gated outcomes record nothing.
- **Share on a daily verdict** copies the `/daily/<n>` link, not the spoiler-carrying fight share link (Phase 6 adds the spoiler-free poster).
- **Picker:** a "Today's bout" card sits above "Choose your fighters" (matchup, floor and rules, streak, "Make your call" -> `/daily`), plus a header link "Today's bout". The Phase 2 suggested-matchup button **stays** below it unchanged (it still serves a first-time visitor who wants to build their own bout, and replacing it would rewrite Phase 2 tests for no gain).
- **Phase 4 follow-up:** the Swap-the-floor buttons get a visible label "Try another floor:".

**Tech Stack:** React 19, Vite, wouter, vitest + Testing Library, Playwright `scripts/screenshots.mjs`.

**Spec:** design section 6 and "Later roadmap"; `docs/ARENA_SHOW_PLAN.md` Phase 5; `docs/VOICE.md`.

## Global Constraints

- No change under `artifacts/api-server`. The engine test only imports `scoreMatchup` and `traits.json` (same approach as `explanations.consistency.test.tsx`).
- Tests never use the real clock: injected `Date`s for pure code, `vi.useFakeTimers()` + `vi.setSystemTime` for Home tests. localStorage is the jsdom one, cleared between tests.
- Baseline before this phase: frontend 249 tests, backend 308 (307 pass, 1 skipped). Existing tests change only where this phase deliberately replaces UI; each change is listed in the report.
- Copy: no nags, no notifications, no guilt copy; blurbs follow VOICE.md (no unscored reasons, no digits or percentages).

## Interfaces

```ts
// content/daily.ts
export const DAILY_EPOCH = "2026-12-15"; // placeholder
export const DAILY_BOUTS: readonly { a: string; b: string; environment: Env; mode: Mode; blurb?: string }[];

// lib/daily.ts
export function localDateString(d: Date): string;            // "YYYY-MM-DD", device-local
export function dailyIndex(today: Date, epoch?: string): number; // 0 before the epoch
export function boutForIndex(n: number): DailyBout;            // wraps

// lib/daily-storage.ts
export type DailyRecord = { call: Call; result: "right" | "wrong"; date: string };
export type DailyData = { version: 1; calls: Record<string, DailyRecord> };
export function readDaily(storage?: Storage | null): DailyData;           // never throws
export function recordDailyCall(index: number, rec: DailyRecord, storage?): DailyData; // first call wins
export function dailyStats(data: DailyData, today: Date): { streak: number; right: number; playedToday: boolean };
```

Testids: new `card-daily`, `button-daily`, `link-daily`, `text-daily-streak`, `text-daily-bout`, `text-vs-daily`, `text-vs-call-locked`, `label-swap`.

## Tasks (tests before code)

### Task 1: Daily list and engine test
**Files:** `content/daily.ts`, `content/daily.test.tsx`.
- Failing tests: at least 60 entries; every name exists in `traits.json`; no mirror (a != b); every entry through the real `scoreMatchup` is `favored` or `even` (never gated, never `deciding_factor` `environmental_advantage`); every animal appears; all three floors and both modes appear; both favored and even appear; no identical unordered pair within 14 entries, checked circularly across the wrap; blurbs have no digits or percent signs; epoch is a valid date.
- Implement the list; commit.

### Task 2: Date math
**Files:** `lib/daily.ts`, `lib/daily.test.tsx`.
- Failing tests: epoch day is 0, next day 1; 23:59:59 vs 00:00:00 boundary; month (Jan 31 -> Feb 1) and year (Dec 31 -> Jan 1) boundaries; a US spring-forward day and fall-back day (Mar 8 and Nov 1 2026 with `TZ=America/New_York` set in the test via `process.env.TZ` before any Date use, restored after) never skip or repeat an index; before epoch is 0; `boutForIndex(len)` is entry 0, `boutForIndex(len*3+2)` is entry 2.
- Implement; commit.

### Task 3: Storage and streak
**Files:** `lib/daily-storage.ts`, `lib/daily-storage.test.tsx`.
- Failing tests: missing key reads empty; invalid JSON, wrong shape, wrong version read empty and don't throw; bad individual entries are dropped; a throwing storage (getItem and setItem) never throws and behaves empty; record then read round-trips the exact raw shape; a second record for the same day does not overwrite; streak counts consecutive local dates ending today; ends yesterday when today is unplayed; a gap resets it; two records on the same date count once; month and year boundaries; DST dates; right count sums `result === "right"`; the raw format has no counters (assert keys of the stored object).
- Implement; commit.

### Task 4: Daily flow in Home
**Files:** `pages/home.tsx`, `components/arena/vs-stage.tsx`, `components/arena/verdict-stage.tsx`, `App.tsx`, `pages/home.daily.test.tsx`.
- Failing tests (fake clock set to the epoch + N, URL `/daily/N`): lands on VS with the matchup and the daily label, with no verdict text and no outcome in the DOM; fight POST fired once with the entry's pair, floor and mode; verdict is not reachable before ringing; call then ring then verdict shows "Your call" and the streak line "Streak: 1 day · 1 right call"; skip records nothing and shows no streak line; a wrong call records `wrong` and counts toward streak but not right count; revisiting today's daily after a call shows the locked call (buttons disabled) and does not re-record; an old daily (`/daily/N-1`) shows the bout, scores the call, records nothing; `/daily/abc`, `/daily/-1`, `/daily/1.5` and `/daily` resolve to today's and the URL is replaced; Change fighters from a daily goes to the picker with the home URL, and a following normal bout touches no storage; Swap the floor from a daily verdict is a normal bout (no storage writes); storage that throws never breaks the flow; normal shared links (`/?a=&b=...`) still auto-start to the bout; no extra requests beyond one POST.
- Implement; commit.

### Task 5: Picker card and header link
**Files:** `components/arena/picker-stage.tsx`, `pages/home.test.tsx` (additions only).
- Failing tests: card shows today's matchup names, floor and rules, "Make your call" links to `/daily`; streak line appears only when a streak exists and reads the stored data; header link "Today's bout" points to `/daily`; storage failure leaves the card visible without a streak; the existing suggestion button test is unchanged.
- Implement; commit.

### Task 6: Swap label
**Files:** `components/arena/verdict-stage.tsx`, existing verdict tests (additions).
- Failing test: the swap group has role group, an accessible name and a visible "Try another floor:" label; the buttons are inside it. Implement; commit.

### Task 7: Screenshots and wrap-up
- `scripts/screenshots.mjs`: add a daily VS shot (GET-only). Run with a throwaway GET-only mock on port 5194; check picker card and daily VS at 390 and 1280. `pnpm test`, `pnpm typecheck`, `git status` clean.

## Review Focus (likely user-facing failure modes)

1. **Spoiler.** The verdict, outcome or favored name shown before the player calls or skips: on a shared `/daily/n` link, after reload, after Back from the bout, or in the VS DOM/aria text. (Task 4 tests; VS stage receives no response.)
2. **Wrong day or double count.** Midnight, DST or timezone makes "today" differ between picker card, `/daily` and the recorded date; or a revisit, reload or a second tab records the same daily twice or lets a changed call overwrite the locked one. (Tasks 2-4.)
3. **Streak wrong or lost.** A skipped day extending it, an unplayed today breaking a streak that ended yesterday, a corrupt or unavailable `localStorage` crashing the app or silently zeroing good data on a read. (Task 3.)
4. **Daily leaks into normal play.** A picker bout, Swap the floor or a shared normal link recording a call or showing streak copy; or leaving a daily keeps the `/daily/n` URL so a reload replays the daily. (Task 4.)
5. **Layout and copy at 390 px.** The picker card pushes the picker down too far or truncates names; the locked-call state looks broken; the streak line reads as nagging or guilt. (Task 7 screenshots.)
