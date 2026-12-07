# Arena Show Phase 4: Verdict Poster and Receipts Implementation Plan

> **For agentic workers:** Work task by task, test-first (CLAUDE.md rule 7): failing test, see it fail, minimum code, see it pass, refactor. Don't invoke superpowers skills.

**Goal:** The verdict screen leads with the poster (kicker, headline, the engine's explanation, your call, narrated climax, actions). The tale of the tape, the math and the sources move into one collapsed "The receipts" section. Swap the floor replaces Rematch. One-line plain explanations cover three cases that can look like bugs.

**Architecture:**
- **No backend change.** Nothing under `artifacts/api-server/server` is edited. Explanations use only the fight response (`result.outcome`, `deciding_factor`, `advantage_score`, `factors`) plus the two animals and the selection, all already on the client.
- **Pure modules.** `lib/bite-gap.ts` holds the "why bites weren't compared" classification, extracted from `tale-of-the-tape.tsx` so the tape and the explanation share one source. `lib/explanations.ts` returns zero or more `{ key, text }` lines. It never computes or changes an outcome and never feeds the narrator.
- **Receipts** are a native `<details>`/`<summary>`, closed by default at every width (builder's choice), containing the tape, the math drawer and the sources list with unchanged testids.
- **Swap the floor** calls `start(newSel)` and goes to VS, like the picker. Only `environment` or `mode` changes.

**Tech Stack:** React 19, Vite, vitest + Testing Library, Playwright script `scripts/screenshots.mjs`.

**Spec:** design sections 1, 5 and anti-goals; roadmap Phase 4; `docs/VOICE.md`; METHODOLOGY "How the outcome is calculated".

## Global Constraints

- Rule 1: no engine, `traits.json`, tiers, verdict text or narration changes. The engine sentence renders verbatim; explanation lines are separate elements.
- The kicker "THE JUDGES' CARD" is the only framing copy (the optional announcer line was skipped as redundant); it gives no reasons, numbers or percentages.
- Baseline before this phase: frontend 214 tests, backend 308 (307 pass, 1 skipped). Existing tests change only where this phase replaces UI; each change is listed.

## Interfaces

```ts
// lib/bite-gap.ts
export type BiteGap =
  | { kind: "missing"; animals: Animal[] }
  | { kind: "unknown_tier"; animals: Animal[] }
  | { kind: "different_tier" }
  | { kind: "other" };
export function tierNum(a: Animal): 1 | 2 | 3 | null;
export function biteGap(red: Animal, blue: Animal): BiteGap;

// lib/explanations.ts
export type Explanation = { key: "reluctant" | "bites" | "size-gate"; text: string };
export function explain(result: MatchupResult, sel: Selection, red: Animal, blue: Animal): Explanation[];
```

Testids: kept `text-outcome`, `text-explanation`, `text-your-call`, `text-climax`, `button-share`, `button-new`; new `text-kicker`, `text-plain-<key>`, `section-receipts`, `button-swap-<env|mode>`; removed `button-rematch`.

## Review Focus

1. **An explanation contradicts the engine.** A "can't back off" line on a no_engagement or gated result, or a size-gate line on a fought bout. (Task 3 all-pairs consistency test.)
2. **Engine text altered or duplicated.** The deciding fact must be the engine sentence verbatim, once, with no explanation appended. (Task 4 tests.)
3. **Receipts content lost or unreachable.** Tape, math toggle and sources must still render with the same testids, collapsed by default, openable by keyboard. (Task 4 tests.)
4. **Swap the floor changes more than floor or rules,** carries the old call, or skips VS. (Task 4 tests.)
5. **Verdict not above the fold at 390 px,** or Share/Swap buttons below the receipts. (Task 5 screenshot.)

---

### Task 1: Shared bite-gap helper

**Files:** create `lib/bite-gap.ts`, `lib/bite-gap.test.tsx`; refactor `components/arena/tale-of-the-tape.tsx`.
- [ ] Failing tests: zero/null bite is "missing" (names listed); both nonnull, a tier null is "unknown_tier"; tiers 1 vs 3 "different_tier"; equal tiers "other".
- [ ] Implement; refactor the tape to use it with identical strings (existing tape tests stay green untouched). Commit.

### Task 2: Explanation cases (pure)

**Files:** create `lib/explanations.ts`, `lib/explanations.test.tsx`.
- [ ] Failing tests: (a) realistic, favored/even with a score, reluctant animal vs aggressive opponent gives the line; Arena mode, aggressive opponent absent, no_engagement, or env-gated give none; (b) bite factor present and unscored gives the reason by gap kind; scored or absent bite factor gives none; (c) forced_fight, favored, environmental_advantage, names the animal that can't fight; none otherwise. No digits or percentages in any line.
- [ ] Implement. Commit.

### Task 3: Consistency test against the real engine

**Files:** `lib/explanations.consistency.test.tsx` (frontend; falls back to the api-server suite if the import is impractical).
- [ ] Every ordered pair of the real roster, 3 floors, 2 modes: run `scoreMatchup`, then `explain`; assert (a) only when not no_engagement and outcome favored/even, (c) only on gated favored, (b) iff the engine bite factor is not scored. Commit.

### Task 4: Verdict screen

**Files:** `components/arena/verdict-stage.tsx`, `pages/home.tsx`, `src/index.css`, `pages/home.test.tsx`.
- [ ] Failing tests: kicker and framing line; order headline, engine sentence, call, climax, actions in the DOM; receipts `<details>` closed by default and containing tape, math toggle and sources; plain explanation lines render for each case and the engine sentence has none appended; Swap the floor buttons (each other floor, other rules) start a new bout for the same pair, go to VS, carry no call, and Rematch is gone.
- [ ] Implement; update the pre-existing tests listed in the report. Commit.

### Task 5: Screenshots

- [ ] Run `pnpm screenshots` against a GET-only mock outside the repo; confirm zero writes. Optionally a one-off verdict capture with a fixture POST answer from a script outside the repo. Read 390 and 1280 shots.
