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

UI labels: "[Animal] favored", "Too close to call", "No fight: [Animal] backs off" / "No fight: both animals back off", "Indeterminate", "No contest". Evidence: "Mostly higher-tier sources", "Mixed sources", "Mostly lower-tier or unknown sources".
Even explanation: "Scored factors (body mass, comparable bite force, environment) don't separate these two." Result-card scope: "v1 scores body mass, environment, and, where comparable, bite force."
When a scored Environment factor is present, favored verdicts add "and the {Other} is hampered in {environment}" if the other animal is hampered, or "despite being hampered in {environment}" if the favored animal is hampered. These are descriptions of the existing factor, not changes to scoring.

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
| Spotted hyena | full | hampered | hampered |
| Pantanal jaguar | full | full | hampered |
| Gray wolf | full | hampered | hampered |
| American plains bison | full | hampered | hampered |

The five additions use unsourced temperament labels (tier null): Tiger, Orca,
and Komodo dragon aggressive; Polar bear and African bush elephant defensive.
These are model assumptions, not sourced behavior findings. Komodo mass and
snout-vent length come from a sex-unrecorded sample despite the app's adult-male
profile. Missing lengths and speeds stay null. Length definitions differ across
sources and do not enter scoring or cube-root mass scaling.

The four roster batch 1 rows (Dec 28, 2026) are owner decisions. Their
environment sources document habitat use only and are tier null, so these levels
are model assumptions: the jaguar's shallow-water `full` rests on Pantanal
aquatic habitat use (Eriksson et al. 2022), the wolf's `hampered` (not `cannot`)
water levels on coastal wolves crossing water between islands (Stronen et al.
2014), and the hyena and bison have no water-use source at all. None is `cannot`,
so none of these four introduces an environmental gate (temperament still gates realistic-mode engagement, below). The bison has no bite value (null, like
the other null-bite animals); its horns are not scored, so its score is mass and
environment only. The jaguar's mass is the Pantanal floodplain population (forest
jaguars are much lighter) and the hyena's is a pooled southern-Africa sample of
50 males, tier 3 because it is a pooled summary not traced to its primary papers
(East African males in the same account average 48.7 kg).

**Temperament changes realistic-mode outcomes.** In realistic mode (Step 2 below)
an animal whose temperament is `avoids` or whose fighting style is `bluff` is
reluctant and backs off unless the other animal is `aggressive`; that is the only
way temperament acts, and forced fights skip it. Today the Gorilla is the only
reluctant animal (engine.ts, the `reluctant` check). The batch 1 labels (hyena,
jaguar and wolf aggressive; bison defensive) therefore decide these pairings: the
Gorilla engages the spotted hyena, the Pantanal jaguar and the gray wolf in
realistic mode on land and in shallow water, and the Gorilla versus the American
plains bison is no_engagement (the Gorilla backs off) in realistic mode, in either
order. The labels are unsourced model assumptions (tier null), approved by the
owner on Dec 28, 2026; they are not findings about these species. Armor is stored
but not scored, and has no source entry.

Bull shark and giant otter were also proposed for batch 1 and stay out of the
roster for now. Bull shark: the specimen's sex is unverified, and it is one
specimen while the other animals use male masses, so whether it is representative
is open. Giant otter: the historical adult-male range of 26–32
kg is confirmed, so the open question is which value to use as the representative
mass (SOURCES.md, roster batch 1). The owner's bull shark terrain decision (land
cannot, shallow full, deep full) is recorded there for when they are added.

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

**Step 5: Evidence quality.** Tiers of every field consulted: environment level always; temperament and fighting_style when the behavior check ran; mass when factors ran; bite force when compared. Null counts as lower tier. Share of tier 1 or 2 at 2/3 or more: mostly_higher_tier. 1/3 or less: mostly_lower_tier_or_unknown. Otherwise mixed.

**Step 6: Encounter label.** Always hypothetical in v1.

## Tests

- 15 matchup expectations (see REPLIT_BUILD_LOG.md and engine.test.ts). These are requested design expectations, not verified scientific findings.
- Swap-order tests for all 15: scores and factor values reverse sign; the outcome stays the same.
- Validation tests for step 0.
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
| Dec 28, 2026 | Roster batch 1 (data only): added spotted hyena, Pantanal jaguar, gray wolf, American plains bison (16 animals); bison has a null bite; no engine, scoring, existing-animal, verdict or narration change. Bull shark and giant otter held for owner decisions (bull shark specimen sex and representativeness; a representative otter mass); temperament labels approved, and they decide realistic Gorilla pairings | Grow the roster; owner approved the terrain levels and temperament labels; two representativeness questions remain open |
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
