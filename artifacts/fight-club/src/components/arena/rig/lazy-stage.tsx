/**
 * The one door into the animation. A page imports this and pays for almost nothing: the stage, the solver,
 * the clips and the two animals in the bout are fetched when it mounts.
 */
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import type { RigStage } from "./rig-stage";
import { loadRigs } from "./rigs/registry";
import type { Species } from "./types";

export function LazyRigStage({ fallback = null, ...props }: ComponentProps<typeof RigStage> & { fallback?: ReactNode }) {
  const red = props.red.name as Species, blue = props.blue.name as Species;
  const pair = `${red}|${blue}`;
  const [ready, setReady] = useState<{ Stage: typeof RigStage; pair: string } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([import("./rig-stage"), loadRigs([red, blue])]).then(
      ([stage]) => { if (live) setReady({ Stage: stage.RigStage, pair }); },
      // A fetch that fails leaves the fallback up. The clock owner runs the bout and the verdict regardless.
      () => {},
    );
    return () => { live = false; };
  }, [red, blue, pair]);
  if (ready?.pair !== pair) return fallback;
  return <ready.Stage {...props} />;
}
