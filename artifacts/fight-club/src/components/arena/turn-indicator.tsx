import type { Beat } from "@workspace/api-client-react";

/**
 * Whose turn it is: the acting animal's name in its corner color. A beat with no animal is the bout's even end. In a mirror match
 * the narration names only the species, so neither corner can be said to be acting: the name stays, in no corner's color.
 */
export function TurnIndicator({ beat, red, blue }: { beat: Beat | null; red: string; blue: string }) {
  if (!beat) return null;
  const side = red === blue ? "none" : beat.animal === red ? "red" : beat.animal === blue ? "blue" : "none";
  return (
    <div className={`turn turn-${side}`} data-testid="turn-indicator" data-side={side}>
      <span className="turn-dot" aria-hidden="true" />
      <span className={side === "none" ? "muted" : side}>{beat.animal ? `${beat.animal}'s turn` : "No winner"}</span>
    </div>
  );
}
