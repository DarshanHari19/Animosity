import type { Animal } from "@workspace/api-client-react";
import { AnimalFigure } from "./animal-figure";
import { slug } from "./fighter-card";

const CORNER_TEXT = { a: "Red corner", b: "Blue corner" } as const;

function cornerNote(isRed: boolean, isBlue: boolean): string | null {
  if (isRed && isBlue) return `${CORNER_TEXT.a} and ${CORNER_TEXT.b}`;
  if (isRed) return CORNER_TEXT.a;
  if (isBlue) return CORNER_TEXT.b;
  return null;
}

/** One real button per animal: drawing, name, and a visible red/blue tag when it holds a corner. */
export function FighterGrid({ list, a, b, onPick }: {
  list: Animal[]; a: string; b: string; onPick: (name: string) => void;
}) {
  return (
    <div className="tile-grid" role="group" aria-label="Fighters">
      {list.map((animal) => {
        const id = slug(animal.name);
        const isRed = a === animal.name;
        const isBlue = b === animal.name;
        const note = cornerNote(isRed, isBlue);
        const state = isRed && isBlue ? "both" : isRed ? "red" : isBlue ? "blue" : "none";
        return (
          <div key={animal.name} className="tile-wrap">
            <button type="button" className="tile" data-state={state} aria-pressed={isRed || isBlue}
              aria-describedby={note ? `tile-note-${id}` : undefined}
              onClick={() => onPick(animal.name)} data-testid={`tile-${id}`}>
              <span aria-hidden="true" className="tile-art"><AnimalFigure animal={animal} /></span>
              <span className="tile-name">{animal.name}</span>
              {note && (
                <span aria-hidden="true" className="tile-tags">
                  {isRed && <span className="tile-tag tile-tag-red">Red</span>}
                  {isBlue && <span className="tile-tag tile-tag-blue">Blue</span>}
                </span>
              )}
            </button>
            {note && <span id={`tile-note-${id}`} hidden>{note}</span>}
          </div>
        );
      })}
    </div>
  );
}
