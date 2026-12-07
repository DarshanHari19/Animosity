# Arena Show Phase 3: VS "Make your call" and the Ring Announcer Implementation Plan

> **For agentic workers:** Work task by task, test-first (CLAUDE.md rule 7): failing test, see it fail, minimum code, see it pass, refactor. Don't invoke superpowers skills. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The VS screen gets a ring-announcer intro built from templates, plus an optional three-way "Who's favored?" call and "Ring the bell" as the only start. The call is stored with the bout and scored on the verdict screen with one small line.

**Architecture:**
- **No new requests.** The fight POST still fires on "To the ring", once per bout. The call is client state only.
- **Pure modules.** `lib/announcer.ts` builds the corner lines from the animal list data (name and `mass_kg`). `scoreCall` and `callLabel` live in `lib/arena.ts`. Neither reads the fight response except `scoreCall`, which takes only the engine's `outcome`.
- **State in `Home`.** `FightState` gains `call: Call | null`. `setCall` updates the current bout only. `start(snapshot, call = null)` resets it for a new bout (Rematch, shared-link start, picker start); a Try again on a failed fight keeps the same bout's call.
- **VS never reveals the verdict.** `VsStage` gets `call` and `onCall` only, never the response.
- **No backend change.** Nothing under `artifacts/api-server/server`.

**Tech Stack:** React 19, Vite, vitest + Testing Library (jsdom), Playwright script `scripts/screenshots.mjs`.

**Spec:** design sections 1, 4, 5; roadmap `docs/ARENA_SHOW_PLAN.md` Phase 3 and Phase 4's call-scoring bullet; voice `docs/VOICE.md`.

## Global Constraints

- Test-first. Rule 1 untouched: no engine, `traits.json`, tiers, verdict text or narration checks. Verdict text from the engine renders as today.
- Announcer copy follows VOICE.md: no reasons, no percentages, no number that isn't in the animal's data. A missing or non-positive mass never renders as a number.
- Baseline before this phase: frontend 178 tests, backend recorded in the report. Existing tests may change only where this phase deliberately replaces the VS UI they cover; each changed expectation is listed.
- `pnpm screenshots` keeps blocking non-GET requests and never clicks "Ring the bell".

## Interfaces

```ts
// lib/arena.ts
export type Call = "a" | "b" | "even";
export function scoreCall(call: Call | null, outcome: MatchupResult["outcome"], sel: Selection): "right" | "wrong" | "unscored" | null;
export function callLabel(call: Call, sel: Selection): string; // corner animal name, or "Too close to call"

// lib/announcer.ts
export function cornerLine(side: "red" | "blue", animal: { name: string; mass_kg: number }): string;
```

Testids: `text-announcer-red` / `text-announcer-blue`, `call-a` / `call-even` / `call-b` (buttons, `aria-pressed`), `text-your-call` (verdict), kept `button-ring`, `button-change`, `text-vs-context`.

## Review Focus

1. **The VS screen leaks the verdict.** The response may already be in memory when VS shows (fast API). VS must show no outcome, "favored" or reasons, and the call buttons must not hint at the answer. (Task 3 test with a resolved response.)
2. **A stale call survives.** A rematch, a new matchup or Change fighters must not carry the old call into the next bout; a Try again after a failed fight keeps it. (Task 4 tests.)
3. **Wrong score.** Mirror matches, "Too close" on a favored result, an animal call on an even result, and gated outcomes (no contest, indeterminate, no engagement) must score exactly as specified; gated shows "isn't scored", never a mark. (Task 1 tests.)
4. **Announcer invents or breaks a number.** Zero, negative, NaN or tiny mass must fall back to a line without weight, never "0 kg" or "NaN kg"; names with odd casing render as given. (Task 2 tests.)
5. **Call buttons unusable on a 360 px phone or by keyboard/screen reader.** Three buttons wrap without overflow, each is at least 44 px tall, pressed state is exposed and not by color alone, and "Ring the bell" stays reachable without much scrolling. (Task 6 screenshot step.)

---

### Task 1: scoreCall and callLabel (pure)

**Files:** `artifacts/fight-club/src/lib/arena.ts`; test in `lib/arena.test.tsx`.

- [ ] Failing tests: favored red/blue with matching and opposite calls; "even" call right only on `even`; animal call wrong on `even`; "even" call wrong on favored; null call gives null; no_contest, indeterminate, no_engagement give "unscored" for every call; mirror match (both corners the same animal) scores a corner call by that animal; `callLabel` names the corner's animal or "Too close to call".
- [ ] Run, confirm failure (not exported). Implement. Run, pass. Commit.

### Task 2: Announcer templates (pure)

**Files:** create `lib/announcer.ts`, `lib/announcer.test.tsx`.

- [ ] Failing tests: "In the red corner, weighing in at 1,354 kg, the Hippopotamus!" and the blue line; mass 0, negative, NaN, Infinity and a value that rounds to 0 give "In the blue corner, the Lion!" with no digits; only digits present are the formatted mass; no "%" ever.
- [ ] Run, fail, implement, pass. Commit.

### Task 3: VS screen: announcer lines and the call

**Files:** `components/arena/vs-stage.tsx`, `src/index.css`, tests in `pages/home.test.tsx`.

Tests first: both announcer lines render from the picked pair; three call buttons named red animal, "Too close to call", blue animal, none pressed at first; picking sets `aria-pressed`, picking another moves it, tapping the pressed one clears it; the call can be skipped (ringing with none); with the fight response already resolved the VS screen shows no outcome text; the fight POST count stays 1 after picking, changing and ringing; mirror pair shows two buttons for the same name, each tied to its corner.

- [ ] Write failing tests, confirm failures, implement, pass. Commit.

### Task 4: Call in `Home` state and the verdict line

**Files:** `pages/home.tsx`, `components/arena/verdict-stage.tsx`, tests in `pages/home.test.tsx`.

Tests first: "Your call: Lion ✓" right; "✗" wrong; "Your call: Too close to call ✓" on even; gated outcome shows "No fight happened, so your call isn't scored."; no call shows no line; Rematch, Change fighters then a new bout, and a new matchup start with no call; Try again keeps the call; engine verdict text and headline unchanged.

- [ ] Write failing tests, confirm failures, implement (`FightState.call`, `setCall`, `start(snapshot, call)`, prop through to `VerdictStage`), pass. Commit.

### Task 5: Screenshot script

**Files:** `scripts/screenshots.mjs`.

- [ ] Add a VS shot with a call selected (click a call button only, never "Ring the bell"). Still blocks non-GET. Commit.

### Task 6: Screenshots and polish

- [ ] Serve Vite on 5192 against a GET-only mock outside the repo, run `pnpm screenshots --base-url http://localhost:5192`, confirm zero writes, read VS shots at 360, 390 and 1280, fix layout, record the 390 px page height. Commit.
