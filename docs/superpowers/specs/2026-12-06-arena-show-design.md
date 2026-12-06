# The Arena Show: design

Date: 2026-12-06. Status: approved by the owner 2026-12-06, with changes (TDD, later roadmap, nickname rule) folded in. Destination after approval: `docs/superpowers/specs/2026-12-06-arena-show-design.md`, with the phased plan beside it in `docs/`.

## Intent

Animosity v1 works and is honest: a deterministic engine decides who is favored from sourced data, and the AI only narrates. It is live at https://animosity.app. The goal now is a full product that two audiences enjoy at once:

- **Casual visitors** who know little about animals and want a fun "who wins?" with a clear payoff.
- **Wildlife fans and stats people** who value real numbers, source tiers and citations.

Neither group should feel the app was built for the other. The owner wants matchups to feel like an event, with character, a feel and an aesthetic people come back to, without heavy animation and without turning it into a "game game" (no points, levels or game shell). There should be a reason to return. A daily bout is the chosen mechanism.

Why now: v1 migration is finished (own infra, own domain, Phase 6 done 2026-11-30). A first-time-visitor review on 2026-12-01 found the product strong on trust and weak on first impression, payoff and return visits (findings below).

## Review findings this design answers

- Strongest: visible trust (SCORED / NOT COMPARED / NOT MODELED YET on every row, "No sourced value" instead of guesses); the to-scale VS screen; the "Popular numbers we do not use" myth section, buried at the bottom of How it works.
- Picker on a 390 px phone is about 4,600 px tall; about 60% is a 36-line citation list. Fighters are picked from plain-text dropdowns, so there is no animal art until after committing.
- Two "start" buttons in a row ("Start the bout", then "Ring the bell").
- Verdicts read flat: a 14.7 to 1 elephant win and a narrow edge both say "favored". The verdict page is a data sheet (about 2,400 px on a phone) with Share at the very bottom.
- "Rematch" replays the same deterministic verdict, so it is unclear what it is for.
- Results that look like bugs without explanation: the gorilla "avoids" fights yet fights the Komodo In the wild (correct: an aggressive opponent forces it); gorilla 4,067 N vs Komodo 149 N bites shown "not compared: different source tiers".
- Visitors without a shared link land on two empty dropdowns with no example.
- 66 pairs and fixed outcomes give little reason to return.

## Goals

1. **Character.** A consistent "arena show" identity across every screen: a ring announcer voice, a fighter card for each animal, a verdict that lands like a fight-night result.
2. **Layered depth.** Casual surface first; the receipts (tale of the tape, math, sources) one tap away on every result, never removed or softened.
3. **A reason to return.** A daily bout, the same for everyone on a calendar date, with a guess before the reveal and a light streak.
4. **Shareable.** A fight-poster share image per bout, so shared links preview the matchup and verdict.
5. **On the phone.** An installable web app (home-screen icon, full-screen launch).
6. **Then grow the roster** in sourced batches of about 6 animals, each a "new fighters" moment.

## Non-goals

- No accounts, logins, leaderboards, points, levels, badges or currencies **in this project**. These are on the later roadmap (see Later roadmap).
- No App Store or Play Store apps in this project (revisit after the roster grows; store accounts cost money and need the owner's go).
- No heavy animation. Character comes from layout, typography, copy and the existing drawings. Existing light motion stays and respects reduced motion.
- No server-rendered animal or matchup pages for search in this project (direction 3; on the later roadmap).
- No change to how outcomes are decided, except the separately gated graded-labels phase below.
- No analytics or tracking in this project (Architect's call: a privacy-friendly analytics service means a new account and possibly money, so it needs the owner's go; until then, success is judged by the owner's own use and feedback).

## Anti-goals (failure even if it technically works)

- Flavor copy that implies an unscored reason for the result ("the lion's speed wins it", "the shark's teeth decide it"). The narrator's rules already forbid this; announcer, card and poster copy must follow the same rule.
- The casual layer contradicting, hiding or diluting the receipts.
- Any element whose fun comes from luck or randomness in the outcome.
- Guilt mechanics (streak-loss nags, notifications pushing people back).
- The daily bout or any new feature causing paid model calls beyond today's normal cache misses.
- Cards or posters showing a number that has no source in the app.

## Constraints

- **Test-driven development (owner).** Every phase is built test-first: write the failing test, run it and see it fail for the right reason, write the code that makes it pass, then refactor. This applies to frontend, API and content checks (for example the daily-list engine test). CLAUDE.md records this rule for all agents.

- **The engine decides, the AI only narrates.** Engine scoring, `traits.json`, source tiers, verdict text and narration checks are rule-1 territory (CLAUDE.md): change only when a task explicitly says so, with a METHODOLOGY.md changelog row, through the high-stakes tier (Builder, Reviewer, Second Reviewer).
- **No paid calls without asking.** `pnpm eval` costs money; ask first. UI automation must block non-GET requests (`pnpm screenshots` does).
- Every on-screen claim must be backed by data in the app (METHODOLOGY principle "Restrained labels").
- Narration cache key includes the build ID, so each deploy starts the cache empty; production cost per new matchup view is one narration plus one Jev shadow call on a miss.
- In-memory rate limit and daily cap assume one long-running server (Railway, one replica). Nothing here should need more.
- CLAUDE.md workflow: one phase per session; Builder in a worktree plus Reviewer for normal work; UI changes need `pnpm screenshots` checked at phone and desktop widths; tests, frontend tests and type checks after every change.
- Current tests: about 267 backend and 140 frontend; the redesign will touch many frontend tests. Tests may be rewritten when the UI they test is deliberately replaced, but never loosened or deleted to make a failure pass; each changed expectation is called out in the PR.

## Approaches considered

1. **Polish and daily.** Fix the review's friction, add the daily bout, share image and installable app. 2 to 3 weeks, low risk. Easier and stickier but little personality.
2. **The Arena show (chosen).** Everything in 1, plus a real identity: announcer voice, fighter cards, verdict as a fight poster, guess-first daily bout, optional graded labels. 4 to 6 weeks; touches most frontend tests; any narrator voice change needs a paid eval.
3. **Field guide plus arena.** Everything in 1, plus search-indexable animal and matchup pages. 5 to 7 weeks, medium risk (server-side rendering, build and deploy changes). Best for discovery, weak on character.

The owner picked 2 because it is the only one that delivers character and a feel people return to, while keeping the receipts for the technical audience. Matchup pages from 3 may follow later.

## Decided: what gets built

Items marked **(owner)** were decided by the owner. Items marked **(Architect's call)** were proposed during the design conversation and can be changed at approval.

### 1. Arena show identity (Architect's call on specifics)

- **Ring announcer** lines are **templates filled from engine output and sourced traits**, not model output. They cost nothing, cannot invent facts and need no eval. Examples:
  - VS intro: "In the red corner, weighing in at 1,354 kg, the Hippopotamus!"
  - Verdict call: "The judges' card is in: Hippopotamus favored. It outweighs the Lion about 7.2 to 1."
  The verdict call reuses the engine's verdict sentence and deciding fact verbatim; the template adds framing only ("The judges' card is in"), never reasons.
- **A voice guide** (short doc) sets the tone for all non-model copy: fight-night announcer, playful, never claims an unscored reason, never states a number that is not on the tape.
- **Visual system:** keep the current colosseum, warm dark palette, display serif and red/blue corners. Extend it consistently to picker, bout, verdict and share image. No new heavy animation.

### 2. Fighter cards (Architect's call)

One card per animal, used in the picker grid, on the VS screen and on its own (tap to open):

- The animal's existing drawing and name, plus an optional nickname. Nicknames are used only where one genuinely fits and sounds good (owner: no cheesy or forced names; a short, strong one is fine). An animal with no fitting nickname has none. A nickname is pure flavor and makes no factual claim.
- Three headline stats from `traits.json`, each with its tier shown: weight, bite force and home floors. A missing value shows as "No sourced value" on the card; that honesty is part of the identity (Architect's call).
- "The myth": one popular claim about the animal and what the sourced data says. Each myth must cite a source; myths are reviewed for sourcing like any other on-screen claim. Seeds: lion 5,500 N bite, hippo 1,800 psi bite (both already in How it works). Animals without a sourced myth show no myth line rather than a weak one.
- Card copy lives in a frontend content file, separate from `traits.json`, and never feeds the engine or the narrator. Each myth's citation lives in that file next to the myth.
- Phase 1 includes the research: agents find and cite myths for the other 10 animals; the owner reviews all card copy (nicknames and myths) in the PR. Myth sources do not change `traits.json` values or tiers, so this is not rule-1 work (Architect's call).

### 3. Picker (Architect's call)

```
ANIMOSITY                         [Today's bout ▸]
Who's favored, and why.

Pick your fighters
[hippo] [lion ] [croc ] [gorilla]     ← grid of fighter tiles with art
[shark] [rhino] [tiger] [polar  ]        tap = red, second tap = blue
[eleph] [orca ] [komodo][grizzly]

Floor:  (Land) (Shallows) (Deep water)   ← compact chips, not big cards
Rules:  (Arena) (In the wild)

[  To the ring  ]                       ← one primary button
```

- Fighter grid with art replaces the dropdowns (accessible: real buttons, keyboard, screen-reader labels; the selected red/blue state is obvious).
- Compact floor and rules controls; the big terrain cards go.
- With nothing picked, the page shows a ready-made suggested matchup or the daily bout so the first view is never empty.
- The 36-line citation list moves off the picker to a Sources page (or the How it works page). Every verdict keeps its own sources.

### 4. VS screen: "Make your call" (Architect's call)

```
       SANCTIONED BOUT · On land · Arena
   [hippo drawing]   VS   [lion drawing]       ← to scale, as today
   "In the red corner, weighing in at 1,354 kg..."

   Who's favored?
   ( Hippopotamus )  ( Too close to call )  ( Lion )
                [ Ring the bell ]     skip the call
```

- Only one "start" step: the picker's button goes to the ring; "Ring the bell" starts the bout.
- The call is optional on every bout and required for the daily streak. It is stored only on the device.
- The POST that triggers narration must still not be sent by screenshot automation (keep `pnpm screenshots` blocking non-GET).

### 5. Verdict screen: poster first, receipts below (Architect's call)

```
   THE JUDGES' CARD
   HIPPOPOTAMUS FAVORED
   It outweighs the Lion about 7.2 to 1.        ← the deciding fact
   Your call: Hippopotamus ✓                    ← if a call was made
   "The Hippopotamus drives the Lion off..."     ← narrated climax, when available
   [ Share poster ]  [ Swap the floor ]  [ New matchup ]

   ▸ The receipts: tale of the tape, the math, sources   ← collapsed, one tap
```

- The headline, the deciding fact and your call sit above the fold on a 390 px phone; Share is no longer at the bottom.
- Receipts are collapsed by default on phones and may be open by default on desktop (builder's choice); their content is unchanged.
- "Rematch" is replaced by **Swap the floor**: same pair on a different terrain or rules, which is the variation that can change the outcome.
- Results that look like bugs get a one-line plain explanation (UI copy shown near the verdict, never appended to the engine's verdict sentence and never sent to the narrator), from data the engine already has, for example "The Gorilla usually avoids fights, but the Komodo dragon is aggressive, so it can't back off" and "Bites not compared: the two numbers come from different kinds of study." These describe existing rules only (see METHODOLOGY); if any wording would change verdict text, it moves to the rule-1 phase.
  Scope (Architect's call): one line for each case where a visible trait seems to contradict the outcome: a reluctant animal forced to fight In the wild by an aggressive opponent; bites shown but not compared (missing value, different tiers, different teeth); a gate decided before size was weighed. Gated outcomes already have explanations. If the frontend lacks a field it needs, adding read-only fields to the fight response (OpenAPI spec, zod, generated client) is normal-tier API work, as long as scoring and verdict text are untouched. The frontend must not re-derive the outcome itself.

### 6. Daily bout (owner chose the daily mechanism; specifics are the Architect's call)

- One featured bout per calendar date, the same for everyone on that date (device local date, like Wordle). Schedule is a hand-curated list indexed by days since an epoch date stored with the list; the epoch is the date Phase 5 ships (set in that PR). No database.
- Each entry pins a pair, a floor and a ruleset (Arena or In the wild). A test runs every entry through the real engine and fails if any resolves to something other than favored or even, so a future engine or `traits.json` change cannot silently break the list. Where the list lives so both that test and the frontend can use it is the builder's choice (Architect's call).
- Curated to outcomes the three-way call fits: "favored" and "too close to call". No gated outcomes (no contest, indeterminate, no engagement) in the daily list, since they have no fight to call. Each entry may carry an optional "why it's interesting" line, which must follow the voice guide and sourcing rules.
- The list covers at least 60 days at launch; when it runs out it repeats from the start until roster batches extend it.
- Flow: daily card on the picker → VS with the call → bout → verdict poster with "Your call" and the streak.
- **Streak:** days in a row on which the player made a daily call; plus a lifetime count of correct calls. Stored in `localStorage` only, no accounts, no notifications. Missing a day resets the streak quietly.
- **Scoring a call (Architect's call):** naming an animal is correct when the engine favors it; "Too close to call" is correct only when the outcome is even. Skipped calls count neither way and do not extend the streak. The first call on a given daily is locked; revisiting shows it again and doesn't count twice. Calls on non-daily bouts show right or wrong on the verdict but don't touch the streak or the count.
- **Daily links (Architect's call):** each daily has its own URL carrying its number (for example `/daily/14`). Opening an old daily shows that bout, but only today's daily counts toward the streak. A shared daily link shows the matchup but hides the verdict until the visitor makes a call or skips it.
- Cost: each daily matchup is a single cached narration after the first view per deploy.
- "Swap the floor" creates a new bout exactly as if the user picked it in the picker, so its cost is a normal cache miss and that is accepted. The fight request stays one POST returning verdict and narration together; no API split (Architect's call).

### 7. Share poster (Architect's call on look; method left to builder)

- Each bout's share link previews as a 1200 x 630 fight poster: both drawings, names, floor and rules, the verdict headline and deciding fact. No narration text, no numbers that are not on the tape.
- **Daily links get a spoiler-free poster** (matchup, floor, rules and "Make your call", no verdict), so chat-app previews don't give away the answer (Architect's call).
- Today there is one generic `og-image.png`. Per-bout previews need the server to serve bout-specific `og:` tags and images. Shared links today are query-string URLs on `/`.
- The Share button prefers the native share sheet on phones and falls back to copy-link.

### 8. Installable web app (owner wanted a phone presence; method is the Architect's call)

- Web app manifest, icons (including Apple touch icon), theme colors, standalone display. Launches to the picker; the daily bout is one tap.
- A service worker is optional. If one is added, it must never cache or replay `/api/*` requests, and `pnpm screenshots` keeps blocking service workers.

### 9. Graded verdict labels (rule 1; separate gated phase; needs the owner's explicit go)

- Problem: "favored" reads the same at +0.6 and +3.1. Proposal: tiered labels by advantage score (for example "Edges it", "Favored", "Clear favorite"). Exact labels and thresholds are decided inside that phase.
- This changes verdict text: METHODOLOGY.md update with a changelog row in the same change, high-stakes tier, narration-check review (verdict sentence is appended to the finish beat), and a paid eval only with the owner's permission.
- Must respect "Restrained labels" and "No percentages". No other phase depends on it.

### 10. Narrator voice tune (optional; after the identity ships)

- Only if the announcer templates leave the narrated beats feeling off-tone. A prompt-style change only; narration checks are unchanged.
- Requires a paid `pnpm eval` with the owner's permission before and after, with Jev's shadow scores as the quality monitor. Rejection rate must not rise above the current level (staging eval 9: 2 of 75 unavailable, 89.3% first pass).

### 11. Roster growth (owner chose "both, in order")

- Batches of about 6 animals after the identity phases ship. Candidates the owner named or that people search for: wolf, eagle, anaconda, wolverine; the batch list is chosen at the start of each batch.
- Each batch: sourcing research into SOURCES.md with tiers, `traits.json` entries, drawings, fighter cards, daily-list additions, METHODOLOGY changelog row, high-stakes tier, paid eval with permission.
- Each batch ships as a "new fighters" moment on the picker.

## Later roadmap (owner, not in this project)

- **Accounts and social play:** optional accounts so players can show their streaks and other achievements, compare with others and possibly see leaderboards; further light gamification beyond the daily call. Design it once the daily bout has shown people come back. The device-only streak in this project should be stored so it can later be attached to an account without loss.
- **Direction 3, field guide:** search-indexable animal and matchup pages ("Hippo vs Lion: who's favored and why").
- **Store apps** once the roster is larger.

## Phase order

1. Voice guide, fighter-card content and Sources page move (content and copy; normal tier).
2. Picker redesign with fighter grid (normal).
3. VS "Make your call" and announcer intro (normal).
4. Verdict poster, receipts drawer, Swap the floor, plain explanations (normal).
5. Daily bout and streak (normal).
6. Share poster and per-bout previews (normal; touches the server's static-site and security headers, so the Reviewer checks CSP and caching).
7. Installable web app (normal).
8. Graded verdict labels (high stakes; only with the owner's go).
9. Narrator voice tune (optional; paid eval with permission).
10+. Roster batches (high stakes each).

Phases 2 to 4 can be a single redesign phase if that is easier to review; the builder decides when writing the plan.

Plan depth (Architect's call): Phases 1 to 7 planned in detail; Phases 8 to 10+ at outline level, each re-planned in its own session when it starts.

## Left to the builder

- Component structure, file layout and state handling; whether redesign phases merge.
- How per-bout share images are produced (built ahead of time or rendered on request with caching), within the constraints above.
- Exact visual details within the existing palette and type; receipts open or closed by default on desktop.
- The suggested-matchup choice on an empty picker.
- Daily list contents and order, within the curation rules above.
- Test strategy for the new screens, keeping coverage at least at today's level.
