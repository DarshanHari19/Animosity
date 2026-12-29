/**
 * The one door into the animation. A page imports this and pays for almost nothing: the stage, the solver,
 * the clips, the clock and the two animals in the bout are fetched when asked for.
 *
 * Whatever goes wrong on the way (the load rejects or never ends, the stage never says it is ready, or it throws while it draws)
 * ends the same way, once: `still` is shown in place of the stage and `onError` is called, so the owner can carry the bout on
 * without it. Nothing the stage says after that is passed on.
 */
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { RigStage } from "./rig-stage";
import { claimBout } from "./preload";
import { hasRig } from "./rigs/registry";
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

/**
 * Catches what the stage throws while it draws, so that it can't take the page's own controls and verdict with it. It lets go of
 * what it caught when `resetKey` changes (the next bout), so a bout that follows a crashed one gets a stage of its own.
 */
class Boundary extends Component<{ onCrash: () => void; resetKey: unknown; children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  componentDidCatch() { this.props.onCrash(); }
  componentDidUpdate(before: { resetKey: unknown }) {
    if (this.state.crashed && before.resetKey !== this.props.resetKey) this.setState({ crashed: false });
  }
  render() { return this.state.crashed ? null : this.props.children; }
}

/**
 * Everything known about one bout on show, made when the bout (or its floor, or its pair) changes. The callbacks it hands out belong
 * to it alone: once it is replaced they say nothing, whoever kept hold of them. It also holds the one claim it made and the time allowed.
 */
type Show = {
  bout: object; key: string; ready: boolean; failed: boolean; dead: boolean;
  timer?: ReturnType<typeof setTimeout>; letGo?: () => void;
  onReady(): void;
};

export function LazyRigStage({ fallback = null, still, onError, onReady, ...props }: Props) {
  const red = props.red.name as Species, blue = props.blue.name as Species;
  const { bout } = props;
  const terrain = bout.terrain;
  // What a load is for: the two animals on a floor. A stage that was fetched for another key is not this one's.
  const key = `${red}|${blue}/${terrain}`;
  // An animal with no rig yet has no stage to wait for: the still shows from the first render, and the owner is told, once for each bout.
  const unrigged = !hasRig(red) || !hasRig(blue);
  const [fetched, setFetched] = useState<{ Stage: typeof RigStage; key: string } | null>(null);
  const [gaveUp, setGaveUp] = useState<Show | null>(null);
  const latest = useRef({ onError, onReady });
  latest.current = { onError, onReady };

  const show = useMemo<Show>(() => {
    const now: Show = {
      bout, key, ready: false, failed: false, dead: false,
      onReady() {
        if (now.dead || now.failed || now.ready) return;
        now.ready = true;
        clearTimeout(now.timer);
        latest.current.onReady?.();
      },
    };
    return now;
    // A bout replaced by another of the same animals and floor is a new show on the same, already fetched, stage.
  }, [bout, key]);

  // The one way out: the time ran out, the load failed, or the stage crashed. The claim is let go of, so that a load that comes
  // late is held by nobody; the owner is told once.
  const giveUp = useCallback((now: Show) => {
    if (now.dead || now.failed) return;
    now.failed = true;
    clearTimeout(now.timer);
    now.letGo?.();
    setGaveUp(now);
    latest.current.onError?.();
  }, []);

  // Which show is the live one is settled in the layout phase, which is before the stage of that commit says anything and before
  // passive effects run: a show that is replaced is retired in the replacing commit's cleanup, so that what its stage still says
  // in that commit is not taken for the new show's.
  useLayoutEffect(() => {
    show.dead = false;
    return () => { show.dead = true; };
  }, [show]);

  // One claim for as long as the bout is on show: shared with the page that preloaded it, and let go of on a change, a give-up or an exit.
  useEffect(() => {
    // A stage that was kept can fail to draw the very first render of a bout, and give up before this has run: nothing is claimed or timed then.
    if (show.failed) return;
    if (unrigged) {
      // The still is already on show; the owner is told in a microtask that a cleanup cancels. Under StrictMode an effect is run, cleaned up and
      // run again: told at once, the owner would start its clock, the owner's own cleanup would pause it, and the replay (the bout is already
      // given up) would not tell it again, so the bout would never play. Told after the replay, it is told once, and after everything is set up.
      let cancelled = false;
      queueMicrotask(() => { if (!cancelled) giveUp(show); });
      return () => { cancelled = true; };
    }
    if (!show.ready) show.timer = setTimeout(() => giveUp(show), READY_TIMEOUT_MS);
    const claim = claimBout([red, blue], terrain);
    let held = true;
    show.letGo = () => { if (held) { held = false; claim.release(); } };
    claim.ready.then(
      (loaded) => { if (!show.dead && !show.failed) setFetched((was) => (was?.key === key ? was : { Stage: loaded.RigStage, key })); },
      () => giveUp(show),
    );
    return () => {
      clearTimeout(show.timer);
      show.letGo?.();
    };
  }, [show, red, blue, terrain, key, giveUp, unrigged]);

  if (unrigged || gaveUp === show) return still ?? <p data-testid="rig-static">{red} against {blue}</p>;
  if (fetched?.key !== key) return fallback;
  return <Boundary resetKey={show} onCrash={() => giveUp(show)}><fetched.Stage {...props} onReady={show.onReady} /></Boundary>;
}
