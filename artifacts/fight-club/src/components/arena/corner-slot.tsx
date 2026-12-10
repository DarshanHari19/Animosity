import { useRef } from "react";
import type { Animal } from "@workspace/api-client-react";
import { AnimalFigure } from "./animal-figure";
import { LEVELS, STYLE_LABEL, formatMass, type Corner, type Env } from "@/lib/arena";

/**
 * A corner's slot: tap anywhere on the card to make it the active corner. It shows the fighter's drawing, name,
 * weight, style and level on the floor. The clear control is a sibling of the card button, never inside it.
 */
export function CornerSlot({ side, animal, active, disabled, environment, onActivate, onClear }: {
  side: Corner; animal: Animal | undefined; active: boolean; disabled: boolean; environment: Env;
  onActivate: () => void; onClear: () => void;
}) {
  const color = side === "a" ? "red" : "blue";
  const label = side === "a" ? "Red corner" : "Blue corner";
  const level = animal ? LEVELS[animal.environments[environment]] : null;
  const mainRef = useRef<HTMLButtonElement>(null);
  return (
    <div className={`slot slot-${color}`} data-active={active}>
      <button ref={mainRef} type="button" className="slot-main" aria-pressed={active} disabled={disabled}
        onClick={onActivate} data-testid={`slot-${side}`}>
        <span className={`slot-label ${color}`}><span aria-hidden="true" className={`dot dot-${color}`} />{label}</span>{" "}
        {animal && (
          <span aria-hidden="true" className="slot-figure" data-testid={`slot-figure-${side}`}>
            <AnimalFigure animal={animal} facing={side === "a" ? "right" : "left"} />
          </span>
        )}
        <span className={`slot-name${animal ? "" : " slot-empty"}`} data-testid={`slot-name-${side}`}>
          {animal ? animal.name : "Choose a fighter"}
        </span>{" "}
        {active && (
          <span aria-hidden="true" className={`slot-cue ${color}`} data-testid={`slot-cue-${side}`}>
            {animal ? "Tap a fighter to replace" : "Pick from the grid below"}
          </span>
        )}
        <span className="slot-stats">
          <span data-testid={`text-weight-${side}`}>{animal ? formatMass(animal.mass_kg) : "—"}</span>{" "}
          <span data-testid={`text-style-${side}`}>{animal ? STYLE_LABEL[animal.fighting_style] : "—"}</span>{" "}
          <span className={level ? `tone-${level.tone}` : undefined} data-testid={`text-level-${side}`}>{level ? level.label : "—"}</span>
        </span>
      </button>
      {animal && (
        <button type="button" className="slot-clear" disabled={disabled} aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => { onClear(); mainRef.current?.focus(); }} data-testid={`button-clear-${side}`}>
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}
