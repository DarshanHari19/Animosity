# The Announcer: Ring Calls, Then a Narrator Voice Tune

> **For agentic workers:** Work phase by phase, test-first (CLAUDE.md rule 7): failing test, see it fail for the expected reason, minimum code, see it pass, refactor. Don't invoke superpowers skills. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make "the announcer" a highlight of the bout. First a free ring announcer that calls each turn and each meter move from data already on screen. Then, only with the owner's approval, a narrator prompt tune so the model's beats sound like fight-night commentary.

**Principle:** the engine decides and the AI only narrates. The announcer sells the show and never decides, explains or adds a reason. Rule 1 stays untouched in every phase: no engine scoring, `traits.json`, tiers, verdict text or narration checks change.

**Baseline:** the turn-based bout (PR #35, `feature/turn-based-bout`) is merged first. It gives us:
- beats as turns, each with an `action` (approach, charge, bite, dodge, grapple, retreat, finish)
- `lib/edge-meter.ts`: `edgeAt(factors, beatCount, beatIndex)` returns the `landed` and `latest` factor indexes, and `factorCaption` gives the plain caption ("Size favors Lion", "Floor: Lion hampered in deep water")
- `lib/hit-marks.ts`: cartoon marks from landing actions
- `lib/announcer.ts` `cornerLine`: the VS-screen intro, templated, no model

Record frontend and backend test counts at the start of each phase. Existing tests change only where a phase deliberately replaces what they cover, and each changed expectation is listed in the PR.

## What the announcer may never say (both layers)

From `docs/VOICE.md` plus the narrator's own limits:
- No reason the engine didn't score (speed, teeth, style, "experience"). A factor call may name only a factor the engine scored and the meter already shows.
- No number that isn't in the animal's data. Calls use no numbers except the corner intro's `mass_kg`, which `cornerLine` already formats.
- No percentages, odds or "x times out of y".
- No gore: no blood, wounds, death.
- No winner before the verdict. During the bout the announcer calls the edge exactly as the meter shows it. Only the finish beat names the favored animal, and it reuses the engine's verdict.
- In a mirror match, no call says which individual acted or was hit (the narration names only the species; `hitMarksAt` already shows none there).
- No call on a "not compared" factor beyond the meter's own "not compared" caption.

## Phase A: Free ring announcer (frontend only, no model)

**Goal:** Short templated calls in the VOICE.md fight-night voice on each turn and each meter move: an intro per corner, a call when a factor lands, a call for the finish (the knockdown) and one for the bell. Zero model calls, zero backend change, and the same output every time for the same bout.

**Design decisions:**
- **Where it shows:** a one-line call banner over the top of the stage, clear of the figures. The narration text and the edge caption stay where they are. The call is a short exclamation (6 words or fewer). That keeps three voices distinct: the call (hype), the beat (story), the caption (fact).
- **How it avoids repeating the narration:** calls are keyed to events, never to beat text. They never quote or paraphrase a beat and never reuse the meter caption's words. A call is built from the event type (`intro`, `factor`, `swing` when the lean flips between red, blue and even, `knockdown`, `bell`), the lean, and the corner name. At most one call per beat. A beat with no event gets no call: silence is part of the variety.
- **Variety, deterministic:** each event type has a pool of 4 to 6 templates. Selection is a pure function of the sorted animal pair, environment, event type and occurrence index, through a small seeded hash (no `Math.random`, no clock). The same matchup reads the same on every device and replay; a different matchup reads differently. Stepping back through the beats gives the same call for the same beat. A template is never used twice in one bout.
- **Factor landed:** triggered by `edgeAt(...).landed`, only for factors that move the meter. It uses the factor's sign only: "The size gap tells! Edge to red!" The family word comes from a fixed map of the engine's exact factor names (`engine.ts` lines 98, 102, 109 and 116): "Size" to size, "Bite force" to bite, "Environment" to floor. It never comes from free text. An unknown factor name gets the generic "That one counts! Edge to red!"
- **Knockdown:** the finish beat triggers it. It names the corner the engine's verdict favors, using only `outcome` (the verdict card's own source). For `even`, `no_engagement`, `no_contest`, `indeterminate` or no verdict there is no knockdown call; the meter's "too close to call" wording is reused instead. A favored outcome with a null score (the floor decides) still gets a knockdown call naming the favored corner, but no factor or swing calls, because the meter doesn't move.
- **Bell:** one opening call shown on the first beat, before any factor lands, drawn from its own small pool. It is not tied to the "Ring the bell" button text.
- **Reduced motion:** with `prefers-reduced-motion`, the banner swaps text with no slide or shake and stays for the whole beat. No timer-driven auto-hide.
- **Screen readers:** the banner is `aria-hidden`. The narration beat stays the one polite live region, so no call is announced automatically and a user stepping through beats gets no doubled announcements. Calls are decorative hype and carry no information that isn't already in the narration, the meter label or the verdict, so hiding them from screen readers loses nothing.
- **Controls:** calls follow the existing turn stepping (play, next, back). Because selection is pure, stepping back shows the earlier call.

**Interface (in `lib/announcer.ts`, `cornerLine` unchanged):**

```ts
export type CallEvent = "intro" | "factor" | "swing" | "knockdown" | "bell";
export function ringCall(args: {
  red: string; blue: string; environment: string;
  beats: readonly Beat[]; factors: readonly Factor[]; outcome: MatchupResult["outcome"];
  beatIndex: number;
}): { event: CallEvent; text: string } | null;
```

**Tests to write first (rule 7):**
- [ ] Same inputs give the same call; stepping back to an earlier beat returns that beat's earlier call.
- [ ] Different matchups give different selections across a set of sample bouts (not all identical).
- [ ] No template repeats within one bout, and pool exhaustion never repeats the same one back to back.
- [ ] At most one call per beat; a beat with no event returns `null`.
- [ ] A factor call appears on exactly the beats `edgeAt(...).landed` reports, only for meter-moving factors, and its lean word matches the factor's sign.
- [ ] A swing call fires only when `edgeLean` changes between beats.
- [ ] The knockdown call names exactly the engine's favored animal; none for even, no_engagement, no_contest, indeterminate or a missing verdict; a favored null-score bout gets a knockdown call but no factor or swing calls.
- [ ] No repetition of narration: for every fixture beat, the call shares no 4-word run with the beat text and is not equal to the meter caption.
- [ ] Banned content: no digit in any call except the corner intro's formatted mass, no `%`, no gore word (blood, bleed, wound, gore, kill, dead, die), no unscored-reason word (speed, fast, teeth, claws, strength, smart, experience).
- [ ] Mirror match: no call says who acted or was hit.
- [ ] Component: the banner is `aria-hidden` with no `aria-live`; with reduced motion on, no animation class is applied; the narration live region is unchanged.
- [ ] **Consistency test over all bouts** (same spirit as the all-bouts engine tests and `edge-meter.consistency.test.tsx`): for every ordered pair × every floor (land, shallow_water, deep_water) × both modes, built from the engine's real output, every call passes the banned-content test, the knockdown call matches the verdict, a second pass produces identical calls (determinism), and no call's lean word disagrees with the meter's lean at that beat.
- [ ] Screenshots: run `pnpm screenshots` and check phone and desktop; the banner never covers the figures or the meter at 360 px.

**Files touched:**
- `artifacts/fight-club/src/lib/announcer.ts` and `announcer.test.ts`
- `artifacts/fight-club/src/lib/announcer.consistency.test.tsx` (new)
- `artifacts/fight-club/src/components/arena/arena-stage.tsx`, `bout-stage.tsx` (render the banner)
- new `call-banner.tsx` with its test; styles in `index.css`
- `docs/VOICE.md`: the call examples and event list (docs only)
- No backend, API spec, `traits.json`, METHODOLOGY or narrator file.

**Risk tier and review path:** Normal. Frontend only, no engine, no model, no backend. Builder in a worktree, then Reviewer, whose focus is the banned-content rules and the test list above, not only the visuals. If a template ever needs a new sourced fact (a myth, say), it leaves this tier and goes through the sourcing process.

**Owner decisions needed:**
- Approve the banner position (top of the stage) from the screenshots.
- Read the template pools as one block of copy (about 25 lines) for tone before merge. No punny or forced names (VOICE.md).
- On by default with a remembered mute toggle in the bout controls (plan default), or always on?

**Done criteria:**
- The tests above pass; `pnpm test` and `pnpm typecheck` are clean; counts reported.
- Screenshots checked at phone and desktop widths.
- No new request and no backend file changed (diff check).
- Reviewer signs off on the copy against VOICE.md.

## Phase B: Narrator voice tune (ARENA_SHOW_PLAN Phase 9)

**Goal:** Narrated beats sound like fight-night commentary that fits the turn structure: one punchy line per turn that matches its action and stays honest to the evidence. The checks stay unchanged. This is a prompt-style change only.

**Where it lives:** the system message in `artifacts/api-server/server/narrator.ts`, mainly its "Voice:" and sports-commentary lines. Today it asks for short nature-documentary play-by-play, present tense, under 20 words per beat. The tune moves toward punchier call-style lines while keeping every constraint the checks enforce: the text shows the action, the acting animal is named, digits come only from the beat's cited evidence, no reasons beyond scored evidence, no winner in non-finish beats, no gore, no spelled-out numbers, no percentages.

**Risk tier: high stakes (Builder, Reviewer, and an independent Second Reviewer who doesn't see the first review).**
The prompt is not itself a listed item, and the checks do not change. But the checks and claim checks judge whatever the prompt makes the model write. A livelier voice raises the chance of unscored reasons ("its speed overwhelms..."), winner leakage in non-finish beats and invented numbers, which are exactly what those checks exist to stop. The first-pass rate is the only real evidence they still hold. CLAUDE.md puts narration checks and verdict text in high stakes, and a change that can move what those checks accept or reject gets the same path. If the work needs a METHODOLOGY note about narrator style, the same change adds the changelog row (rule 1).

**Success bars (ARENA_SHOW_PLAN Phase 9):**
- Rejections must not rise above staging eval 9: 2 of 75 unavailable, 89.3% first pass. The after-run must match or beat both numbers.
- Jev shadow scores are the quality monitor: compare before and after on the same fights; no drop.
- Every existing narration test passes unedited.

**Tests to write first (rule 7), all free and offline:**
- [ ] Prompt contract: the system message still contains each required constraint listed above. A test fails if any is removed.
- [ ] The new style rule is present (one line per turn, matching its action) and the word cap is no higher than today's 20 words.
- [ ] Hand-written fixture beats in the new voice, one per action type plus a mirror match and an even outcome, pass `narrationTextChecks`, `narrationGroundingChecks` and `nonFinishChecks` unchanged. This shows the checks accept the target voice without being edited.
- [ ] Negative fixtures: lively lines with an unscored reason, a spelled-out number, a percentage, or a winner in a non-finish beat are still rejected by the same checks.
- [ ] Existing narrator, policy, climax, finish and regression suites pass with no edit.

**Files touched:**
- `artifacts/api-server/server/narrator.ts` (system prompt text only)
- new `artifacts/api-server/server/narrator-voice.test.ts` (no edits to existing tests)
- `docs/ARENA_SHOW_PLAN.md` (status) and the vault note at task end
- Not touched: `narration-*.ts` checks, `schemas.ts`, `engine.ts`, `traits.json`, verdict text.

**Paid eval (only with the owner's explicit approval, each time):**
- `pnpm eval` runs 75 fights against staging. Ask before the baseline run and again before the after run; never run it unprompted. If the owner declines the baseline, use the recorded staging eval 9 and say so.
- Compare first-pass rate, unavailable count and Jev shadow scores. If the after-run is worse than eval 9 on rejections, stop and report. Do not loosen a check to recover.

**Cache and cost:**
- The cache key is `sha256([animalA, animalB, environment, mode, buildId])`. The build ID is in the key, so every deploy, this one and later ones, re-narrates everything.
- Every cache miss is a paid model call, and a failed first pass makes it two. After the deploy, each pair a visitor plays for the first time on that build costs a call, as does the first view of the daily bout.
- The eval bypasses the cache: 75 or more calls per run, so at least 150 across both runs plus retries. Report actual counts.
- Do not pre-warm every pair (a large paid sweep). Warming only the daily bout is the maximum, and needs approval.

**Owner decisions needed:**
- Go or no-go on Phase B at all, after seeing Phase A live; the free announcer may be enough.
- Approve the before-eval and the after-eval separately, with the spend noted.
- Approve 3 to 5 hand-written before-and-after sample beats as the target voice.
- Approve the deploy window, since the deploy resets the cache.

**Done criteria:**
- New offline tests pass; every existing narration test passes unedited; `pnpm test` and `pnpm typecheck` clean; counts reported.
- Before and after eval numbers recorded: rejections not above eval 9 (2 of 75 unavailable, 89.3% first pass), Jev scores not lower.
- Reviewer and Second Reviewer both signed off, the second without seeing the first.
- The diff shows only prompt text and tests: no check, schema, engine or data file.
- Vault note updated.

## Phase C: Later, optional (list only, no detail yet)

- **Announcer audio or TTS:** read the Phase A calls aloud, off by default. Needs a voice choice, a cost check if a paid service is used, autoplay and mute rules, and a screen-reader review to avoid double speech.
- **Owner-picked announcer persona:** choose between voices (a brisk ring announcer, a calm documentary voice). In Phase A that means separate template pools; in Phase B each extra prompt style multiplies the eval and the cache.
- **Announcer lines on share posters:** one call on the poster, from the same pure `ringCall` and the verdict, under the same banned-content test.

Each gets its own plan before work starts.

## Sequence

1. Merge PR #35 (the baseline).
2. Phase A (Normal tier). Free and independent of the model; ship it.
3. Decide on Phase B after seeing A live. It follows the high-stakes path and needs paid-eval approvals.
4. Phase C only on request.
