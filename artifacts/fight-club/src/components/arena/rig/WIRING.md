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

- Pages import `LazyRigStage` from `lazy-stage.tsx`, never `rig-stage.tsx`.
- `pages/home.tsx` imports `BoutStage` eagerly, so whatever `BoutStage` imports statically lands in the
  entry chunk. `bout.ts` and `clock.ts` are small. `playhead.ts` brings Motion's `animateValue`.
- `RigFigure` needs `loadRigs([...])` to have finished for its animal.
- A new animal is one file in `rigs/`, a loader line in `rigs/registry.ts` and a line in `rigs/index.ts`.
  Its own moves go in its `signature`.

## Contact rules a new rig has to meet

- Every grapple `strike` anchor is required and needs a limb in `chains`. A two-handed clinch lists two.
- Every other attack lists exactly one `strike` anchor.
- `limp` parts either bend (`bend`) or, if they swing under the floor from both sides like a trunk,
  foreshorten (`squash`).
- `contact-dense.test.tsx` checks holds, dodge clearance and anchor movement between frames.
