/**
 * The one door into the animation. A page imports this and pays for almost nothing: the stage, the solver,
 * the clips, the clock and the two animals in the bout are fetched when asked for.
 */
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { RigStage } from "./rig-stage";
import { loadRigs } from "./rigs/registry";
import type { Species } from "./types";

/** Longest the page is held for by one slice of warming, in ms. */
const SLICE_MS = 8;

/** Works through the steps in short slices, each behind a timer, so that input and painting get in between. */
function warmLater(steps: Generator<void, void>) {
  const slice = () => {
    try {
      const until = performance.now() + SLICE_MS;
      do if (steps.next().done) return; while (performance.now() < until);
      setTimeout(slice, 0);
    } catch {
      // The stage works the answer out for itself when it needs it.
    }
  };
  setTimeout(slice, 0);
}

/** Everything a bout needs. Call it as the VS screen goes up; whatever mounts later finds it already here. */
export async function loadBout(names: readonly Species[]) {
  const [stage, clock, scene] = await Promise.all([import("./rig-stage"), import("./playhead"), import("./scene"), loadRigs(names)]);
  warmLater(scene.warm(names));
  return { RigStage: stage.RigStage, createPlayhead: clock.createPlayhead };
}

type Props = ComponentProps<typeof RigStage> & {
  /** Shown while the bout is on its way. */
  fallback?: ReactNode;
  /** Shown instead of the stage if it can't be fetched. */
  still?: ReactNode;
  /** It could not be fetched: there will be no `onReady`, so carry the bout on without the stage. */
  onError?: () => void;
};

export function LazyRigStage({ fallback = null, still, onError, ...props }: Props) {
  const red = props.red.name as Species, blue = props.blue.name as Species;
  const pair = `${red}|${blue}`;
  const [fetched, setFetched] = useState<{ Stage: typeof RigStage | null; pair: string } | null>(null);
  const failed = useRef(onError);
  failed.current = onError;
  useEffect(() => {
    let live = true;
    loadBout([red, blue]).then(
      (bout) => { if (live) setFetched({ Stage: bout.RigStage, pair }); },
      () => {
        if (!live) return;
        setFetched({ Stage: null, pair });
        failed.current?.();
      },
    );
    return () => { live = false; };
  }, [red, blue, pair]);
  if (fetched?.pair !== pair) return fallback;
  if (fetched.Stage) return <fetched.Stage {...props} />;
  return still ?? <p data-testid="rig-static">{red} against {blue}</p>;
}
