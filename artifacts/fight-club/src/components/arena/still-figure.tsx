import { Component, memo, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { Animal } from "@workspace/api-client-react";
import type { Species } from "./rig/types";
import { AnimalFigure } from "./animal-figure";
import { fallbackScale, stillSpecies } from "./still-fit";
import { loadStill, reserveDraw, STILL_PATIENCE_MS, stillKit, stillReady } from "./still-load";

type Facing = "left" | "right";
type Props = {
  animal: Pick<Animal, "name" | "primary_weapon">; facing?: Facing;
  /**
   * For a page that sizes its figures by mass from the rigs' painted sizes (the VS screen): when the old drawing stands in for a rig it is
   * painted as large as the rig (see `fallbackScale`). Elsewhere it is shown as it always was, in a box that is no wider than it.
   */
  matchRig?: boolean;
  /** Told, with `matchRig`, whether the old drawing is standing in for a rig now, so the page can keep it inside its column (see `columnReduction`). */
  onStandIn?: (standIn: boolean) => void;
};

/** Same box rules as the rig and the old drawing (240 x 140, as wide as its parent), so the figure never moves what is around it. */
const BOX = { display: "block", width: "100%", height: "auto", overflow: "visible" } as const;
/** Holds the figure's place, and its name, while the rig loads: a faint ground shadow, nothing that could be mistaken for the animal. */
function Placeholder({ name }: { name: string }) {
  return (
    <svg role="img" aria-label={name} viewBox="0 0 240 140" style={BOX}>
      <ellipse cx="120" cy="136" rx="84" ry="4" fill="currentColor" opacity="0.1" />
    </svg>
  );
}

/**
 * An animal's still picture: its rig standing neutral, on the same 240 x 140 frame as the old drawing it replaces.
 * The rig is fetched on first sight and the figure holds its place until then (`data-still` says which it is showing:
 * "loading", "rig", or "fallback"). If the rig cannot be loaded, or the animal has none yet, the old drawing is shown, so a page is never blank.
 */
export const StillFigure = memo(function StillFigure({ animal, facing = "right", matchRig = false, onStandIn }: Props) {
  const species = stillSpecies(animal);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [failed, setFailed] = useState<string | null>(null);
  const ready = species !== null && stillReady(species);
  useEffect(() => {
    if (species === null || ready) return;
    let live = true;
    // A place in the queue for drawing, taken now (the top of the page is first), and used when the animal has arrived.
    const turn = reserveDraw(() => { if (live) redraw(); });
    // A download that stalls never fails, so the wait is bounded: after it the old drawing stays, whatever arrives later.
    const give = () => { if (!live) return; live = false; turn.cancel(); setFailed(species); };
    const patience = setTimeout(give, STILL_PATIENCE_MS);
    loadStill(species).then(
      () => { if (live) { clearTimeout(patience); turn.ready(); } },
      () => { clearTimeout(patience); give(); },
    );
    return () => { live = false; turn.cancel(); clearTimeout(patience); };
  }, [species, ready]);
  // Giving up belongs to the animal it was given up on: a figure shown another animal, or mounted again, waits for it afresh. What lands
  // late for an animal that was given up on does not take its place back.
  useEffect(() => () => setFailed(null), [species]);

  // The old drawing, painted as large as the rig it stands in for (see `fallbackScale`), about the line its feet stand on, so the box
  // the page reserved for the rig is the right one for it.
  const k = matchRig ? fallbackScale(animal) : 1;
  const standIn = matchRig && species !== null && failed === species;
  const tell = useRef(onStandIn);
  tell.current = onStandIn;
  useLayoutEffect(() => { tell.current?.(standIn); }, [standIn]);
  useLayoutEffect(() => () => tell.current?.(false), []);
  const old = (
    <span data-still="fallback" style={{ display: "block" }}>
      <span style={{ display: "block", ...(k === 1 ? null : { transform: `scale(${+k.toFixed(4)})`, transformOrigin: "50% 93%" }) }}>
        <AnimalFigure animal={animal} facing={facing} />
      </span>
    </span>
  );
  const kit = stillKit();
  if (species !== null && failed !== species && ready && kit) {
    return <DrawingGuard species={species} fallback={old} onCatch={() => setFailed(species)}><Rig kit={kit} species={species} facing={facing} /></DrawingGuard>;
  }
  if (species === null || failed === species) return old;
  return <span data-still="loading" style={{ display: "block" }}><Placeholder name={animal.name} /></span>;
});

/**
 * The rig itself. The view is shifted so the lowest point of the rig stands on the bottom edge of the box: the frame keeps a few units under
 * the feet for the outline, which is 2.25 px wide at any size, so without this a bigger figure would stand higher above its floor than a
 * smaller one. Measuring that and drawing are both here, inside the guard.
 */
function Rig({ kit, species, facing }: { kit: NonNullable<ReturnType<typeof stillKit>>; species: Species; facing: Facing }) {
  const view = `0 ${kit.rigFigureBottom(species) - 140} 240 140`;
  return <span data-still="rig" style={{ display: "block" }}><kit.RigFigure species={species} facing={facing} viewBox={view} /></span>;
}

/**
 * Whatever goes wrong in drawing one still stays with that still: it shows the old drawing and the page around it, its buttons and the
 * way on to the verdict, are untouched. A figure given another animal tries afresh.
 */
class DrawingGuard extends Component<{ species: Species; fallback: ReactNode; onCatch: () => void; children: ReactNode }, { species: Species; broken: boolean }> {
  state = { species: this.props.species, broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  static getDerivedStateFromProps(props: { species: Species }, state: { species: Species }) {
    return props.species === state.species ? null : { species: props.species, broken: false };
  }
  // The figure is told, so that what it shows (and tells its page) from here on is the old drawing, not this guard's stand-in for a moment.
  componentDidCatch() { this.props.onCatch(); }
  render() { return this.state.broken ? this.props.fallback : this.props.children; }
}
