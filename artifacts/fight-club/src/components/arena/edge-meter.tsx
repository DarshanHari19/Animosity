import type { MatchupResult } from "@workspace/api-client-react";
import { edgeAt, edgeLabel, edgeLean, factorCaption, nullScoreCaption, BAND } from "@/lib/edge-meter";
import type { Env } from "@/lib/arena";

/**
 * A horizontal edge meter between the corners. It replays the engine's scored factors across the beats
 * (see `edgeAt`); it shows no numbers and never decides anything. Without a score it stays centered and dimmed.
 */
export function EdgeMeter({ result, red, blue, env, beatCount, beatIndex, reducedMotion }: {
  result: MatchupResult; red: string; blue: string; env: Env; beatCount: number; beatIndex: number; reducedMotion: boolean;
}) {
  const names = { red, blue, env };
  const scored = result.advantage_score !== null;
  const edge = edgeAt(scored ? result.factors : [], beatCount, beatIndex);
  const lean = scored ? edgeLean(edge.sum) : "even";
  const label = scored ? edgeLabel(edge.sum, red, blue) : "Edge: not scored";
  const caption = !scored ? nullScoreCaption(result.outcome, names)
    : edge.latest.length > 0 ? edge.latest.map((i) => factorCaption(result.factors[i]!, names)).join(" · ")
      : "Waiting on the scorecard";
  // Percent of the half-track: the marker, and the "too close" zone that the same scale gives +-BAND.
  const marker = 50 + edge.position * 50;
  const band = scored ? (BAND / edge.scale) * 50 : (BAND / 3) * 50;

  return (
    <div className={`edge-wrap${reducedMotion ? " reduced-motion" : ""}${scored ? "" : " edge-dim"}`} data-testid="edge-meter-wrap">
      <div className="edge-ends" aria-hidden="true">
        <span className="red">{red}</span>
        <span className="edge-label" data-testid="edge-label">{label}</span>
        <span className="blue">{blue}</span>
      </div>
      <div className="edge-track" role="img" aria-label={label} data-testid="edge-meter"
        data-position={String(Math.round(edge.position * 1000) / 1000)} data-lean={lean} data-state={scored ? "scored" : "unscored"}>
        <div className="edge-band" style={{ left: `${50 - band}%`, width: `${band * 2}%` }} />
        <div className="edge-center" />
        <div className={`edge-fill edge-fill-${edge.position < 0 ? "blue" : "red"}`}
          style={{ left: `${Math.min(50, marker)}%`, width: `${Math.abs(marker - 50)}%` }} />
        <div className="edge-marker" style={{ left: `${marker}%` }} />
      </div>
      <div className="edge-caption" role="status" aria-live="polite" aria-atomic="true" data-testid="edge-caption">{caption}</div>
    </div>
  );
}
