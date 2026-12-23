/**
 * The one door into the animation. A page imports this and pays for almost nothing: the stage, the solver,
 * the clips, the clock and the two animals in the bout are fetched when asked for.
 *
 * Whatever goes wrong on the way (the load rejects or never ends, the stage never says it is ready, or it throws while it draws)
 * ends the same way, once: `still` is shown in place of the stage and `onError` is called, so the owner can carry the bout on
 * without it. Nothing the stage says after that is passed on.
 */
import { Component, useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { RigStage } from "./rig-stage";
import { claimBout } from "./preload";
import type { Species } from "./types";

export { claimBout, loadBout } from "./preload";

/**
 * How long the stage has, from the moment a bout is on screen, to say it is ready before the bout plays on without it. Fetching
 * the stage, the solver and the two animals is about 35 kB gzip: a second or two on a poor connection, with the first beat
 * solved on top. Eight seconds is several times that, which is patience; and it is about half of the 16.5 s a bout takes, so a
 * visitor who is stuck still sees most of the captions and the verdict arrive on its own.
 */
export const READY_TIMEOUT_MS = 8000;

type Props = ComponentProps<typeof RigStage> & {
  /** Shown while the bout is on its way. */
  fallback?: ReactNode;
  /** Shown instead of the stage if it can't be had. */
  still?: ReactNode;
  /** It could not be had: there will be no `onReady`, so carry the bout on without the stage. Called once for each bout. */
  onError?: () => void;
};

/** Catches what the stage throws while it draws, so that it can't take the page's own controls and verdict with it. */
class Boundary extends Component<{ onCrash: () => void; children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  componentDidCatch() { this.props.onCrash(); }
  render() { return this.state.crashed ? null : this.props.children; }
}

export function LazyRigStage({ fallback = null, still, onError, onReady, ...props }: Props) {
  const red = props.red.name as Species, blue = props.blue.name as Species;
  const { bout } = props;
  const terrain = bout.terrain;
  const pair = `${red}|${blue}`;
  const [fetched, setFetched] = useState<{ Stage: typeof RigStage; pair: string } | null>(null);
  const [gaveUp, setGaveUp] = useState<typeof bout | null>(null);
  const latest = useRef({ onError, onReady });
  latest.current = { onError, onReady };

  // What is known of the bout on show: whether the stage has said it is ready, whether it has been given up on, and the time allowed.
  const shown = useRef<{ bout: typeof bout; ready: boolean; failed: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const giveUp = useCallback((forBout: typeof bout) => {
    const now = shown.current;
    if (!now || now.bout !== forBout || now.failed) return;
    now.failed = true;
    clearTimeout(now.timer);
    setGaveUp(forBout);
    latest.current.onError?.();
  }, []);
  const ready = useCallback(() => {
    const now = shown.current;
    if (!now || now.failed || now.ready) return;
    now.ready = true;
    clearTimeout(now.timer);
    latest.current.onReady?.();
  }, []);

  useEffect(() => {
    const now: NonNullable<typeof shown.current> = { bout, ready: false, failed: false };
    now.timer = setTimeout(() => giveUp(bout), READY_TIMEOUT_MS);
    shown.current = now;
    return () => {
      clearTimeout(now.timer);
      if (shown.current === now) shown.current = null;
    };
  }, [bout, giveUp]);

  // One claim on the bout for as long as it is on show: shared with the page that preloaded it, and let go of on a change or an exit.
  useEffect(() => {
    let live = true;
    const claim = claimBout([red, blue], terrain);
    claim.ready.then(
      (loaded) => { if (live) setFetched((was) => (was?.pair === pair ? was : { Stage: loaded.RigStage, pair })); },
      () => { if (live) giveUp(bout); },
    );
    return () => { live = false; claim.release(); };
  }, [red, blue, pair, terrain, bout, giveUp]);

  if (gaveUp === bout) return still ?? <p data-testid="rig-static">{red} against {blue}</p>;
  if (fetched?.pair !== pair) return fallback;
  return <Boundary key={pair} onCrash={() => giveUp(bout)}><fetched.Stage {...props} onReady={ready} /></Boundary>;
}
