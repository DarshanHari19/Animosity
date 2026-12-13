import { RigArt } from "./rig-art";
import { RIGS } from "./rigs";
import type { Pose, Species } from "./types";

/** A still rig in the same 240 x 140, right-facing frame as AnimalFigure, so it can replace one later. */
export function RigFigure({ species, pose, facing = "right", viewBox = "0 0 240 140" }: {
  species: Species; pose?: Pose; facing?: "left" | "right"; viewBox?: string;
}) {
  return (
    <svg role="img" aria-label={species} viewBox={viewBox} style={{ display: "block", width: "100%", height: "auto", overflow: "visible" }}>
      <g transform={facing === "left" ? "translate(240 0) scale(-1 1)" : undefined}>
        <RigArt rig={RIGS[species]} pose={pose} />
      </g>
    </svg>
  );
}
