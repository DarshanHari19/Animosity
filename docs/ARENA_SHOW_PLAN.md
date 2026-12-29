# Animosity: The Arena Show

Goal: turn v1 into a full product for casual visitors and wildlife and stats fans at once. Give it a fight-night identity, a daily bout people come back for, shareable posters and an installable phone app, then grow the roster. The engine still decides and the AI only narrates.

Design (the why and every decision): `docs/superpowers/specs/2026-12-06-arena-show-design.md`. Read it before any phase.

## How to use this plan

- One phase per session. Start the session by pointing Claude Code at this file, the design and the vault note.
- The first step of each phase is a detailed task plan in `docs/superpowers/plans/`, written against the code as it is then. Phase 1's is already written. Later phases are planned when they start, because earlier phases move the files they touch.
- Build test-first (CLAUDE.md rule 7): failing test, see it fail, minimum code, see it pass, refactor.
- Tier per CLAUDE.md: **normal** = Builder in a worktree, then Reviewer. **High stakes** = Builder, Reviewer and a Second Reviewer who does not see the first review.
- UI phases end with `pnpm screenshots` checked at phone and desktop widths.
- Steps marked **YOU** need the owner: a decision, money, an account, or permission for a paid eval.
- Tests may be rewritten only where a phase deliberately replaces the UI they test; each changed expectation is listed in the PR. Never loosen or delete a test to make it pass.

## Rules for every phase

1. Rule 1 holds: engine scoring, `traits.json`, source tiers, verdict text and narration checks change only in phases that say so (8 and 10+), with a METHODOLOGY.md changelog row and the high-stakes tier.
2. No paid calls without asking. UI automation blocks non-GET requests.
3. Copy rules (`docs/VOICE.md`, from Phase 1): no unscored reasons for a result, no numbers that aren't on the tape, no percentages, no cheesy or forced nicknames.
4. No accounts, analytics, leaderboards or store apps in this project (later roadmap in the design).

---

## Phase 1: Foundations: voice, fighter cards, Fighters page (normal)

**Goal:** the identity's raw material exists and is visible: a voice guide, sourced fighter-card content for all 12 animals, a FighterCard component, and a Fighters page that replaces the 36-line citation list on the picker.

- Detailed plan: `docs/superpowers/plans/2026-12-06-arena-show-phase-1.md`.
- **YOU:** review every nickname and myth in the PR. Drop any that feel forced.

**Done when:** `/fighters` shows 12 cards and all trait sources. The picker no longer carries the citation list. The content test ties every card to the roster and its numbers to the data. Tests and type checks pass, and screenshots are checked.

## Phase 2: Picker redesign (normal)

**Goal:** a short, visual picker: a fighter grid with art (tap for red, tap again for blue), compact floor and rules chips, and one primary "To the ring" button. A suggested matchup appears when nothing is picked.

Tests first, at least:
- Picking from the grid sets red, then blue. A third tap replaces the right corner. Grid buttons are keyboard and screen-reader usable, and the selected state is announced.
- The URL selection still round-trips (`?a=&b=&environment=&mode=`), and shared links still auto-start.
- The empty state shows a suggested matchup. The old dropdown testids are gone, and `pnpm screenshots` is updated to drive the grid.
- The picker at 390 px fits with far less scrolling than today's about 4,600 px. Record the new height in the PR.

**Done when:** the above, tests and type checks pass, and screenshots are checked at 360, 390, 768 and 1280.

## Phase 3: VS "Make your call" and the announcer (normal)

**Goal:**
- The VS screen gets the ring-announcer intro (templates from sourced data, per `docs/VOICE.md`) and an optional three-way call: red, "Too close to call", blue. "Ring the bell" is the only start.
- The call is held for the verdict screen.

Tests first, at least:
- The announcer line uses only traits from the response or animal data, and a missing value never renders as a number.
- The call can be made, changed before ringing, or skipped.
- The fight POST still fires exactly once per bout.
- `pnpm screenshots` still blocks it.

**Done when:** the above, tests and type checks pass, and screenshots are checked.

## Phase 4: Verdict poster and receipts (normal)

**Goal:**
- Headline, deciding fact, "Your call" result and climax sit above the fold on a 390 px phone.
- The receipts (tale of the tape, math, sources) are collapsed beneath, with their content unchanged.
- **Swap the floor** replaces Rematch.
- One-line plain explanations cover the cases in design section 5.

Tests first, at least:
- Call scoring: an animal call is right when the engine favors that animal, "Too close" only when the outcome is even, and a skipped call shows nothing.
- Each explanation case renders from response data, and the frontend never re-derives the outcome.
- Swap the floor changes only the floor or rules.
- Verdict text from the engine is shown verbatim.
- If the explanations need fields the response doesn't carry, add read-only fields through the OpenAPI spec, zod and the generated client, with API tests first.

**Done when:** the above, tests and type checks pass, and screenshots are checked.

## Phase 5: Daily bout and streak (normal)

**Goal:**
- One curated bout per local calendar date at `/daily/<n>`, with the call before the reveal and a quiet device-only streak.
- The epoch is the date this phase ships.

Tests first, at least:
- The date-to-index mapping crosses midnight and month and year boundaries, and the list wraps when it runs out.
- An engine test runs every list entry and fails unless the outcome is favored or even.
- Streak and correct-count rules from design section 6 hold: a skip doesn't count, the first call is locked, and only today's daily counts.
- Corrupt or missing `localStorage` resets cleanly, and the stored streak format can later be attached to an account.
- A shared daily link hides the verdict until the visitor calls or skips.
- **YOU:** approve the first 60 days of the list.

**Done when:** the above, tests and type checks pass, screenshots are checked, and one daily played through on staging.

## Phase 6: Share posters (normal; Reviewer checks CSP and caching)

**Goal:**
- Every shared bout previews as a 1200 x 630 fight poster with drawings, names, floor, rules, verdict headline and deciding fact.
- Daily links get a spoiler-free poster.
- The build already generates `share/<a>-vs-<b>-<env>.html` pages (`artifacts/fight-club/share-pages.ts`, served with their own CSP by `artifacts/api-server/src/static-site.ts`), so extend those.
- The Share button uses the native share sheet with copy-link fallback.

Tests first, at least:
- Each share page's `og:image` points to that matchup's poster.
- Posters carry no narration text and no number that isn't on the tape.
- Daily share pages carry no verdict.
- CSP and cache headers for posters match the existing rules.

**Done when:** the above, tests and type checks pass, and a shared link previews correctly from staging in at least one chat app.

## Phase 7: Installable web app (normal)

**Goal:** a manifest, icons (including the Apple touch icon), theme colors and standalone display. The app launches to the picker with the daily one tap away. A service worker is optional and must never cache `/api/*`.

Tests first, at least:
- The manifest is served with the right content type and fields.
- If a service worker exists, `/api/*` bypasses it.
- `pnpm screenshots` still blocks service workers.

**Done when:** the above, plus "Add to Home Screen" works on an iPhone and an Android phone against staging (**YOU** checks on your phone).

## Phase 8: Graded verdict labels (high stakes; only with the owner's go)

**Goal:** verdict labels that reflect margin (for example "Edges it", "Favored", "Clear favorite").

- Labels and thresholds are proposed in this phase.
- METHODOLOGY.md is updated with a changelog row.
- Narration checks are reviewed, because the verdict sentence is appended to the finish beat.
- **YOU:** approve the labels and the paid eval.

Approved by the owner on 2026-12-22 (labels and thresholds; the paid eval is still a separate yes):
- "[Animal] narrowly favored" (|advantage| 0.50 to under 1.20), "[Animal] favored" (1.20 to under 2.40), "[Animal] clearly favored" (2.40 and up). The engine's 0.5 cutoff and scoring are unchanged; even stays "Too close to call".
- A terrain-gated favorite (`environmental_advantage`) has no numeric margin and stays plain "[Animal] favored". The short announcer call stays generic, and the meter keeps its ±0.5 lean with no tier marks.
- No probabilities and no mass-equivalent claims on posters or in narration; the thresholds and their size-only equivalents appear only in METHODOLOGY.md ("Verdict grades") and How it works.
- Built on branch `feature/graded-verdicts`: one pure helper (`artifacts/api-server/server/verdict-grade.ts`), no API field, and a finish-format revision in the narration cache key. **Not done until the owner approves and runs the paid eval** (`pnpm eval`, 75 fights, compared with staging eval 9).

## Phase 9: Narrator voice tune (optional; paid eval with permission)

**Goal:** narrated beats match the show's voice. This is a prompt-style change only; the checks stay unchanged.

- **YOU:** approve the eval before and after.
- Jev's shadow scores are the quality monitor.
- Rejections must not rise above staging eval 9 (2 of 75 unavailable, 89.3% first pass).
- Detailed plan: `docs/superpowers/plans/2026-12-09-announcer.md` (Phase B there). It is high stakes (Builder, Reviewer, independent Second Reviewer).
- Before it, the plan's Phase A adds a free, deterministic ring announcer on the frontend with no model call. Do that first.

## Phase 10+: Roster batches (high stakes each)

**Goal:** about 6 new animals per batch.

- **YOU:** pick the batch.
- Each batch adds:
  - sourcing into SOURCES.md with tiers
  - `traits.json` entries
  - drawings
  - fighter cards and myths
  - daily-list additions
  - a METHODOLOGY changelog row
  - a paid eval with permission
- Each batch ships as a "new fighters" moment.
