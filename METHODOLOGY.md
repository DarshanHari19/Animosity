# Animosity Methodology

Version 1 spec, Oct 21, 2026. How Animosity sources animal data and decides who is favored. Updated whenever the method changes.

Status: v1 engine implemented.

## Principles

- **Rules decide, the model narrates.** A deterministic engine picks the outcome from sourced traits. The language model only writes the play-by-play and cannot change the result.
- **Every number has a source tier.** Unknown values are never filled with a guess.
- **No percentages until they mean something.** The engine produces a transparent advantage score, not a win probability.
- **Outcome, evidence, and plausibility are separate.** A matchup can be absurd and still have a clear deciding factor.
- **Restrained labels.** Every claim on a result card must be supported by data in the app.

## Settings

| Setting | Options | Default | Controls |
|---|---|---|---|
| Environment | land, shallow_water, deep_water | land | Where the encounter happens and how well each animal functions there |
| Mode | realistic, forced_fight | realistic | Whether animals are willing to fight |
| Encounter | face_off (ambush planned) | face_off | How the encounter starts |

UI default: Arena (forced_fight). In the wild (realistic) is optional.

**Realistic:** animals behave as they do in the wild. Reluctant animals may back off; an animal that can't function in the environment means no contest.

**Forced fight:** no retreat; environmental disadvantages count. If one animal can't function in the environment, the other is favored by environmental advantage. Example: blue whale vs. African elephant on land favors the elephant; in deep water it favors the whale.

## Outputs

| Output | Values |
|---|---|
| Outcome | favored {animal}, even, no_engagement {animals}, indeterminate, no_contest |
| Deciding factor | fighting_ability, environmental_advantage, behavior, null |
| Evidence quality | mostly_higher_tier, mixed, mostly_lower_tier_or_unknown |
| Encounter label | hypothetical, ranges_overlap, documented (v1: always hypothetical) |
| Advantage score | number, or null for gated outcomes |
| Factors | list of {name, value, reason} |

UI labels: "[Animal] narrowly favored", "[Animal] favored", "[Animal] clearly favored" (scored favorites, graded by the rule after Step 4), plain "[Animal] favored" for a terrain-gated favorite (no numeric margin), "Too close to call", "No fight: [Animal] backs off" / "No fight: both animals back off", "Indeterminate", "No contest". Evidence: "Mostly higher-tier sources", "Mixed sources", "Mostly lower-tier or unknown sources".
Even explanation: "Scored factors (body mass, comparable bite force, environment) don't separate these two." Result-card scope: "v1 scores body mass, environment, and, where comparable, bite force."
When a scored Environment factor is present, favored verdicts add "and the {Other} is hampered in {environment}" if the other animal is hampered, or "despite being hampered in {environment}" if the favored animal is hampered. These are descriptions of the existing factor, not changes to scoring.

The engine's verdict sentence, appended by the server to the narrated finish beat, names the same grade: "The {Animal} is narrowly favored: ...", "The {Animal} is favored: ..." or "The {Animal} is clearly favored: ...", followed by the same scored explanation as before. A terrain-gated finish stays "The {Animal} is favored: the {Other} can't function {environment}." The model is never given the grade. The server owns the verdict, and model-written text may not state one at all (changed Dec 27, 2026 after three review rounds). The narration prompt carries one added instruction: the server announces the verdict after the narration, so beats and the climax must never state a verdict or use verdict words (who wins, who is favored, a favorite, odds, chances or likelihood of winning, any grade); describe the action only, and the climax still follows the outcome choreography in the prompt. The prompt's other instruction lines are worded without the reserved words below (they say "the animal the outcome names" and "the other animal", not "the favored animal", "the winner" or "the loser"), because models repeat the vocabulary they are given; a test scans the whole prompt for reserved words, and the prohibition line itself, which has to name what is forbidden, is the one allowed exception. Narration is then checked by what the code does, and no more:

- **One reserved-vocabulary check, on model-written text only.** It looks at the non-finish beats and the climax, never at the server's appended verdict sentence. It is case-insensitive and word-bounded, applies whichever animal is named, and has no negation exception: "not favored" is rejected like "favored". It does not work out who a sentence favors, at what grade, or whether it is negated. A text containing any of these is rejected, and the retry names the words found:
  - the whole `favor` family: favor, favors, favored, favoring, favorite, favourite, favorable (so the three grade phrases are covered, and so is a "favored side" of a limb);
  - winner, winners, victor, victors, victory, victories, victorious, victoriously;
  - odds, except the idiom "at odds with";
  - "likely", "bound" or "expected" to win or prevail (up to five words between, see below), and to beat or defeat **only with an animal object**, exactly as after a modal below ("is likely to beat the hippo", "is expected to defeat its opponent"): "likely sidesteps", "expected to lunge" and "is likely to turn and then beat a retreat" are not this;
  - "will", "would", "should" or "shall" (**up to five words between**, a comma allowed after a word, never across a full stop, semicolon or colon: "will probably", "will have", "will almost certainly have", "will, almost certainly, have") followed by win, prevail, won or prevailed; or by "be" or "been", up to two more words, and then winning, prevailing, beaten or defeated ("will be winning", "will have won", "will have been thoroughly defeated"). "prevailing" counts only after "be", and not when a weather noun follows it directly (winds, wind, currents, current, tides, tide, conditions, condition, weather, breeze, breezes, swell, swells, flow, flows, gust, gusts): "will be swimming against prevailing currents" passes, while "will be prevailing", "will be prevailing over the Lion" and "will be prevailing against the current" are still reserved. (One adjective before the noun, as in "prevailing southerly winds", is not covered and is rejected when it falls within the two words after "be".) The same five-word allowance applies to "likely/bound/expected to ... win". The repetition is bounded and unambiguous (a word, an optional comma, spaces), so it cannot backtrack badly (a long hostile beat is tested). A sixth word is out of reach: a known limit, below;
  - the same modals followed by beat, beating, beaten, defeat, defeating or defeated **and then an object that is one of the two selected animals, by name or by short form** (with an optional "the", or "by the" for the passive), or "its/the opponent", "its/the rival" or "its/the foe" ("will beat the Lion", "will beat the hippo", "should defeat its opponent", "would have beaten the great white"). Short forms live in one small map, `narration-animal-aliases.ts`: Lion: lioness; Grizzly bear: bear, grizzly; Saltwater crocodile: crocodile, croc, saltwater croc, saltie; Gorilla: silverback, ape; Hippopotamus: hippo; Great white shark: shark, great white; Rhinoceros: rhino; Polar bear: bear; African bush elephant: elephant, bush elephant; Orca: whale, killer whale; Komodo dragon: komodo, dragon; Tiger: none. The legacy non-finish checker keeps its own private copy of its five aliases (that file is unchanged); a test reads its source and fails if this map knows less. This is a fixed pattern built from the names: it does not work out who the subject is and does not parse negation. "should beat a retreat" and "will beat the water with its paws" pass, and so does a possessive of a name or short form, in both spellings: "the hippo's tail", "the Hippopotamus's jaws", "the Hippopotamus' jaws" (a possessive of a long name is not rescued by a shorter alias: "the grizzly bear's tail" passes). The name ends at a non-word character, so a name such as "Lion (adult)" still matches;
  - "probably" or "probable" followed by wins, win, winning, won, prevail, prevails or prevailed (up to two words between), and "is/are/was/were/be/been probably prevailing" or "probably be prevailing" (with the same weather-noun exception). "probably faces prevailing winds" passes;
  - chance, chances or likelihood of or to win, winning, beat, beating, defeat, defeating, prevail, prevailing, survive or surviving (up to two words between): "takes a chance", "takes no chances" and "chances a leap" are not this;
  - probability, probabilities;
  - verdict, verdicts; "too close to call" (the engine's own even wording, which the model must not echo on any outcome); "comes out on top", "come out on top", "coming out on top" and "came out on top" ("comes out on top of the bank" is a place and passes); "smart money"; and the exact form "has the edge" or "have the edge" ("the water's edge" and "edges closer" are movement and pass).
  - "threshold" is not on the list, because it is also a place ("crosses the threshold of the shallows"). The number checks that existed before graded verdicts reject a number the beat does not cite, so "below the 1.2 threshold" is rejected when 1.2 is not in the fight's own evidence; if the evidence does contain that number (for example a 1.2-to-1 mass ratio), "crosses the 1.2 threshold" passes, and an unnumbered "above the threshold" passes. Both are residual risk (below).
- **Two exceptions, fixed phrases and no negation parsing.** Whitespace is normalised before matching. "at odds with" is skipped everywhere. these fixed forms are skipped only in the climax of an even outcome, because accepted even climaxes end that way: "with no winner", "with no clear/outright/single/declared winner", "without a/an/any winner" (also with clear, outright, single or declared), "no clear/outright/single winner", and "neither declared the winner" ("neither is/was declared", "neither animal is declared"). In a beat, or in the climax of a favored, terrain-gated or no-engagement outcome, they are rejected like any "winner". Any other form is rejected: "The Lion is no winner", "is not no winner", "ends with a winner", "is a clear winner", "neither is the winner" and "There is no winner". ("The Lion is no clear winner" falls under "no clear winner" and passes in an even climax.) The exception does not switch the check off for the rest of the sentence: "The standoff ends with no winner, yet the Hippopotamus is the winner" is rejected on its second "winner".
- **The win family (win, wins, won, winning) is not reserved.** Against the recorded narration corpus it would newly reject real accepted narration ("neither animal wins the clash"), so it stays with the checks that existed before graded verdicts, which are unchanged (except that the two winner checks now recognize listed short names as the subject, Dec 29, 2026, see the next item) and still run: the wrong-animal winner check on beats and on the climax, the even-matchup check, the non-finish contradiction check, and the climax limits (no numbers, percentages, reasons or "hypothetical").
- **The two wrong-winner checks recognize listed short names as the subject (changed Dec 29, 2026).** The check on beats (`narration-text-checks.ts`) and the check on the climax (`narration-climax.ts`), which reject the other animal winning in a favored outcome and any named winner in an even one, looked for the animal's full name only. So a short name as the subject of a win passed them, with the Lion favored: "The great white wins." in a beat, and "The hippo wins." or "The hippo defeats the Lion." in the climax, while the full-name forms were rejected. (The non-finish contradiction check keeps its own private list of short names (bear, crocodile, croc, shark, hippo, rhino) and already rejected "The hippo wins." in an ordinary beat as a `non_finish_verdict`; it does not read the climax, and it is unchanged.) Both checks now treat every short form in `narration-animal-aliases.ts` as the animal: the same patterns, the same verbs, the same negation rule, with the name matched more widely. The short forms are read from the map when the check runs, so a form added to the map is covered with no other change. No verdict vocabulary and no pattern was added. A sentence the full name rejects, the short form rejects, and the other way round ("The hippo wins the race to the bank" is rejected like "Hippopotamus wins the race to the bank"; "The hippo lunges", "The croc rolls", a possessive such as "the hippo's tail", a plural such as "the hippos" and a negated clause such as "The hippo wins no ground" pass as they do with the full name). The animals searched are the two in the matchup: a short form of an animal that is not in it ("the shark" in a Lion against Hippopotamus fight) is no subject, as its full name was not. Full names are matched exactly as before and are never rewritten: "Grizzly  bear" with two spaces inside still does not match, and is not read as the short form "bear" either. **A short form both animals answer to is rejected (owner decision, Dec 29, 2026).** Today that is "bear", for the Grizzly bear and the Polar bear. In such a matchup a winner claim whose subject is only the shared word ("The bear wins.", "The bear beats the Polar bear.", "The bear drives the Polar bear off." in the climax) is rejected whichever animal is favored, and in an even outcome, because it cannot be told which bear is meant. Ordinary action with "the bear" as the subject ("The bear lunges", "The bear rolls", "The bear's jaws close") passes. The longest spelling is read first, so "the polar bear" and "the grizzly bear" are their own animals and are judged as their full names are, and the correct winner is never rejected for the "bear" inside its name.
- **What this does not do.** It does not detect a mass equivalent or a probability that uses no listed word, and "The Lion narrowly wins" (no listed word) is judged only by the older checks, as it was before graded verdicts.
- **Known residual risk.** A fixed list cannot catch every free paraphrase: "should take this", "the clear pick" and similar wording pass, as does "narrowly beats/wins", which is left to the older winner check. Also passing: an unnumbered or evidence-numbered "threshold" (see the list above); and, in an even climax, "ends without a winner and the Lion wins" and "There is no clear winner and the Lion wins" (as on main), because the climax check that existed before graded verdicts treats "without" and "no" as negating the clause (this predates Phase 8; closing it would be a separate, owner-approved check). Known false positives, accepted as very low likelihood: "would prevail against the current" (a modal "prevail" is always reserved), "has the edge of the bank", and **a race to a place**: a modal, or likely/bound/expected to, beat or defeat aimed at an animal's name or short form is rejected even when it means arriving first ("should beat the Hippopotamus to the bank", "The Orca should beat the shark to the surface", where "shark" is an alias). The other direction of the same limit: a pronoun object is not an animal, so "is likely to beat it" and "will beat it" pass. A sixth intervening word after a modal gets through, and so does a nickname that is in neither the name nor the alias map (such as "the big cat"); "probably" and "chance/likelihood of" still allow only two words between. Gaps that predate this rule and are not closed by it: "going to win" and "set to win"; the other modals (can, could, may, might win); "triumph"; "would not survive"; and objects that are generic or carry an adjective rather than a name, short form or "its/the opponent, rival, foe" ("the other animal", "the larger Hippopotamus", "both animals"). Also passing, with a full name and a short name alike, because the winner checks read a name followed directly by a verb: "has won" ("The great white has won."), "then wins" ("The great white then wins."), a verb in brackets ("The great white (wins)."), and a short name joined by a hyphen ("The great-white wins."), which is not the listed "great white". The hyphen limit also works the other way, as a known false positive, for the two bears: "The polar-bear wins." is rejected even with the Polar bear favored, because a hyphen is not a space, so "polar-bear" is not the full name "Polar bear" and the standalone word "bear" in it is read as the shared short name (a test pins this). One more false positive, accepted: "the Lion's will to win" (a noun "will" before "win"). The design accepts all of this. The planned monitor is Jev's shadow review, which logs model-written text without blocking it (README, "Jev shadow observations"); an eval run after this change shows how often the model still reaches for the reserved words.

A failed check gets the usual one corrective retry. The narration cache key carries a finish-format revision, so an entry written with an older verdict sentence is never read, even when a deployment reuses a build ID.

Narration (5 to 8 beats) only for favored and even. Other outcomes return a one-line explanation, no LLM call.

## Source tiers

| Tier | Meaning |
|---|---|
| 1 | Measured on real animals, peer-reviewed |
| 2 | Modeled or estimated in peer-reviewed research |
| 3 | Reference summary not yet traced to a paper (Wikipedia, ADW) |
| null | No reliable source; stored as null, never guessed |

Never used: video compilations, fight forums, "who would win" wikis, language-model knowledge. Bite force stored in newtons. Full list: SOURCES.md.

## Environment levels (replaces functions_in)

Each animal has a level for each environment: full, hampered, or cannot.
- Shallow water: water an adult land mammal can stand in, such as a river edge.
- Deep water: water too deep to stand in.
- Levels are model assumptions, not measurements. Sources support habitat use only (see SOURCES.md, functions_in review). "cannot" is reserved for cases no reasonable person would dispute.

| Animal | Land | Shallow water | Deep water |
|---|---|---|---|
| Lion | full | hampered | cannot |
| Grizzly bear | full | full | hampered |
| Gorilla | full | hampered | cannot |
| Rhinoceros | full | hampered | cannot |
| Hippopotamus | full | full | hampered |
| Saltwater crocodile | hampered | full | full |
| Great white shark | cannot | cannot | full |
| Tiger | full | full | hampered |
| Polar bear | full | full | hampered |
| African bush elephant | full | full | hampered |
| Orca | cannot | cannot | full |
| Komodo dragon | full | hampered | hampered |

The five additions use unsourced temperament labels (tier null): Tiger, Orca,
and Komodo dragon aggressive; Polar bear and African bush elephant defensive.
These are model assumptions, not sourced behavior findings. Komodo mass and
snout-vent length come from a sex-unrecorded sample despite the app's adult-male
profile. Missing lengths and speeds stay null. Length definitions differ across
sources and do not enter scoring or cube-root mass scaling.

## How the outcome is calculated

**Step 0: Input validation.** Runs first, even if a gate would apply. Mass for both animals must be finite and greater than 0; any compared bite force must be finite and greater than 0. Otherwise a clear validation error. Never NaN, Infinity, or a fallback result.

**Step 1: Environment check.** Uses each animal's level for the selected environment.
- Both cannot: indeterminate.
- One cannot: realistic returns no_contest; forced_fight returns the other animal favored, environmental_advantage.
- Otherwise continue to scoring. Gates apply even when the level's source tier is null.

**Step 2: Behavior check (realistic only).**
- reluctant(x) = temperament "avoids" or fighting_style "bluff"
- An animal backs off if it is reluctant and the other is not "aggressive". Checked symmetrically for both.
- If either backs off: no_engagement listing every animal that backs off; deciding factor behavior.

**Step 3: Factors.**

| Factor | Rule | Notes |
|---|---|---|
| Size | 0.8 × (log2(mass A) − log2(mass B)) | Counts doublings so huge ratios don't dominate. 0.8 is a tuning choice |
| Bite force comparison | 0.5 × (log2(bite A) − log2(bite B)), only when both values are non-null, both source tiers are non-null and equal, and both bite_point values are non-null and equal; otherwise 0 | Source-tier and bite-point filters, not proof of the same measurement method. Compares bites to each other, not bites against defenses |
| Environment handicap | −0.8 if A is hampered; +0.8 if B is hampered; both hampered cancel out | Lost footing, speed, and grappling, not lost mass. 0.8 equals the size score of a 2:1 mass edge. Set by calibration against the anchors below |

**Calibration anchors** (design expectations, not findings):
- Saltwater crocodile vs Lion, shallow water: crocodile favored (about +1.7)
- Saltwater crocodile vs Lion, land: too close to call (about +0.1)
- Hippopotamus vs Saltwater crocodile, deep water: hippopotamus favored (about +0.59)
- Saltwater crocodile vs Grizzly bear, land: too close to call (about +0.07)
- Hippopotamus vs Lion, shallow water: hippopotamus favored (about +3.1)

Differences of logs are used instead of log of a ratio to avoid overflow.

**Step 4: Decide.** advantage_score = sum of factors. 0.5 or more favors A; −0.5 or less favors B; otherwise even (no decisive advantage on the scored factors). With bite excluded, an animal needs about a **1.54x mass advantage** to be favored, since 0.8 × log2(1.54) ≈ 0.5.

**Verdict grades (presentation only; added Dec 22, 2026).** The outcome, the favored animal and the 0.5 cutoff above are unchanged. A favored result whose deciding factor is fighting_ability is labelled by the size of its final, unrounded advantage_score, whichever corner the animal is in:

| Label | \|advantage_score\| | Size-only equivalent |
|---|---|---|
| [Animal] narrowly favored | 0.50 up to (not including) 1.20 | about 1.54x mass |
| [Animal] favored | 1.20 up to (not including) 2.40 | about 2.83x mass (1.5 doublings) |
| [Animal] clearly favored | 2.40 or more | 8x mass (3 doublings) |

- Each lower bound is inclusive. The size-only equivalent is what the mass factor alone would need (0.8 × log2 of the ratio), with no bite or environment factor; it explains the bands and is not how the label is chosen.
- A terrain-gated favorite (deciding_factor environmental_advantage) has no numeric margin, so it stays plain "[Animal] favored" with its terrain explanation. Even stays "Too close to call"; gated outcomes are unchanged.
- The label describes the score. It is not a probability, and no poster or preview states a mass equivalent or a threshold: those appear only here and on How it works. Narration is held to this by the reserved-vocabulary check (see the list under UI labels), which rejects verdict, grade and odds words in model text; it does not detect a mass equivalent or threshold that uses no listed word (see its known residual risk).
- How it works states the bands as "0.5 to under 1.2" and "1.2 to under 2.4" (each lower bound inclusive) on the final, unrounded absolute score, writes the equivalents as "times as heavy", and says plain "favored" also covers an Arena win decided by terrain (exactly one animal can't function; in the wild that case is no contest, and when neither can function the result is indeterminate).
- A verdict sentence stored from an older wording (a cached or recorded finish) is recognised by its marker and shown under the result's current grade with its evidence sentence unchanged, so the explanation never disagrees with the headline.
- Share pages version the poster image in their OG and Twitter tags with the poster revision (`…/share/<name>.png?v=3`: the wording revision, which also keys the narration cache, plus the revision of the poster's artwork). The page URLs and the generic og-image stay as they were, and the server serves the same file whatever the query.
- The animated edge meter keeps its ±0.5 lean and shows no tier marks; its final position is the same score. The short announcer call stays generic. A daily's page, poster and share preview stay spoiler-free (no verdict, so no grade).
- One pure function, `verdictGrade` / `favoredPhrase` in `artifacts/api-server/server/verdict-grade.ts`, reads `outcome`, `advantage_score` and `deciding_factor` for the server's finish sentence, the frontend and the static share build. There is no new API field. Over the 12-animal roster (both corner orders, three floors, both modes) 418 of 792 results are scored favorites: 88 narrowly favored, 166 favored, 164 clearly favored (min 0.557, median 2.03, max 6.01).

**Step 5: Evidence quality.** Tiers of every field consulted: environment level always; temperament and fighting_style when the behavior check ran; mass when factors ran; bite force when compared. Null counts as lower tier. Share of tier 1 or 2 at 2/3 or more: mostly_higher_tier. 1/3 or less: mostly_lower_tier_or_unknown. Otherwise mixed.

**Step 6: Encounter label.** Always hypothetical in v1.

## Tests

- 15 matchup expectations (see REPLIT_BUILD_LOG.md and engine.test.ts). These are requested design expectations, not verified scientific findings.
- Swap-order tests for all 15: scores and factor values reverse sign; the outcome stays the same.
- Validation tests for step 0.
- Verdict grade tests: just below, at and just above 0.50, 1.20 and 2.40 for positive and negative scores; both corner orders for real pairs at the measured boundaries (Lion over Komodo dragon on land about 1.208, Hippopotamus over Gorilla on land about 2.409, Orca over African bush elephant in deep water about 0.557); the roster distribution (88 / 166 / 164); terrain-gated, even and unscored results never graded. The server finish wording, evidence citations and the route fallback are tested on the server, as is the reserved-vocabulary rule: every verdict claim the reviewers got through (a clear favorite, likely to win, "clearly favored without a doubt", a terrain-gated "cannot fight" sentence, an adjective before the name, "emerges as the clearly favored winner", even odds, "meaning triple the mass", "below the 1.2 threshold") and the direct forms added in the fourth round ("will win", "will beat the Hippopotamus", "will beat the hippo", "will beat the great white", "will almost certainly have won", "will very likely have beaten the Hippopotamus", "should defeat its opponent", "will be winning", "will have won", "victoriously", "chance to defeat", "a high likelihood of winning", "likely to beat", "the verdict", "too close to call", "comes out on top", "smart money", "has the edge over") is rejected as an ordinary beat and as the climax, end to end through the narrator with a mocked provider (one corrective retry, final rejection), on scored, terrain-gated and even results and whichever animal is named, with no negation exception; "with no winner" and "without a winner" are accepted only in the climax of an even outcome and rejected in a beat and on scored and terrain-gated results, as are "is no winner", "is not no winner" and the double-space form; the idiom "at odds with", the real accepted even climaxes from docs/evals, "takes no chances", "chances a leap", "narrowly beats the Hippopotamus to the bank", "likely sidesteps", "expected to lunge", "should beat a retreat", "will beat the water with its paws", "comes out on top of the bank", "probably faces prevailing winds", "will be swimming against prevailing currents", "is likely to turn and then beat a retreat", "crosses the threshold of the shallows", "the water's edge" and a cited mass comparison are accepted; the win family is not reserved; the server's own appended finish is never checked as model text; and the narrator prompt carries the instruction. The checks that existed before graded verdicts are unchanged, except that the wrong-winner checks on beats and on the climax now recognize listed short names as the subject (Dec 29, 2026; see the item under "The win family" above). That rule is tested on the server with every short name on the list against every other animal, exact expectations for the full name recorded from before the change, a shared short name ("bear"), full names with two spaces inside, repeated mentions, word boundaries, negation, an even outcome, and end to end through the narrator. The route returns the unrounded score on the wire when narration fails, and a legacy cache entry misses. On the frontend, the verdict page, narration-unavailable fallback, finish splitting (a legacy suffix is shown under the current grade), poster and share-preview copy (with the versioned poster image URL, and the server serving it like the plain one), the How it works wording of the bands, equivalents and terrain exception, long-name poster headline fit and the final meter naming the same animal are tested on the frontend.
- If a test fails, the rule or expectation changes only by an explicit, logged decision.

## Known limitations and open questions

- [ ] **Confidence method.** None validated yet.
- [ ] **Fighting style weights.** Charging, grappling, ambush matter, but any numeric value today would be arbitrary.
- [ ] **Ambush encounter.** Disabled until first-strike effects have a basis.
- [ ] **Defenses.** The bite comparison measures who bites harder, not how well a bite gets through the other animal's body. Needs sourced hide_thickness_mm and canine_length_mm for most animals first.
- [ ] **Estimating missing bite force.** Only with a validated relationship for that animal group, and only if it doesn't double-count size.
- [ ] **Encounter labels.** Ranges overlap needs range data; documented needs a curated list of field studies.
- [ ] **Both animals incapacitated.** Returns indeterminate; no endurance comparison until there's evidence.
- [ ] **Sex and age.** All profiles are adult males; adult females planned.
- [ ] **Tuning cases.** Gorilla vs. grizzly in forced fight (about −0.15 with Gorilla as A, even). Decide and log.
- [ ] **Environment handicap size.** One fixed value for every hampered animal. Real effects vary by animal, opponent, depth, and footing.
- [ ] **Two water levels.** If shallow vs. deep keeps causing confusion, merge them into a single water environment.

## Changelog (newest first)

| Date | Change | Reason |
|---|---|---|
| Dec 29, 2026 | The two wrong-winner checks, on beats and on the climax (the other animal winning in a favored outcome, any named winner in an even one), recognize the short names on the narration alias list ("the hippo", "the great white") as the animal, the same as its full name: same patterns, wider name matching, no new verdict vocabulary; full names are matched exactly as before. A short form both animals answer to ("bear" for the Grizzly bear and the Polar bear) is rejected as the subject of a winner claim whichever animal is favored (owner decision). Every other narration check, including the non-finish contradiction check, is unchanged | A short-name subject could state the wrong winner: with the Lion favored, "The great white wins." passed in a beat and "The hippo wins." and "The hippo defeats the Lion." passed in the climax, while the full names were rejected |
| Dec 29, 2026 | Share posters draw the animals' rigs (the pictures the app draws) instead of the old figures, and an animal with no rig yet gets a named placeholder; the poster image URL in the share tags moves from `?v=2` to `?v=3` (the poster revision is the wording revision plus an artwork revision) so caches refetch. No scoring, trait, source, verdict or narration rule changes | The posters were the last place the old drawings were used; the version in the URL is what makes a crawler or cache that holds an older poster fetch this one |
| Dec 27, 2026 | Model-written narration (beats and climax) may not state a verdict: the narrator prompt gains one instruction and its own instruction lines are reworded to avoid the reserved words ("the animal the outcome names" and "the other animal" for "the favored animal", "the winner" and "the loser"; same meaning and choreography), the narration cache key gains a finish-format revision (a reused build ID cannot serve an old finish), poster image URLs in the share tags carry `?v=2`, and one reserved-vocabulary check rejects favor-family words, winner, victor, victory, odds, likelihood or chance of winning or beating or defeating, "will/would/should win" and its inflections (will have won, will be winning, will be beaten), "will beat" or "should defeat" an animal (by name or short form such as "the hippo") or its opponent, allowing up to five words after the modal, probability, verdict, "too close to call", "comes out on top", "smart money" and "has the edge", with no negation exceptions (the idiom "at odds with" is excepted everywhere; "with no (clear) winner", "without a winner" and "neither declared the winner" only in the climax of an even outcome). This replaces the Dec 22 attribution, grade-owner, odds-proximity and mass-equivalence heuristics, which review showed both accepted contradictory verdicts and rejected ordinary action wording. Every check that existed before graded verdicts is unchanged | The server's finish is the only place a verdict appears; a vocabulary rule is simpler and easier to verify than working out who a sentence favors, at what grade, and whether it is negated |
| Dec 22, 2026 | Added narrowly favored, favored, and clearly favored labels to scored verdicts, share posters, and narrated finishes (thresholds 0.50, 1.20 and 2.40 of the final unrounded absolute advantage score; the ±0.5 outcome cutoff is unchanged) | Show how far the scored factors separate the animals while preserving the existing outcome cutoff and terrain gates |
| Oct 25, 2026 | Added tiger, polar bear, African bush elephant, orca, Komodo dragon; grizzly hampered in deep water | Grow to 12 animals; consistency for strong swimmers |
| Oct 23, 2026 | Source upgrade (6 masses to tier 1 or 2; lion bite corrected from an unsupported 5500 N); bite force compared only at the same bite point | Better provenance; avoid comparing different teeth. |
| Oct 22, 2026 | Environment levels (full, hampered, cannot) replace functions_in; environment handicap factor of 0.8 | A lion in shallow water can fight, but not at full strength; on/off gates couldn't express that |
| Oct 22, 2026 | UI shows forced_fight as "Arena" (default) and realistic as "In the wild"; even shown as "Too close to call" | Most users want the fight; "even" read as 50/50 |
| Oct 22, 2026 | Engine writes the verdict sentence; model writes action beats and a climax; failed narration still returns the verdict | Model-written verdicts caused most narration failures |
| Oct 21, 2026 | functions_in sources reviewed; zoo and aquarium pages are tier 3; unresolved lists stay null; functions_in excluded from narration | Replace TODO refs without redefining tiers |
| Oct 21, 2026 | Added no_engagement outcome (one or both animals back off); symmetric behavior check | "Even" was conflating no fight with equal ability; input order changed results |
| Oct 21, 2026 | Renamed evidence labels to higher-tier / lower-tier wording | Tiers describe source quality, not measurement method |
| Oct 21, 2026 | Renamed weapon factor to bite force comparison; require equal non-null tiers | It compares bites, not weapons vs. defenses |
| Oct 21, 2026 | Input validation before scoring; log differences instead of log ratios | Avoid NaN, Infinity, and accidental even results |
| Oct 21, 2026 | Swap-order tests | Catch any rule that depends on input order |
| Oct 20, 2026 | Dropped win percentages | Logistic output was not a validated probability |
| Oct 20, 2026 | Removed charge, grapple, ambush bonuses | Arbitrary values; charge double-counted size |
| Oct 20, 2026 | Encounter labels limited to hypothetical / ranges overlap / documented | Shared habitat type doesn't establish that a pairing happens |
| Oct 20, 2026 | Forced fight mode with environmental advantage; no endurance fallback | Satisfying absurd matchups without inventing a model |
| Oct 20, 2026 | Split water into shallow and deep; functions_in per animal | Survival and fighting ability differ by depth |
| Oct 20, 2026 | Source tiers per trait; bite force in newtons | Visible evidence quality; corrects psi mislabeling |
| Oct 20, 2026 | Profile field, default adult male | Strong sex differences; great white reversed |
