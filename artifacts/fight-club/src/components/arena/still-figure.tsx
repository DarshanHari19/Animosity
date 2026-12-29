import { Component, memo, useEffect, useReducer, useState, type ReactNode } from "react";
import type { Animal } from "@workspace/api-client-react";
import type { Species } from "./rig/types";
import { Placeholder } from "./placeholder-figure";
import { stillSpecies } from "./still-fit";
import { loadStill, reserveDraw, STILL_PATIENCE_MS, stillKit, stillReady } from "./still-load";

type Facing = "left" | "right";
type Props = { animal: Pick<Animal, "name" | "primary_weapon">; facing?: Facing };

/**
 * An animal's still picture: its rig standing neutral, on a 240 x 140 frame.
 * The rig is fetched on first sight and the figure holds its place until then (`data-still` says which it is showing: "loading",
 * "rig", or "fallback"). If the rig cannot be loaded, stalls, or throws while it is drawn, or the animal has none yet, the named
 * placeholder stays in the same box, so a page is never blank and never moves.
 */
export const StillFigure = memo(function StillFigure({ animal, facing = "right" }: Props) {
  const species = stillSpecies(animal);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [failed, setFailed] = useState<string | null>(null);
  const ready = species !== null && stillReady(species);
  useEffect(() => {
    if (species === null || ready) return;
    let live = true;
    // A place in the queue for drawing, taken now (the top of the page is first), and used when the animal has arrived.
    const turn = reserveDraw(() => { if (live) redraw(); });
    // A download that stalls never fails, so the wait is bounded: after it the placeholder stays, whatever arrives later.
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

  const placeholder = <span data-still="fallback" style={{ display: "block" }}><Placeholder name={animal.name} /></span>;
  const kit = stillKit();
  if (species !== null && failed !== species && ready && kit) {
    return <DrawingGuard species={species} fallback={placeholder} onCatch={() => setFailed(species)}><Rig kit={kit} species={species} facing={facing} /></DrawingGuard>;
  }
  if (species === null || failed === species) return placeholder;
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
 * Whatever goes wrong in drawing one still stays with that still: it shows the placeholder and the page around it, its buttons and the
 * way on to the verdict, are untouched. A figure given another animal tries afresh.
 */
class DrawingGuard extends Component<{ species: Species; fallback: ReactNode; onCatch: () => void; children: ReactNode }, { species: Species; broken: boolean }> {
  state = { species: this.props.species, broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  static getDerivedStateFromProps(props: { species: Species }, state: { species: Species }) {
    return props.species === state.species ? null : { species: props.species, broken: false };
  }
  // The figure is told, so that what it shows from here on is the placeholder, not this guard's for a moment.
  componentDidCatch() { this.props.onCatch(); }
  render() { return this.state.broken ? this.props.fallback : this.props.children; }
}
