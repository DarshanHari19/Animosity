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

## Moved here from the fourth review: measure on the real page

None of these affects how a rig is authored, and each has to be measured in the real page, not the lab. The
50 ms task limit applies to them and is **not met today**.

- **Cold stage mount: 88.8 ms, with a 107 ms long task**, at 4× CPU slowdown. Mount the stage behind the VS
  screen, so the first paint of the arena is not the first paint of the stage.
- **Seek, step or restart into a beat that isn't solved yet** drains every earlier beat synchronously:
  85 to 362 ms. Keep it on the sliced path and paint the latest requested time when it is ready, rather than
  finishing the solving first.
- **Resize in the middle of a bout:** one 352 ms task, and `onReady` fires twice, which could resume a bout
  that is paused. Separate bout readiness (the first frame, once) from layout readiness (every size).
- **Replacing Motion with a `requestAnimationFrame` clock** would save the 16.3 kB `animateValue` chunk. It
  waits for the owner's OK; nothing has been changed.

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
- `acceptance-*.test.tsx` checks footing, ink overlap, grips, snapping and attack travel over every pairing,
  on the four hand-written sequences and on every bout the lab's adapter narrates (mirrors included; the
  count is pinned in `regressions.test.tsx`); `contact-dense-*.test.tsx` checks holds, dodge clearance and
  anchor movement between frames.

## Authoring a rig: what each new animal must declare

The acceptance tests read this data. Nothing is inferred from a pose, so a rig that leaves it out fails
loudly, and a rig that declares too much hides a fault. Declare the least that is true.

**Feet**

- Name each leg's joints `<foot>1..3` with `foot` one of `nf`, `nh`, `ff`, `fh` (near/far, front/hind). The
  hip is `<foot>1`; the sole is the lowest of the leg's shapes. A leg with two joints (the elephant's) is
  fine. Far legs are drawn a little higher, as the others are.
- Every foot is planted unless declared off the ground. A planted foot is held to its own sole, stroke
  included, within 2 px of the floor: not just the lowest foot of the animal.
- Declare each lift per foot and per window, in clip time, on the clip (`Clip.lifts`: `feet`, `from`, `to`,
  `why` of `stride`, `leap`, `rear`, `recoil`, `fall` or `roll`). With no `to` the feet stay up. The weight
  ramps in over 90 ms, so open a window about that long before the foot actually leaves. Do not infer a lift
  from the pose's own `lift`, and do not declare one only to pass: the elephant's front feet in a grapple are
  planted.
- A stance that takes feet off the ground (`Lean.lifted` on a `hold`) says which. An upright animal (a grizzly
  rearing, a gorilla) lists its front feet there and in a `rear` lift on the clips that raise it.
- A leg may stretch to reach the floor, but only to `LEG_STRETCH` (1.4) times its drawn length. A low-bellied
  animal (a Komodo dragon) must be drawn with legs long enough for its belly to clear the floor at that limit;
  there is no way yet to declare a belly that rests on the ground, and a rig that needs one has to add it.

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

**Fast moments**

- A clip may move faster than 1% of the stage per 5 ms only in a declared window, for declared joints. Add them
  to `QUICK` in `clips.ts` by family and action, in clip time, from a measurement of the bouts, with about
  50 ms either side. `joints` are the joints that move and what hangs off them (`"body"` is all of them). A
  jaw snapping is `["head"]`, not the body. A reaction clip waits at time 0 until the blow lands: start its
  window at 1, so the wait is not excused.
- An action the animal never does fast gets no window.

**Before wiring a new animal**

- Register it (`rigs/registry.ts`, `rigs/index.ts`); the pairing tests then run it against every animal on
  every floor, at both sizes. Expect to add stances to `holds` until every pairing finds a clean hold.
- A mirror charge has to reach 24 px on the phone. The approaches before one leave `LUNGE_ROOM` extra between
  the two; check the new animal's mirror charge in `regressions.test.tsx` style before relying on it.
