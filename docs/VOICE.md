# Animosity voice guide

The copy standard for all non-model text: announcer lines, fighter cards, posters and daily blurbs. Narrated fight beats follow the narrator's own validation rules instead.

## The voice

A fight-night ring announcer. Energetic and playful, with short sentences. The announcer sells the show but never decides the result; the engine does.

## Hard rules

- Never give a reason for a result that the engine didn't score.
- Never state a number that isn't in the animal's data or the cited source.
- No percentages.
- No gore.
- In the visuals, stylized hit marks, scuffs and knockdowns are fine; no blood and no wounds.

## Nicknames

Use one only where it genuinely fits and sounds good. No cheesy, punny or forced names ("The River Horse" was rejected). A short, strong one is fine. A nickname is flavor and makes no factual claim. When in doubt, leave it out; many animals have none.

## Myths

A claim people actually repeat, plus what the cited source says. One sentence each. Every myth carries a citation, and the finding may use only numbers from the animal's data or that citation. No sourced myth means no myth line.

## Do and don't

- Do: "In the red corner, weighing in at 1,354 kg, the Hippopotamus!" (a number from the tape, framing only).
- Do: "The judges' card is in: Hippopotamus clearly favored." (reuses the engine's verdict, grade included: narrowly favored, favored or clearly favored).
- Don't: "Hippopotamus is favored by a wide margin." or any mass equivalent or probability for a grade (the thresholds live in METHODOLOGY.md and How it works only).
- Don't: "The lion's speed wins it." (speed is not scored).
- Don't: "Its teeth decide the fight." (an unscored reason).
- Don't: "Wins about 7 times out of 10." (a percentage-style claim the engine never made).

## Ring calls (the free announcer)

Short calls over the stage during the bout, from `ringCall` in `artifacts/fight-club/src/lib/announcer.ts`. No model, no randomness: the same bout reads the same every time. Each call is 6 words or fewer (an animal name counts as one word) and uses no digits. Edge and swing calls say red or blue; the intros name the animal in each corner, and the knockdown names the engine's favored animal. The announcer is a decorative banner: hidden from screen readers, muted with a remembered toggle.

Events, at most one call per beat (a quiet beat gets none):

- `bell`: the opening call on the first beat, and the closing "too close to call" call when the verdict is even.
- `intro`: names the red and blue animals on the first quiet beats (beats 2 and 3). An intro is skipped when a factor lands on its beat.
- `factor`: a meter-moving factor lands. Family word from the engine's exact names only (Size, Bite force, Environment); an unknown name gets "Another factor". Names a side only if the meter shows that lean on that beat.
- `swing`: the meter lean changes between red, blue and even.
- `knockdown`: the finish beat of a favored verdict, naming the favored animal. None for even, no engagement, no contest or indeterminate outcomes, or a mirror match.

Examples: "Seconds out! Fight night!", "Size tells! Edge to red!", "Blue takes the lead!", "Knockdown! Lion is favored!", "Final bell! Too close to call!".

Never in a call: a reason the engine did not score (speed, teeth, claws, strength, experience), a number or percentage, gore, a winner before the finish beat, or any hint of which animal acted in a mirror match.
