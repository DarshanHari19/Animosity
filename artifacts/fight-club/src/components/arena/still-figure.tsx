import { memo, useEffect, useReducer, useState } from "react";
import type { Animal } from "@workspace/api-client-react";
import { AnimalFigure } from "./animal-figure";
import { stillSpecies } from "./still-fit";
import { drawTurn, loadStill, stillKit, stillReady } from "./still-load";

type Facing = "left" | "right";
type Props = { animal: Pick<Animal, "name" | "primary_weapon">; facing?: Facing };

/** Same box rules as the rig and the old drawing (240 x 140, as wide as its parent), so the figure never moves what is around it. */
const BOX = { display: "block", width: "100%", height: "auto", overflow: "visible" } as const;
/**
 * The same 240 x 140, with the view shifted down 2.25 units: the rig's frame keeps that much under the feet for its outline, but the outline is
 * 2.25 px wide at any size, so a bigger figure would stand higher above its floor than a smaller one. Shifted, the feet stand on the bottom
 * edge of the box at every size, and two figures of different sizes on one plank stand level.
 */
const VIEW_BOX = "0 -2.25 240 140";

/** Holds the figure's place, and its name, while the rig loads: a faint ground shadow, nothing that could be mistaken for the animal. */
function Placeholder({ name }: { name: string }) {
  return (
    <svg role="img" aria-label={name} viewBox={VIEW_BOX} style={BOX}>
      <ellipse cx="120" cy="132" rx="84" ry="5" fill="currentColor" opacity="0.1" />
    </svg>
  );
}

/**
 * An animal's still picture: its rig standing neutral, on the same 240 x 140 frame as the old drawing it replaces.
 * The rig is fetched on first sight and the figure holds its place until then (`data-still` says which it is showing:
 * "loading", "rig", or "fallback"). If the rig cannot be loaded, or the animal has none yet, the old drawing is shown, so a page is never blank.
 */
export const StillFigure = memo(function StillFigure({ animal, facing = "right" }: Props) {
  const species = stillSpecies(animal);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [failed, setFailed] = useState<string | null>(null);
  const ready = species !== null && stillReady(species);
  useEffect(() => {
    if (species === null || ready) return;
    let live = true;
    loadStill(species).then(drawTurn).then(() => { if (live) redraw(); }, () => { if (live) setFailed(species); });
    return () => { live = false; setFailed(null); };
  }, [species, ready]);

  const kit = stillKit();
  if (species !== null && ready && kit) {
    return <span data-still="rig" style={{ display: "block" }}><kit.RigFigure species={species} facing={facing} viewBox={VIEW_BOX} /></span>;
  }
  if (species === null || failed === species) {
    return <span data-still="fallback" style={{ display: "block" }}><AnimalFigure animal={animal} facing={facing} /></span>;
  }
  return <span data-still="loading" style={{ display: "block" }}><Placeholder name={animal.name} /></span>;
});
