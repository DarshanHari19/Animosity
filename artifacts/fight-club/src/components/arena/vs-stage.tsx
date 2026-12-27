import { useCallback, useState } from "react";
import type { Animal } from "@workspace/api-client-react";
import { ArcadeBand } from "./arcade-band";
import { StillFigure } from "./still-figure";
import { columnReduction, STILL_REFERENCE, stillSize } from "./still-fit";
import { cornerLine } from "@/lib/announcer";
import { callLabel, cubeRootScale, fitFigureScales, formatMass, LEVELS, MODE_COPY, STYLE_LABEL, TERRAINS, type Call, type Selection } from "@/lib/arena";

/** `scale` is the cube-root mass scale (shown as data-scale); `fit` is the box fraction that makes the drawn animal, not its margin, that size. */
function Fighter({ animal, side, scale, fit, sel, onStandIn }: {
  animal: Animal; side: "red" | "blue"; scale: number; fit: number; sel: Selection; onStandIn: (standIn: boolean) => void;
}) {
  const level = LEVELS[animal.environments[sel.environment]];
  const Heading = side === "red" ? "h1" : "h2";
  return (
    <div className={`vs-fighter ${side === "red" ? "from-left" : "from-right"}`}>
      <div className="vs-figbox">
        <div className="vs-figure" data-testid={`vs-figure-${side}`} data-scale={scale.toFixed(3)}
          style={{ width: `${Math.round(100 * fit)}%`, maxWidth: Math.round(430 * fit) }}>
          <StillFigure animal={animal} facing={side === "red" ? "right" : "left"} matchRig onStandIn={onStandIn} />
        </div>
      </div>
      <div aria-hidden="true" className="vs-plank" />
      <div className={`${side} vs-corner`}>
        <span aria-hidden="true" className={`dot dot-${side}`} />{side === "red" ? "Red corner" : "Blue corner"}
      </div>
      <Heading className="display vs-name"
        data-testid={`text-vs-name-${side}`}>{animal.name}</Heading>
      <div className="muted vs-meta">
        {formatMass(animal.mass_kg)} · {STYLE_LABEL[animal.fighting_style]} · <span className={`tone-${level.tone}`}>{level.label}</span> {TERRAINS[sel.environment].short.toLowerCase()}
      </div>
    </div>
  );
}

const CALLS: Call[] = ["a", "even", "b"];

/** The VS screen only ever receives the call, never the fight response, so it cannot reveal the verdict. */
export function VsStage({ sel, red, blue, call, daily = null, onCall, onRing, onChange }: {
  sel: Selection; red: Animal; blue: Animal; call: Call | null; onCall: (call: Call | null) => void;
  /** A daily bout: its label, optional blurb, and whether today's call is already locked in. */
  daily?: { today: boolean; blurb?: string; locked: boolean } | null;
  onRing: () => void; onChange: () => void;
}) {
  const [rs, bs] = cubeRootScale(red.mass_kg, blue.mass_kg);
  const [fr, fb] = fitFigureScales([rs, bs], [stillSize(red), stillSize(blue)], STILL_REFERENCE);
  // An old drawing standing in for a rig can be wider than the box reserved for the rig: when it is, both figures give up the same share.
  const [standIn, setStandIn] = useState({ red: false, blue: false });
  const reduce = columnReduction([{ animal: red, fit: fr, standIn: standIn.red }, { animal: blue, fit: fb, standIn: standIn.blue }]);
  const [rf, bf] = [fr * reduce, fb * reduce];
  // One callback to each corner for as long as the screen is up: a new one on every render would draw both figures again on every call picked.
  const toldRed = useCallback((v: boolean) => setStandIn((now) => (now.red === v ? now : { ...now, red: v })), []);
  const toldBlue = useCallback((v: boolean) => setStandIn((now) => (now.blue === v ? now : { ...now, blue: v })), []);
  return (
    <div className="page" data-testid="stage-vs">
      <div className="vs-band"><ArcadeBand height={150} viewH={200} /></div>
      <div className="wrap vs-wrap">
        <div className="enter" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
          <div className="eyebrow" style={{ letterSpacing: ".22em" }}>Sanctioned bout</div>
          {daily && <div className="eyebrow" style={{ color: "var(--bronze)" }} data-testid="text-vs-daily">{daily.today ? "Today's bout" : "Daily bout"}</div>}
          <div className="muted" style={{ fontSize: 15 }} data-testid="text-vs-context">
            {TERRAINS[sel.environment].name} · {MODE_COPY[sel.mode].rules} · {MODE_COPY[sel.mode].tagline}
          </div>
        </div>
        <div className="vs-row">
          <Fighter animal={red} side="red" scale={rs} fit={rf} sel={sel} onStandIn={toldRed} />
          <div aria-hidden="true" className="vs-divider">
            <div className="vs-rule" />
            <div className="display slam vs-text" style={{ animationDelay: ".35s" }}>VS</div>
            <div className="vs-rule" />
          </div>
          <Fighter animal={blue} side="blue" scale={bs} fit={bf} sel={sel} onStandIn={toldBlue} />
        </div>
        {daily?.blurb && <p className="muted" style={{ margin: 0, fontSize: 15, textAlign: "center" }} data-testid="text-vs-blurb">{daily.blurb}</p>}
        <div className="dim" style={{ fontSize: 14, textAlign: "center" }}>Silhouettes drawn to scale by body mass.</div>
        <div className="vs-announcer display" data-testid="vs-announcer">
          <p className="red" data-testid="text-announcer-red">{cornerLine("red", red)}</p>
          <p className="blue" data-testid="text-announcer-blue">{cornerLine("blue", blue)}</p>
        </div>
        <div role="group" aria-labelledby="vs-call-label" className="vs-call">
          <div id="vs-call-label" className="eyebrow">Who's favored?</div>
          <div className="vs-call-row">
            {CALLS.map((c) => (
              <button key={c} type="button" className="chip-btn vs-call-btn" aria-pressed={call === c} aria-label={c === "even" ? "Too close to call" : `${callLabel(c, sel)} is favored`}
                data-testid={`call-${c}`} disabled={daily?.locked} onClick={() => onCall(call === c ? null : c)}>
                {call === c && <span aria-hidden="true">✓ </span>}{callLabel(c, sel)}
              </button>
            ))}
          </div>
          {daily?.locked && <p className="dim" style={{ margin: 0, fontSize: 14 }} data-testid="text-vs-call-locked">Your call for today is locked in.</p>}
        </div>
        <div className="enter enter-4 vs-actions">
          <button type="button" className="btn btn-primary vs-ring" onClick={onRing} data-testid="button-ring">Ring the bell</button>
          <button type="button" className="btn btn-ghost vs-change" onClick={onChange} data-testid="button-change">Change fighters</button>
        </div>
      </div>
    </div>
  );
}
