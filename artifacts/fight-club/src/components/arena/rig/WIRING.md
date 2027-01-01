# Wiring the rigs into the live bout

Notes on replacing the old figures with the rigs. All the steps are done: step 2 (the live bout plays on the rigs, `BoutStage`), step 3
(the picker tiles, the corners, the VS screen, the daily card and the fighter cards draw rig stills, `StillFigure`) and step 4 (the share
posters draw the rigs, and `ArenaStage` and `AnimalFigure` are gone); what each decided and measured is marked below.

## Decided

- **Mirror matches stay neutral.** At wiring, make the turn indicator, the narration colour and the
  effects neutral too, so nothing appears to start from red only.
- **Resume keeps the remaining time.** That is what the new clock does.
- **Reduced motion shows discrete held poses**, one per phase, in place of today's stationary figures.
  `home.test.tsx:721–728` changes on purpose and is listed in the PR.

## To do at wiring

- ~~Restore the hold status ("The verdict is in") on the stage banner, which keeps naming the last action.~~ Done: the rig banner shows
  it during the hold (`holding` in `rig-stage.tsx`), and still names the last action.
- ~~Keep `onVerdict` with the live owner: latest callback, skip, manual verdict, replay cancellation and
  unmount cleanup.~~ Done in `bout-stage.tsx`; `bout-stage.live.test.tsx` covers each.
- Measure frame times on an Android phone. They have not been measured.
- The clock is already an elapsed-time `requestAnimationFrame` clock (`playhead.ts`). Keep its contract when the live owner
  takes over: the `Playhead` API (`read`, `subscribe`, `play`, `pause`, `seek`, `step`, `restart`, `setSpeed`), the pause remainder
  (a resumed bout keeps its remaining time), cancellation (a pause, seek, restart, replay or unmount cancels the pending
  frame, and a tick already queued is ignored; a speed change leaves it pending) and the single delivery of the verdict (`onDone`, once per bout, with `ms === total`).
  A command issued by a listener during a delivery that changes the run (a restart, a seek that moves, a play, a pause of a
  running bout) ends that delivery: later listeners never get an older snapshot after a newer one, and the old run's `onDone`
  is not called. A command that changes nothing a snapshot shows does not: `setSpeed` (speed is not in a snapshot; it never
  notifies, and the time so far counts at the old speed) and a seek of a stopped bout to the position it already holds.
  So a completion listener that seeks to the end still gets its verdict.
  Time in the foreground is counted in full (a slow frame advances the bout by as long as it took); time spent in a hidden tab is
  not counted, so the bout resumes where it left off. A seek or timestamp that is not a finite number is ignored.
- ~~Load the rigs a picker figure needs (`loadRigs([...])`) before rendering the `RigFigure`s of the picker.~~ Done: see "Stills" below.
- ~~Populate the rig registry before rendering a poster, and size it with `rigFigureExtent`.~~ Done: see "Posters and animals with no rig (step 4)".

## Left for the rollout (fifth review)

Known and deliberately not done in the prototype; none of them blocks a rig being authored.

- **Lion's hold on a swimmer** (`quad>swimmer`, and its `/larger` variant for a swimmer twice its height) is judged
  on the contact sheets (`holds-*`), not by a test beyond the face and grip limits.
- **Elephant's fast window** (`QUICK`) covers its body as well as its trunk, and it has to: the body really is fast
  there. Narrowed to the head, or to the neck (head, trunk, jaw and ears), the snap audit over the 23 pairs with an
  elephant (four sequences, sand, both sizes) found about 70 faults (69 to 71 depending on the narrowing), where it finds none now: the `back` anchor on
  bites and finishes (about 750 ms) and the `leg` anchor on charges and hits (about 518 ms) move past their limits.
  Leave it as it is.
- **Croc's near foreleg** was declared off the ground for longer than the roll needs. Done: the `rear` window in
  `rigs/crocodile.ts` closes at 1,420 ms (the foreleg is back on the floor at about 1,340; the weight ramps out over
  the last 90). `polish.test.tsx` keeps it from closing too late or too soon.
- **Strike and dodge cost.** Strikes and dodges are placed in closed form from `strikes.ts` (`BLOWS`: per ordered
  body-type pair and move, which anchor of the victim the blow lands on and who is painted in front); there is
  no search. At 4x CPU slowdown, every pairing, floor and size, the worst beat is 34 ms (a dodge, on the first
  call) and the worst whole six-beat bout 44 ms (mean 17 ms). A new body type needs a row and a column in `BLOWS`;
  a new rig with an existing body type needs nothing. If a blow looks wrong, change its cell, never one pair.
- **The elephant's trunk is hard to see** when it grapples the crocodile in the shallows (the water and the
  croc's body hide it). Done: in `heavy>long` the elephant holds its neck 12 degrees up and the croc keeps its head
  up, so the trunk takes the face from above; at least 80% of the trunk's tip is in view at 900, 1500 and 2100 ms
  (`polish.test.tsx`).
- **Komodo belly support.** Not needed in the end: the Komodo dragon is drawn on legs 36 art units long (hip to sole),
  its belly 24 above the sole line, so it clears the floor at `LEG_STRETCH` and nothing had to be declared. There is
  still no way to declare a belly that rests on the floor; a rig that is drawn lower than its legs reach has to add it
  (see "Feet" below).
- **A cell's `holder` stance keeps every foot planted unless it says `lifted`; a `held` stance may lift the front
  feet (`lifted: ["nf","ff"]`) and rear** (`rot`). `heavy>heavy` is plain: neither rears. `look.ts` refuses a hold
  that leaves the stage or goes under the caption, which is why some raised poses are relaxed (smaller `rot`/`neck`)
  from what looks best alone.
- **Weapon limbs and `REACH` (2.2).** The strike's reach and the zones where a striking limb may sit inside what
  it strikes come from each rig's `limb`, `onto`, `also` and `reach`; placement itself no longer depends on them,
  but the overlap audit and the 6 px landing check do. Run the whole `rig/` suite after changing any of them.

## Moved here from the fourth review: measure on the real page

None of these affects how a rig is authored, and each has to be measured in the real page, not the lab. The
50 ms task limit applies to them and is **not met today**.

- **Cold stage mount: 88.8 ms, with a 107 ms long task**, at 4× CPU slowdown. Mount the stage behind the VS
  screen, so the first paint of the arena is not the first paint of the stage.
  *Measured at wiring* (production build, real page, 390×844, 4× CPU, system Chrome, fight answered by a stub): the
  bell after a VS screen that preloaded drew the stage 215 ms after the click with long tasks of 169 and 53 ms; with
  the measuring done ahead during the VS screen it draws it at 59 ms with one long task of 52 ms (target 50). The bell rung
  the moment the VS screen is up, before anything has arrived, draws it about 210 ms after the click with one 52 to 54 ms task.
  A shared link straight to a bout has no VS screen to hide behind. Against main (old figures), five runs each, medians: first
  beat on screen 528 ms on main and 589 ms on the branch; the picture 511 ms on main and 882 ms on the branch; main's longest
  task 0 ms (one run 51 ms), the branch's 57 ms (53 to 64 ms; one task in each run, two in two runs). So the rigs cost a shared
  link about 370 ms before the picture and a task a few ms over the limit; the 150 ms task an earlier version of this note
  reported ("560+150", where 560 was the start time) is gone, because the stage now waits, behind the stand-in, for the measuring
  to be done in slices before it mounts.
- **Seek, step or restart into a beat that isn't solved yet** drains every earlier beat synchronously:
  85 to 362 ms. Keep it on the sliced path and paint the latest requested time when it is ready, rather than
  finishing the solving first. *Measured at wiring* (same setup): step to the end and back, then replay, 16 to 33 ms
  from click to the second frame; five steps the moment the clock runs, 22 to 33 ms; no long tasks.
- **Resize in the middle of a bout:** one 352 ms task. `onReady` now fires once for each bout, not again after a
  resize or a rotation (`announced` in `rig-stage.tsx`; `stage-loading.test.tsx`). *Measured at wiring*: resizing a
  running bout to 768×1024, 1280×800, 640×360, 360×640 and 390×844 leaves no long task.
- Frame times on an Android phone are still not measured.

## Judge by eye

Two rules were dropped from the tests for now. Look at the contact sheets (`holds-*`, `locks-*`) for them:

- **Grip depth.** How far a gripping paw or hand sinks into what it holds is not capped.
- **A vanishing limb.** A gripping limb may be fully hidden outside the settled hold (900 to 2100 ms); only that
  window must show at least 60% of it.

## How a neutral beat moves

Neither side may be favoured when neither wins the beat, whatever the pair.

- One shared progress curve, `together(wall) = 2u²-u³` with `u = wall / 750`, drives both sides to contact. Each
  side scales it by its own clip's advance at contact, so it joins the clip there exactly. Strikes use it too.
- **Approach room.** `open()` in `timeline.ts` reserves room before every neutral or both-approach beat, for every
  pair (`APPROACH_OPEN`, `BLOW_NEEDS`), so a blow that follows is seen to land. Nothing makes an animal smaller for it,
  except the older rule in `layoutScene` that draws two of a kind smaller where the stage is short of room
  (`MIRROR_CLOSE`); see the open question in the handoff report.
- **Back-off.** After a charge, bite or finish the striker eases back over `RECOIL_MS` (220 ms) by how far the struck
  reaches past its tip, plus `BACK_GAP` (2 px), holds it until the settle and is exactly 0 by the end of the beat. It
  keeps the struck's face clear of the striker.
- **Wall.** `fighterAt` keeps the ink inside the back wall (`behindWall`) and the front edge (`beyondFront`), again after
  `fitFrame`. In an attack or knockdown beat (`track.shaky`) it leaves room for the screen shake; otherwise 0.5 px.
- A heavy swimmer's paddle and scull are halved and a shark's approach tail is at 65% (`clips.ts`, `rigs/shark.ts`):
  the tail used to push the body through the wall clamp and break the shared curve.
- **Dodges.** The lunger's whole body, ink to ink (stroke included), must stay `OUTLINE` (4.5 px) clear of the dodger
  at the closest approach, read every millisecond near it (`stopShort` places it; `acceptance.ts` checks it).

## Loading

- Pages import `LazyRigStage`, `claimBout` and `loadBout` from `lazy-stage.tsx`, and nothing else from the animation:
  never `rig-stage.tsx` (a type-only import is fine).
- **`BoutStage` imports `createPlayhead` from `playhead.ts` directly, as a deliberate exception.** The clock is about
  0.6 kB gzip, and the bout must still reach its verdict when the stage chunk cannot be fetched; it cannot, if the clock
  is itself behind the same fetch. The build says `playhead.ts is dynamically imported by preload.ts but also
  statically imported by bout-stage.tsx` (`preload.ts` is where the clock chunk is asked for, as part of the shared load): that is this,
  and is accepted.
- `pages/home.tsx` imports `BoutStage` eagerly, so whatever `BoutStage` imports statically lands in the
  entry chunk: `bout.ts`, the clock, and the `actionLine` text. The stage, the solver, the clips and the animals stay lazy.
- **One shared load, held by claims (`preload.ts`, `work.ts`).** `claimBout([red, blue], terrain)` returns `{ ready, release }`.
  The VS screen (`home.tsx`), the arena (`BoutStage`, from mount, while the fight is still being scored) and the stage inside it
  (`LazyRigStage`) each hold a claim, for the bout's own floor, and all of them share one attempt: the stage, the solver, the
  clock chunk, the two animals, and the measuring a first layout asks for (`measurements(names, terrain)` in `scene.ts`: each
  animal's reach, and the float reach where it floats, which is every animal in the ocean and swimmers in the shallows). `ready` resolves
  when all of it is done, so a stage mounted on it samples nothing in its first layout, on direct entry too.
  - The measuring is a job for each thing measured, keyed by name, run a clip at a time in slices of at most 8 ms behind one
    timer, only while some claim holds it. When the last claim is released the timer is cleared and the job keeps its place; the
    next claim carries on from there. Finished jobs stay finished. `release` is safe to call twice.
  - A claim's release never takes work away from the others. Home releases when the selection changes or the VS screen is left;
    `BoutStage` holds its claim only while the fight is being scored (`!response && !error`): a response without a story, or a request that
    failed, never shows the stage, and a late load for it measures nothing. From the response with beats on, the stage holds its own; and
    `LazyRigStage` lets go of its claim on a change, an unmount, or when it gives up. A stage that gave up therefore holds nothing, and a
    load that comes in late finds nobody wanting it and measures nothing.
  - A rejected load rejects every claim that shared it, once (one internal `catch` per attempt). The attempt is then marked failed
    (its work is let go of) and forgotten, so the next claim made after it is a new attempt: the VS screen again, a new bout, a remount.
    Nothing retries by itself. The count of claims on an attempt is only ever brought down by their own releases, and never below 0.
  - `loadBout(names, terrain)` is one claim that lets go when it settles, for callers that only want to wait.
- **Required:** the live bout must not start the clock before `onReady`. It is called once, when the first
  frame is painted; until then the stage shows the two standing. Starting on mount would run the beat ahead
  of the picture. The lab does not wait, and is not the pattern to copy.
- **One way to the fallback.** A load that rejects, a load that never ends, a stage that mounts and never says it is ready, a
  stage that throws while it draws, and a failure while it solves in the background (`RigStage` throws it from render, so it is
  caught as the others are) all end the same way, once for each bout: `LazyRigStage` shows `still` in place of the stage (by default
  a line naming the two) and calls `onError`, and nothing the stage says after that is passed on (a late `onReady` is ignored).
  - The time allowed is `READY_TIMEOUT_MS`, 8 s, from the moment a bout is on show to `onReady`: fetching the stage, the solver
    and the two animals is about 35 kB gzip, a second or two on a poor connection with the first beat solved on top, so eight seconds
    is patience, and it is half of the 16.5 s a bout takes, so a visitor who is stuck still sees most of the captions and the
    verdict come on their own. It is cancelled on ready, on a replaced bout (the time starts again) and on unmount.
  - The stage sits inside a stage-local error boundary, so a render error never reaches the route's boundary and the page's own
    controls and verdict stay. The boundary is let go of for the next bout, so a bout after a crashed one gets a stage of its own.
  - **A frame that can't be drawn after the stage was ready** is the stage's failure, not the clock's. The stage's draw callback
    (`playhead.subscribe(draw)`) catches what it throws, records it once through the same `broken` path (thrown from render to the
    boundary, then the one way to the fallback), and never announces readiness for a first frame it could not draw. The playhead
    is robust in its own right: a listener that throws is reported (`onListenerError`) and the rest are still told, so a verdict on the
    last frame, and the pause inside Skip, happen however a listener fails. The report is once for each listener, not once for each
    frame (a listener that keeps throwing once logged 1,033 errors in one bout); by default it goes to the console in development
    only (`import.meta.env.DEV`) and nowhere in production; and a reporter that itself throws is swallowed, so it can never interrupt
    the notification or `onDone`.
  - **What belongs to which bout.** Each bout shown has its own `onReady`, its own time and its own claim (`Show` in `lazy-stage.tsx`);
    once it is replaced its callbacks say nothing, whoever kept hold of them. Which show is live is settled in the layout phase: the
    replaced show is retired in the replacing commit's layout cleanup, before the stage of that commit (or the old one) can speak, so
    a word from the old stage in that commit is not taken for the new show's. A show that failed before its passive effect ran (a kept
    stage that cannot draw a replacement's first render) is not claimed for or timed. The stage that was fetched is kept for the pair and the
    floor together: a change of floor shows the stand-in until that floor's load is there, and a load that arrives for a floor that was
    left is ignored.
  - `BoutStage` carries the bout on without it: its `still` is `StageStill` (the two names and the banner, including "The verdict is
    in"), and `onError` starts the clock the same way `onReady` does, unless the visitor has paused or already skipped.
- **The verdict is given once for each clock** (`bout-stage.tsx`). Each clock has one owner that gives the verdict (the hold ending,
  Skip, See the verdict) once, ignores readiness from a clock that was replaced or has already given it, and is opened again only by a real
  Replay. A new bout has a new clock. A superseded clock's `onDone` calls nothing.
- **Accessibility.** The fallback's `role="img"` holds only the two names; its banner is outside it. One status region
  (`stage-status`) is always in the page and its text changes to "The verdict is in" during the hold; the banners' own words are
  `aria-hidden`. The picture is labelled "Lion and Grizzly bear on the Open Savannah floor", the floor included.
- **A strike from neither corner is neutral.** In a mirror match the impact accent is upright and the shake only goes up and down
  (`dir` 0 in `timeline.ts` and `shakeAt`).
- `RigFigure` needs `loadRigs([...])` to have finished for its animal.

## Stills (step 3)

Pages draw an animal's picture with `StillFigure` (`arena/still-figure.tsx`), never `RigFigure` directly. It draws the rig standing neutral
(`neutralPose`, the pose the rig is authored in: every body type stands, the swimmers rest on their lowest fin) on a 240 x 140 frame.

- **Load before render, lazily.** The page's chunk holds only `still-figure.tsx`, `still-load.ts`, `still-fit.ts` and the registry (the bout's
  preload already carries it). The drawing (`RigFigure`, the posing and the art) is one lazy import, `rig/still-kit.ts`; each animal is fetched
  through `loadRigs([name])` the first time a figure of it mounts, together with the kit and not after it. Figures of the same animal share
  one load. `still-figure.test.tsx` follows the imports and fails if anything under `rig/` but the registry lands in the page's chunk.
- **One state at a time, always the same box.** `data-still` on the figure's wrapper is `loading` (a named placeholder, a faint ground shadow),
  `rig`, or `fallback` (the same named placeholder, kept). All three lay out as 240 x 140, as wide as their parent, so nothing moves when a rig
  arrives or can't. The accessible name (`role="img"`, `aria-label` the animal's name) is the same in all three.
- **Failure, stalls and unknown animals.** A load that fails shows the placeholder for as long as that figure is mounted; the failed attempt is
  forgotten, so the next figure to mount tries again (nothing retries by itself). A load that *stalls* never fails, so each figure waits
  `STILL_PATIENCE_MS` (7 s. Measured on a cold Chrome at 390 x 844, 4x CPU, 50 kB/s over HTTP/1.1 with 2 s of latency, the last of the twelve
  rigs arrives at about 6.4 s, so 5 s gave up on four tiles that were on their way; over HTTP/2 everything is there in about 3 s. 7 s is still
  under the live stage's 8 s, which waits for far more) and then shows the placeholder, ignoring whatever lands later (the load is
  kept for the next figure to mount); the timer goes when the figure does or is given another animal. Whatever throws while a rig is
  measured or drawn is caught by a guard around that one figure (`DrawingGuard`), which shows the placeholder; the page and its buttons
  carry on. An animal with no rig yet (a roster batch before its rigs are authored) shows the placeholder at once and loads nothing: see
  "Posters and animals with no rig (step 4)".
- **Mass fitting.** `still-fit.ts` carries each rig's painted size (`STILL_EXTENT`, what `rigFigureExtent` measures) so the VS screen can size
  its figures before the rigs have arrived; `figure-fit.test.tsx` checks every row against the rig itself, so a redrawn rig fails there until
  its new numbers are copied in. The fit is the one it always was (the geometric mean of width and height, divided into the cube-root mass
  scale), on the new extents: the larger of the two fills the surface's width cap and the visible ratio is the cube root of the mass ratio.
  The other surfaces (tiles, corners, daily card, fighter cards) have one size each, as before. An animal with no rig is laid out as
  `PLACEHOLDER_EXTENT` (220 x 110, a typical rig's size), so its placeholder is neither lost beside the other fighter nor outgrows it and the
  cube-root mass ratio still holds.
- **Feet on the edge of the box.** A rig's frame keeps room under the feet for its outline, and the outline is 2.25 px wide at any size, so
  with the frame as it is the bigger of two figures stands higher above the same plank. A still shifts its view down by the rig's own bottom
  (`rigFigureBottom`: today 136 for all twelve), which puts the feet on the bottom edge of the box at every size.
- **Drawn four to a frame.** The twelve rigs of the picker arrive together and drew as one task of about 45 ms of script and 15 ms of layout at
  4x CPU. A figure that was loaded after it mounted now waits for its turn (`reserveDraw`, `DRAWS_PER_FRAME` = 4). Places are taken when a
  figure mounts, so the queue is in page order whichever download finishes first; the figures that are ready go first, and none waits for one
  that is still downloading. A figure that goes gives its place, and the frame it asked for, back, so nothing is drawn after leaving a page:
  about 19 ms of script in each frame. A figure that was already loaded when it mounts draws with
  the page. `StillFigure` is memoized and `rig-figure.tsx` measures each rig once, so picking a tile doesn't redraw or re-measure the grid.
- **Daily card.** The duel is a two-row grid (figures in the first row, names in the second): a name that wraps to two lines no longer lifts its
  own figure a line above the other's feet. The card is spoiler-free by construction: `StillFigure` has no pose prop, so both stand, eyes open.
- **The picker loads all twelve at once.** The grid shows every animal within two screens on a phone, a tile without its picture is hard to
  choose from, and the whole set is 28 kB gzip, fetched in parallel; fetching by visibility would save the below-the-fold tiles and add
  scroll-time pop-in and an observer. What costs the main thread is drawing, which is sliced as above.
- **Checked on the real page** (production build served from `/tmp`, system Chrome, nothing sent anywhere: `/api/animals` answered from
  `traits.json`, every other `/api` request aborted): every animal as a tile, in each corner, as a fighter card, as each side of the daily bout
  (walking the calendar until all 24 sides had come up) and in all 144 ordered pairs on the VS screen, at 360, 390, 768 and 1280 wide. For each
  figure the ink's real extent (the polygons plus the 2.25 px of outline) stayed inside its box, its column and the screen; no page scrolled
  sideways; tiles and cards of a row, the two daily figures and the two VS figures stood on one baseline (the VS feet within 1 px of each
  other); and the painted VS sizes (outline taken off) followed the cube root of the mass ratio within 8%. The script is not kept in the repo.

## Posters and animals with no rig (step 4)

- **Posters draw the rigs.** They are made at build time by the `sharePages` Vite plugin (`share-pages.ts` -> `poster.ts`: satori lays the
  tree out, resvg-wasm paints it), not by a server, so no response header, CSP or cache rule is involved: the PNGs are static assets under
  `share/`, served as before. `createPosterRenderer().png()` loads the two animals' rigs (`loadRigs`) before it draws; `figureDataUri` draws
  the rig through `RigFigure` standing neutral, the view shifted so the feet stand on one line (136 of 140, the outline inside the image),
  mirrored for the blue corner. Whether an animal gets a rig or the placeholder is decided by `hasRig` alone; it throws if a registered animal has no `STILL_EXTENT` row or its rig is not loaded: a build must fail, not ship a poster without its picture (`poster.mismatch.test.tsx`).
  Figures are sized as the VS screen sizes them (`stillSize`, `STILL_REFERENCE`: the same numbers `rigFigureExtent` measures, which
  `figure-fit.test.tsx` holds to the rigs themselves), so `poster-tree.ts` stays plain data that needs no registry.
- **The poster URL is `?v=3`.** `POSTER_REVISION` in `share-pages.ts` is the verdict wording revision plus `POSTER_ART_REVISION` (1: the rigs),
  so a new wording or new art each moves it. The wording revision itself, which also keys the narration cache, is untouched.
- **An animal with no rig is a case, not an error.** `hasRig(name)` (registry) says whether there is one, and `loadRigs` passes over a name
  that has none instead of throwing. Then: `StillFigure` shows the named placeholder at once and loads nothing; `claimBout` with such an
  animal rejects its `ready` at once, with nothing fetched, held or remembered; `LazyRigStage` shows its `still` from the first render and
  calls `onError` once for the bout from a microtask that its effect's cleanup cancels (so StrictMode's mount, cleanup, mount still gives exactly one `onError` and one verdict; no claim, no 8 s wait), so `BoutStage` shows its names-and-banner still and starts the clock the way a
  failed load does; posters draw the placeholder, in the poster's own ink. The page's own text names the animal wherever it is shown.
- **The placeholder** (`placeholder-figure.tsx`) is the loading placeholder kept: the same 240 x 140 box with the animal's name as its
  accessible name and a faint ground shadow, nothing that could be mistaken for the animal. It stands in for a load that failed, a stall past
  `STILL_PATIENCE_MS`, a throw caught by `DrawingGuard`, an animal with no rig yet, and a poster. The stage's own fallback was already
  the names and the banner (`StageStill`); it was never the old drawing.
- **What went.** `ArenaStage` and `AnimalFigure` (and the CSS only they used: the old floors, `.fighter*`, the `fx-*` effects, the hit marks),
  `FIGURE_SPAN`, `fallbackScale`, `standInReach`, `columnReduction`, the stand-in scaling in `StillFigure` (`matchRig`, `onStandIn`), the
  `.vs-figbox` clip, padding and negative margins (the box keeps its height, its bottom-aligned figure and `width: 100%`: without the width each
  box shrinks to its figure inside the centring flex parent and the two `stillSize` percentages resolve against different bases, which loses
  the mass ratio; `vs-stage.test.tsx` holds the rule), `scripts/measure-figures.mjs`, and the lab's "current vs new" view.
  `Phase` moved to `clock.ts`, which is where the clock's phases are defined.
- **Adding an animal takes five things:** a `rigs/` file; the registry (`LOADERS` in `rigs/registry.ts`, and `rigs/index.ts`); the `Species`
  union in `rig/types.ts`; and a row in the extent table (`STILL_EXTENT` in `still-fit.ts`, which is not the registry: it sizes the stills and
  posters). Until the rig is registered every still, the live stage and the poster show the placeholder. A registered animal with no extent row
  (or a poster whose rig did not load) is a bug, not a placeholder: `poster.ts` throws, so the build fails. `roster-has-rigs.test.tsx` is the
  roster gate: it fails, naming the animals, while any animal in `traits.json` lacks a rig or an extent row, so a roster batch can't ship
  before its rigs; a permanent test for the rig-less case uses a fictional animal, never a roster name.

## Preparation

- A timeline solves a beat only when it is first needed. The stage solves the first one and then the rest in
  slices of about 8 ms, so later beats are ready before they play.
- The solved tracks are kept for as long as the bout and the stage size are the same, so a replay solves
  nothing again. A resize or rotation solves again.
- Measured in desktop Chrome at 4× CPU slowdown, on the dev server: no task over 50 ms after picking a new
  bout in the lab. Over every pairing, floor and stage size, the longest work before the first slice was
  23 ms and the longest single step 41 ms (the first one of a page, still cold). Cold mount of the lab bout has
  two long tasks (132 ms of page boot, 150 ms of mounting the stage); resize and rotation have none. Not
  measured on a phone.

## Sizes

Production build (Vite 8), gzip JS (`gzip -c`, kB = 1000 bytes), with a temporary page importing `LazyRigStage`, `loadBout` and
`buildBout`; the live app imports none of them yet and `/lab` is dev-only. Measured on the commit that replaced Motion, against the
commit before it:

- The entry chunk is 153.5 kB either way. The clock is behind the async boundary.
- The clock chunk (`playhead`) went from 16.1 kB, of which Motion's `animateValue` was almost all, to 0.6 kB.
- Lion against elephant then fetches 35.7 kB instead of 51.2: stage 29.0, clock 0.6 (was 16.1), the two animals 5.2, shared pieces 0.8.
  The stage is larger than the 26.2 kB of an earlier measure because the rig has grown since, not because of the clock.
- Motion 15 had doubled what `animateValue` costs (7.8 kB under 12, 16.4 kB under 15, same bundler); that is gone, and
  `framer-motion` is no longer a dependency of the app (the mockup sandbox still has it).
- It is still worth claiming the bout as early as the VS screen, for the stage, the animals and the measuring.
- At wiring (step 2), against the commit it was branched from (e45be3a): entry chunk 154,191 B → 156,536 B gzip (+2.3 kB: `BoutStage`,
  `bout.ts`, the clock, the loading shells, the claims in `preload.ts`, `work.ts`, the boundary and the fallback). Main has since
  merged dependency updates, so its own entry chunk (151,286 B) is not comparable with this branch's until it is rebased. The lazy stage is two chunks,
  `rig-stage` 14.3 kB and `scene` 16.5 kB (30.8 kB between them, from 29.0 kB; `scene` is imported on its own to measure it),
  and the animals are 2.2 to 2.8 kB each. Nothing from `rig/` except the clock and the small `work`/`preload` modules is in the entry
  chunk, and the dev fixture (`lib/dev-fixture.ts`, which imports the engine and `traits.json`) is not in the production bundle.
- At wiring (step 3), against main (`aacbc5f`, before the stills): entry chunk 156,740 B → 158,176 B gzip (+1.4 kB: `StillFigure` and its guard,
  the loader and its queue, the extents and spans). What the picker downloads on first view (JS and CSS, gzip, as the server compresses it) went
  from 174.7 kB to 209.4 kB (+34.7 kB, +20%): the twelve animals 28.0 kB, the shared drawing code (`rig-art`: the posing and the art) 4.1 kB, the
  kit 0.6 kB, two shared helpers 0.5 kB, the entry 1.4 kB. `scene` shrank by the 4.1 kB that is now the shared chunk, so fetching the stage costs
  0.2 kB more. At 4x CPU on a 390 x 844 phone (medians, two alternations, on a busy laptop): first paint unchanged (280 ms before, about 290
  after); every tile and the daily figures drawn: 380 ms before (the old art came with the page), 550 to 580 ms after (+170 to 200 ms: the
  fetch of 14 small chunks and four figures to a frame); no long task over 50 ms in either (the only ones are the page's own boot, 50 to 55 ms
  in both).
- At wiring (step 4), against main (`4912264`, before the posters): entry chunk 158,967 B -> 155,494 B gzip (-3.5 kB: `AnimalFigure`, `ArenaStage`, the
  span and stand-in tables and the stand-in scaling are gone; the placeholder is a few hundred bytes), CSS 17,969 B -> 16,948 B (-1.0 kB: the old stage's
  floors, fighters, effects and hit marks). The lazy stage is unchanged to within 3 bytes (`rig-stage` 14,285 B, `scene` 12,590 -> 12,587 B,
  `rig-art` 4,169 -> 4,167 B). The posters are build output, not part of the app's download.
- The screenshots reach the live bout and the verdict through `/?fixture=bout` (development only; it scores the pair with the real
  engine and the real traits, as the lab does, and tells a canned story; it never posts). `pnpm screenshots` fails if the fixture answers
  and the bout, the clock or the verdict can't be reached, and also shoots an ocean bout.

## Contact rules a new rig has to meet

- A new animal is one file in `rigs/`, a loader line in `rigs/registry.ts`, a line in `rigs/index.ts`, the name in the `Species` union in
  `rig/types.ts`, and a `STILL_EXTENT` row (the extent table, not the registry) in `still-fit.ts`.
  Its own moves go in its `signature`.
- Every grapple `strike` anchor is required and needs a limb in `chains`. A two-handed clinch lists two.
- Every other attack lists exactly one `strike` anchor.
- `limp` parts either bend (`bend`) or, if they swing under the floor from both sides like a trunk,
  foreshorten (`squash`).
- `body` names the rig's body type (`long`, `quad`, `heavy`, `swimmer`, `upright`, `bear`, `lowhead`: seven; the twelve animals use
  them: the rhinoceros and the hippopotamus are `lowhead` (family `heavy`: they keep the heavy clips), the Komodo dragon is `long`).
  Holds are authored once for each ordered pair of body types in `holds.ts` (`CELLS`): both stances, which anchor of the held
  each gripping limb takes, and who is painted in front. A size variant (`holder>held/smaller`, `/larger`) is added only where
  one pose can't serve both sizes: it takes over when the held's painted height over the holder's is at most `1 / SIZE_SPLIT`
  or at least `SIZE_SPLIT` (2), or at the variant's own `within` where it names one. If a hold looks wrong, change its cell, never a
  single pair of animals. A new rig with an existing body type needs no new hold; a new body type needs a row and a column of cells.
  `lowhead` was seeded from `heavy` (cells, `LOCKS`, `BLOWS`) and then tuned against its own faults; there is no hidden fallback.
- A cell may only name anchors that **every rig of the held's body type has** (`holds.test.tsx` checks every cell and every
  size variant). `quad>heavy/larger` names `trunk` and `leg`: a lion grappling an elephant is the one it was authored for, and the
  elephant's variant is the original again, since a rhinoceros and a hippopotamus are no longer `heavy`.
- `hold-look.test.tsx` reads a hold as painted, for every ordered pair, floor and size, at three moments (900,
  1500 and 2100 ms): each eye fully visible and at least 80% of each face uncovered, each gripping limb at least 60%
  visible and within 6 px of what it holds, both animals inside the stage and clear of the caption.

## Tests, and how fast they run

- **`pnpm test`** (the frontend part is the `app`, `rig-dom`, `rig` and `bouts` projects of `vitest.config.ts`, defined in
  `src/test/projects.ts`): the exact regressions, one per fault found in review: `faults.test.tsx` (named pair, floor,
  size and bout; reads every 11 ms), `neutral.test.tsx` (shared curve, approach room), `release.test.tsx`,
  `lockup.test.tsx`, `hold-look.test.tsx`, `bear-look.test.tsx`, `prepare.test.tsx`, `stage-loading.test.tsx`,
  `regressions.test.tsx`, and `bout.test.tsx` and `timeline.test.tsx`, which solve hundreds of beats and run on their own
  after the rest. It does not run the sweeps below. The rig's tests run in node; only the ones that render (`rig-dom`) run in
  jsdom, and a new one that needs a DOM has to be listed in `RIG_NEEDS_DOM` in `projects.ts`. `neutral`, `release` and `lockup` read
  the same frame more than once and go through `frameOnce` (`frame-once.ts`), so that each is solved once.
- **`pnpm test:rig-sweep`** (`RIG_SWEEP=1`): `acceptance-*.test.tsx` audits every pair, floor and size through complete
  beats, a look every 33 ms and one 60 fps snap start, on the four hand-written sequences and on every bout the lab's
  adapter narrates (mirrors included; the count is pinned in `regressions.test.tsx`). It checks footing, ink overlap,
  faces, landing, dodge clearance, grips, ink in the stage, snapping and attack travel.
- **`pnpm test:rig-dense`** (`RIG_DENSE=1`): the same acceptance files read every 11 ms from two snap starts (1.7 and
  9.4 ms), plus `contact`, `contact-dense-*` (holds, dodge clearance, anchor movement), `framing-*` and `footing`.
  It is not a superset of the sweep: the dodge check reads every millisecond within one look step of a close look, which
  is 33 ms in the sweep and 11 ms here. So both run.
- **Where they run.** The sweep and the dense tier are heavy: on GitHub, in full, for every pull request and every push to its branch (jobs `rig-sweep` and
  `rig-dense` in `.github/workflows/test.yml`, each split over a matrix of shards with `RIG_SHARD=k/n`, which gives each
  job a share of the pairs; open a draft pull request for work in progress). Don't run them in full on the laptop. After changing a rig, a clip, a cell, the timeline or the
  audit, check the affected pairs with a narrowed run, and wait for the two jobs to be green for the commit:
  `RIG_PAIRS="Grizzly bear|Polar bear;Lion" pnpm --filter @workspace/fight-club test:rig-sweep` (add
  `src/components/arena/rig/acceptance-phone-sand.test.tsx` for one floor and size; `test:rig-dense` takes the same).
  `RIG_PAIRS` entries are `A|B`, `A|*`, `*|A` or `A` (either side); it is refused on CI, and fails if an entry matches no
  pair. `pair-select.ts` is the one place that decides which pairs a heavy test reads.
- **Growing the roster.** `src/test/test-tiers.test.tsx` checks that every test file is in exactly one project, that the
  workflow's matrix is 1 to n for the shard count in `projects.ts`, and that the largest shard, as the selector really
  deals the pairs (for the roster and for twelve animals), is no bigger than that file budgets, so a new animal fails it
  until the shards (and the workflow matrix) are raised together. The sweeps are sized for twelve animals: 6 shards of 24
  pairs, and 12 shards of 12 pairs for the dense tier. A heavy file must take its share of the pairs (`selectPairs`, or
  `selectMirrors` for the mirror matches), or it would run in full on every shard; fixed checks go in the default tier
  (`rig-contracts.test.tsx`, `dodge-instant.test.tsx`). The check named `test` is the last job of the workflow and fails
  unless `unit`, `rig-sweep` and `rig-dense` all succeeded: it is the one check the ruleset for main requires.
- The limits the audit holds to: a face covered for up to 250 ms in a row while a grapple starts or ends, in a roll
  or fall (either animal), or around a blow's contact (650 to 1000 ms), and not otherwise; the gripping limb at
  least 60% visible in the settled hold only (900 to 2100 ms); no anchor faster than 1% of the stage width per 5 ms,
  except 2 px over in a single frame, and except in a declared window; a mirror charge 20 px and an approach 9 px on
  the phone.
- Time and cost grow with the number of ordered pairs, so with the square of the number of rigs. Measured at 9
  rigs (an M3 laptop, two workers): the six sweeps took about 250 s of a 311 s `pnpm test`, 80% of it, which is why they
  now run on GitHub.

## Authoring a rig: what each new animal must declare

The acceptance tests read this data. Nothing is inferred from a pose, so a rig that leaves it out fails
loudly, and a rig that declares too much hides a fault. Declare the least that is true.

**Feet**

- Name each leg's joints `<foot>1..3` with `foot` one of `nf`, `nh`, `ff`, `fh` (near/far, front/hind). The
  hip is `<foot>1`; the sole is the lowest of the leg's shapes. A leg with two joints (the elephant's) is
  fine. Far legs are drawn a little higher, as the others are.
- Every foot is planted unless declared off the ground. A planted foot is held to its own sole, stroke
  included, within 2 px of the floor: not just the lowest foot of the animal. The 4.5 px outline reaches 2.25 px
  past the polygon, so a figure stands `SOLE_INK` above the floor line and the *ink* rests on it (0.00 px, not
  2.25); anything that stands a figure on the floor must use `SOLE_INK` too.
- Declare each lift per foot and per window, in clip time, on the clip (`Clip.lifts`: `feet`, `from`, `to`,
  `why` of `stride`, `leap`, `rear`, `recoil`, `fall` or `roll`). With no `to` the feet stay up. The weight
  ramps in over 90 ms, so open a window about that long before the foot actually leaves. Do not infer a lift
  from the pose's own `lift`, and do not declare one only to pass: the elephant's front feet in a grapple are
  planted.
- A stance that takes feet off the ground (`Lean.lifted` in a cell of `holds.ts`) says which. An upright animal (a grizzly
  rearing, a gorilla) lists its front feet there and in a `rear` lift on the clips that raise it.
- A leg may stretch to reach the floor, but only to `LEG_STRETCH` (1.4) times its drawn length. A low-bellied
  animal (the Komodo dragon) must be drawn with legs long enough for its belly to clear the floor at that limit
  (its legs are 36 units, its belly 24 above the sole line); there is no way yet to declare a belly that rests on
  the ground, and a rig that needs one has to add it.

**Limbs and regions (who may touch whom)**

- Label the polygons that act as a weapon with `limb` (a shape's own name; by default its joint's). A rhino's
  horn is `limb: "horn"`, not part of `head`, so that excusing the horn cannot excuse the head; the elephant's
  tusk is its own limb for the same reason.
- Each of `charge`, `bite`, `grapple` and `finish` lists `strike` (the anchors that do it), `limb` (the limbs
  that carry them) and `onto` (the regions it may meet). Ink may meet only between one of the striking limbs
  and a part of a named region, and only while the strike is in contact. Nothing else is excused, wherever it
  is.
- `regions` maps every region name another animal's `onto` can use to the limbs that make it up. A gorilla
  grips with its hands and knuckles: list its forearm, hand and knuckle limbs in `grapple.limb`, and both
  hands in `strike` (two-handed), each with a `chains` entry. An upright grizzly's `grapple` and `finish`
  list the forelimbs as the limbs, with the front feet lifted as above.
- `clash` lists the limbs that only take part when both animals fight the same way and neither is shown
  winning (the elephants' tusks in a mirror match). They may meet the other's `limb` and `clash`, and nothing
  else.
- List in `limb` only what grips or strikes, never a whole forelimb, head or neck "to be safe": each limb is
  excused within a disc of `contactRadius * REACH` (up to 88 px) around its anchor, so a broad list excuses
  whatever lies there. The lion's grapple once listed both forelimbs, head, jaw and neck, and an orca's snout
  could lie 15 px inside its mane for the whole hold. Now only the forearms and paws grip.
- A part that takes part in a hold in its own way (the lion's head and mane against a body) is a separate
  contact: `also: [{ at, limb, onto, reach }]`, with its own anchor, receiving regions and `reach` in art units
  (scaled by the animal), and none of the regions of a face or head it must not cover. `spare` lists regions
  the primary strike may not grip even where `onto` includes them (the lion's paws and a trunk).
- Every name in `onto` is also an anchor name on every rig (the grips look it up), so a new region name needs an
  anchor on every rig, or has to be a name that already is one.

**Reaching a low target (what the rhinoceros, the hippopotamus and the Komodo dragon taught)**

- A limp head, jaw or neck never hangs below the lowest foot: it bends back until it lies along the floor, and what it
  cannot bend back **hoists the whole body** off the sand, so every foot shows as floating (`ground` faults of 8 to
  15 px). The striking anchor must therefore be the lowest point of the head and jaw, or the blow falls short of
  anything near the floor. The rhinoceros' horn tip is lower than its chin (the chin is shortened, the horn points
  forward, not up); the hippopotamus' `jaw` anchor sits on the head at the chin's level, not on the lip or the jaw joint.
- A jaw opened wide at the contact does the same: the lower jaw swings under the anchor. Open wide on the wind-up and
  about 20 degrees at the contact (`signature` `jaw` tracks, one value per key of the family clip: heavy charge 7 keys,
  bite 5, grapple 6, grappled 6, finish 7). The mouth interior is a polygon bound half to the head and half to the jaw
  (`bind`), so it fills the gap at any angle.
- Put the strike anchor on the joint that does not move with the gape (the head, not the jaw): an anchor on a jaw that
  swings back as it opens shortens the reach by the opening, 16 px or more.
- A big animal cannot reach a small one's head if it is drawn at the floor: the Komodo dragon carries its head raised
  on a rising neck, which is also how the animal stands, so the gorilla, the lion and the tiger grip it where they
  can see it. A crocodile's finish and a polar bear's charge on it now touch within 6 px, on both sizes (the blows by size in
  `strikes.ts`, below; `contact.test.tsx`).
- The hippopotamus' upper jaw is its own joint (`upper`), so the gape lifts the upper jaw as well as dropping the lower one; its `jaw`
  and `face` anchors sit on `upper`. In the grapple the lift is halved (`[0,-6,-12,-13,-10,0]`): at the full lift a lock-up grip on a
  low partner was 13 px off. The rhinoceros and the hippopotamus draw the far legs as two separate legs to the floor, as the elephant
  does (`FAR_FORE`, `FAR_HIND`); the rhinoceros' second, smaller horn is a limb of its own behind the first (`horn`).
- A tongue or any other `detail` shape that sticks out past the outline is painted but not counted in the figure's
  bounds (`rig-figure.test.tsx` then fails the frame): keep it within 2 px of the head's tip.
- A small animal against a big one cannot reach the middle of the two strike anchors in height (the Komodo's jaw is 147
  units below the elephant's trunk tip, and its neck reaches 104): the lock-up then meets at the height it can reach,
  and the half-difference that evens the two travels is out by the change in height. `lockUp` (timeline.ts) corrects
  once more by what is left when that is more than a pixel; a pair that was even is not moved.
- A long neck is a long lever: the lock-up stance (`LOCKS.long`) lifts the head by the neck's angle times its length, so a
  long-necked rig has its head higher among the other animal's arms than a short-necked one; draw the neck rising.
- The `face` anchor is where a smaller holder grips, and a grip is judged within 6 px of the held's polygons: keep it
  inside the head's polygon, and a few units off the lowest edge. The whole of `head` and `jaw` is the face region, so a
  huge head is easy to cover and a small, long one is not (a face may be 20% covered at most).
- A rig that must keep its forelegs out from under its head (so that what grips a leg is not under its muzzle) draws
  them shifted back along the body; the rhinoceros' and the hippopotamus' forelegs stand 24 units behind where the
  art would put them.

- **Blows by size** (`strikes.ts`). A row of `BLOWS` may carry `vs` keys `victim`, `victim/smaller`, `victim/larger`: the second and third
  take over when the victim's painted height over the attacker's is at most `1 / BLOW_SPLIT` or at least `BLOW_SPLIT` (1.5), where a
  striker can't reach the point the body type asks for, or must stoop to. `down` lets one blow pitch past the usual 90 degrees
  (a bear stooping to a Komodo dragon at its feet: `down: 120`), `front` says who is painted in front. Never a key for one pair of animals.
  A bear's bite and finish on a much smaller long animal paint the small one in front of its paw; a gorilla's charge and finish on a
  rhinoceros or a hippopotamus land on the head, and theirs on an elephant or a gorilla are painted in front of the lowhead one.
  Bites and finishes on a `lowhead` body (an orca's, an elephant's, a rhinoceros') take the face: a long, low head leaves the neck
  and the head 17 to 21 px from where the strike lands (`contact.test.tsx`, which only the dense tier runs).
  A crocodile on a Komodo dragon is at a painted-height ratio of 0.655, close to the 0.667 (`1 / BLOW_SPLIT`) where the "smaller" rows
  take over: it is on the smaller side today, and a small change to either body's painted height could move it across. Not retuned.
- A `long` rig with the head raised and a snout longer than its jaw anchor: the anchor is the point that touches, so it has to be
  the tip (`snout`, at the end of the mouth). The Komodo dragon's bite once struck with `jaw`, 9 units inside the tip, and two dragons
  biting went that far through each other's faces.
- **Lock-ups by size.** `LOCKS.<body>` takes the same `/smaller` and `/larger` keys on the partner (`LOCK_SPLIT` 0.6, `LOCK_LARGE`
  1.5): a lock-up against a partner a fifth or a third of its height is not the one against an equal.
- **The second `lockUp` correction** (timeline.ts: `if (Math.abs(left) > 1)`, from commit 4f36238, before this work) moves the lock-ups of seven
  pairs of the nine animals by up to 5.5 px against `5634386`: Elephant with Grizzly, Lion and Polar bear, Gorilla with Polar bear, Grizzly and Polar
  bear with Lion, Polar bear with Tiger (`grapple-none` and the `c` sequence; 96 of 15552 compared frames). Nothing else of the nine moved.
  With the pass off the digest is identical; it could not be limited by a threshold, because the Komodo dragon's pairs need passes of the same size.
- **Test tooling lesson.** The static hold tests (`hold-look`, `lockup`, `bear-look`) don't see a hind foot sunk below the floor: only the
  acceptance audit does. Tune a cell against both. And one candidate per fresh process: a grid of candidates in one vitest process leaks state.

**Fast moments**

- A clip may move faster than 1% of the stage per 5 ms only in a declared window, for declared joints. Add them
  to `QUICK` in `clips.ts` by family and action, in clip time, from a measurement of the bouts, with about
  50 ms either side. `joints` are the joints that move and what hangs off them (`"body"` is all of them). A
  jaw snapping is `["head"]`, not the body. A reaction clip waits at time 0 until the blow lands: start its
  window at 1, so the wait is not excused.
- An action the animal never does fast gets no window.

**Before wiring a new animal**

- Register it (`rigs/registry.ts`, `rigs/index.ts`, the `Species` union in `rig/types.ts`, and the `STILL_EXTENT` row in `still-fit.ts`); the pairing tests then run it against every animal on
  every floor, at both sizes. Give it a `body` type; `hold-look.test.tsx` then judges its hold against every other rig.
  Run `pnpm test` and, narrowed to the new animal (`RIG_PAIRS="New animal"`), `pnpm test:rig-sweep` and `pnpm test:rig-dense`; the
  jobs on GitHub run all of it. Then look at `holds-*`, `locks-*`, `charge-*` and `dodge-*` sheets for it.
- A mirror charge has to reach 20 px on the phone, and each of a mirrored pair has to be seen closing at least
  9 px in the approach (any pair, in `neutral.test.tsx` and the mirrored-pairs test in `regressions.test.tsx`). Two
  of a kind are still drawn smaller where the stage is short of room (`layoutScene`: `KEEP_GAP`, `LUNGE_ROOM`
  and `MIRROR_CLOSE` set how much), so a new animal's mirror pair changes size on a phone.
- A body that turns over (`root.sy` below zero) is drawn at 40% of its height or more while it passes edge-on
  (`EDGE_ON` in `pose.ts`); the clip may still key `sy` through zero. A new rig's turnovers are checked against
  35% of its standing height, in the clip test and in the narrated bouts.

## Follow-ups

Known, measured, and not done in the step that wired the live bout (the Reviewer accepted the first for a draft PR):

- **Shared link straight to a bout is slower than main.** No VS screen to hide the preload behind: first beat shown 528 ms on
  main against 589 ms here, the stage picture 511 ms against 882 ms (medians of 5, 4× CPU, 390×844), one long task of about 57 ms
  where main had none. The stage waits behind the stand-in for the sliced measuring so that no long task lands in the first layout;
  a faster route would be to ship the measurements precomputed for each animal and floor, or to start the stage chunk from the HTML.
- **Android frame times** are not measured.
