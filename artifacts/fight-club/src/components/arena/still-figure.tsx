import { memo, useEffect, useReducer, useState } from "react";
import type { Animal } from "@workspace/api-client-react";
import { AnimalFigure } from "./animal-figure";
import { stillSpecies } from "./still-fit";
import { loadStill, reserveDraw, STILL_PATIENCE_MS, stillKit, stillReady } from "./still-load";

type Facing = "left" | "right";
type Props = { animal: Pick<Animal, "name" | "primary_weapon">; facing?: Facing };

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

  const kit = stillKit();
  if (species !== null && failed !== species && ready && kit) {
    // The view is shifted so the lowest point of the rig stands on the bottom edge of the box: the frame keeps a few units under the feet for the
    // outline, which is 2.25 px wide at any size, so without this a bigger figure would stand higher above its floor than a smaller one.
    const view = `0 ${kit.rigFigureBottom(species) - 140} 240 140`;
    return <span data-still="rig" style={{ display: "block" }}><kit.RigFigure species={species} facing={facing} viewBox={view} /></span>;
  }
  if (species === null || failed === species) {
    return <span data-still="fallback" style={{ display: "block" }}><AnimalFigure animal={animal} facing={facing} /></span>;
  }
  return <span data-still="loading" style={{ display: "block" }}><Placeholder name={animal.name} /></span>;
});
