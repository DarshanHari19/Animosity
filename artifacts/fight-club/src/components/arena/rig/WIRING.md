# Wiring the rigs into the live bout

Notes for the step that replaces the current figures. Nothing here changes live files yet.
Copy the decisions into that PR.

## Decided

- **Mirror matches stay neutral.** At wiring, make the turn indicator, the narration colour and the
  effects neutral too, so nothing appears to start from red only.
- **Resume keeps the remaining time.** That is what the new clock does.
- **Reduced motion shows discrete held poses**, one per phase, in place of today's stationary figures.
  `home.test.tsx:721–728` changes on purpose and is listed in the PR.

## To do at wiring

- Restore the hold status ("The verdict is in") on the stage banner, which keeps naming the last action.
- Size posters with `rigFigureExtent`, not the `AnimalFigure` extents.
- Keep `onVerdict` with the live owner: latest callback, skip, manual verdict, replay cancellation and
  unmount cleanup.
- Measure frame times on an Android phone. They have not been measured.

## Loading

- Pages import `LazyRigStage` and `loadBout` from `lazy-stage.tsx`, and nothing else from the animation:
  never `rig-stage.tsx`, never `playhead.ts` (a type-only import is fine).
- `createPlayhead` comes from `loadBout`, so whatever owns the playhead sits behind the async boundary and a
  picker visitor never downloads Motion.
- `pages/home.tsx` imports `BoutStage` eagerly, so whatever `BoutStage` imports statically lands in the
  entry chunk. `bout.ts` is small.
- Call `loadBout([red, blue])` as the VS screen goes up, so the chunks are there before the bout is.
- **Required:** the live bout must not start the clock before `onReady`. It is called once, when the first
  frame is painted; until then the stage shows the two standing. Starting on mount would run the beat ahead
  of the picture. The lab does not wait, and is not the pattern to copy.
- If the fetch fails, `LazyRigStage` shows `still` (by default a line naming the two) and calls `onError`.
  No `onReady` follows, so `onError` must carry the bout on to its verdict. A rejected `loadBout` at the VS
  screen needs a `catch` too.
- `RigFigure` needs `loadRigs([...])` to have finished for its animal.

## Preparation

- A timeline solves a beat only when it is first needed. The stage solves the first one and then the rest in
  slices of about 8 ms, so later beats are ready before they play.
- The solved tracks are kept for as long as the bout and the stage size are the same, so a replay solves
  nothing again. A resize or rotation solves again.
- Measured in desktop Chrome at 4× CPU slowdown, on the dev server: no task over 50 ms after picking a new
  bout in the lab. Over every pairing, floor and stage size, the longest work before the first slice was
  21 ms and the longest single step of the solver 16 ms. Not measured on a phone.

## Sizes

Production build (Vite 8, framer-motion 15), gzip JS, with a page importing `LazyRigStage`, `loadBout` and
`buildBout`:

- The entry chunk grows 1.7 kB (150.9 to 152.7 kB). Motion is not in it.
- Lion against elephant then fetches 48.1 kB: stage 26.2, clock and Motion's `animateValue` 16.3, the two
  animals 5.1, shared pieces the rest.
- Motion 15 doubled what `animateValue` costs (7.8 kB under 12, 16.4 kB under 15, same bundler), which is
  one more reason to call `loadBout` as early as the VS screen.

## Contact rules a new rig has to meet

- A new animal is one file in `rigs/`, a loader line in `rigs/registry.ts` and a line in `rigs/index.ts`.
  Its own moves go in its `signature`.
- Every grapple `strike` anchor is required and needs a limb in `chains`. A two-handed clinch lists two.
- Every other attack lists exactly one `strike` anchor.
- `limp` parts either bend (`bend`) or, if they swing under the floor from both sides like a trunk,
  foreshorten (`squash`).
- `holds` lists the stances a grapple may take hold from. Without one that reaches, the grip opens or a
  fighter is painted over.
- `guards` lists poses a victim may take up so that a blow can reach it.
- `acceptance-*.test.tsx` checks footing, ink overlap, grips, snapping and attack travel over every pairing;
  `contact-dense-*.test.tsx` checks holds, dodge clearance and anchor movement between frames.
