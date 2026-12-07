import { useRef } from "react";
import type { Animal } from "@workspace/api-client-react";
import { LEVELS, STYLE_LABEL, formatMass, type Corner, type Env } from "@/lib/arena";

/** A corner's slot: tap to make it the active corner; shows the fighter, its weight, style and level on the floor. */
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
      <div className="slot-head">
        <button ref={mainRef} type="button" className="slot-main" aria-pressed={active} disabled={disabled}
          onClick={onActivate} data-testid={`slot-${side}`}>
          <span className={`slot-label ${color}`}><span aria-hidden="true" className={`dot dot-${color}`} />{label}</span>
          <span className={`slot-name${animal ? "" : " slot-empty"}`} data-testid={`slot-name-${side}`}>
            {animal ? animal.name : "Choose a fighter"}
          </span>
        </button>
        {animal && (
          <button type="button" className="slot-clear" aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => { onClear(); mainRef.current?.focus(); }} data-testid={`button-clear-${side}`}>
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      {active && <div aria-hidden="true" className={`slot-cue ${color}`} data-testid={`slot-cue-${side}`}>Tap a fighter</div>}
      <div className="slot-stats">
        <span data-testid={`text-weight-${side}`}>{animal ? formatMass(animal.mass_kg) : "—"}</span>
        <span data-testid={`text-style-${side}`}>{animal ? STYLE_LABEL[animal.fighting_style] : "—"}</span>
        <span className={level ? `tone-${level.tone}` : undefined} data-testid={`text-level-${side}`}>{level ? level.label : "—"}</span>
      </div>
    </div>
  );
}
