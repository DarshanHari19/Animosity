import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Megaphone, MegaphoneOff, Pause, Play, RotateCcw } from "lucide-react";
import type { Animal, Beat, FightResponse } from "@workspace/api-client-react";
import { ArcadeBand } from "./arcade-band";
import { FactLine } from "./fact-line";
import { EdgeMeter } from "./edge-meter";
import { CallBanner } from "./call-banner";
import { ringCall } from "@/lib/announcer";
import { readAnnouncerMuted, writeAnnouncerMuted } from "@/lib/announcer-storage";
import { TurnIndicator } from "./turn-indicator";
import { buildBout } from "./rig/bout";
import { claimBout, LazyRigStage } from "./rig/lazy-stage";
import { createPlayhead, type Playhead, type Snapshot } from "./rig/playhead";
import type { Species } from "./rig/types";
import { actionLine, actionTag, MODE_COPY, NARRATION_REASON, TERRAINS, type Selection } from "@/lib/arena";

// The beat and hold timing is the clock's (rig/clock.ts): four 750 ms phases a beat, then a 1.5 s hold before the verdict.
export { BEAT_MS, HOLD_MS, PHASE_MS } from "./rig/clock";

/** What the page reads from the clock, one piece at a time, so that a frame renders nothing unless this piece moved. */
function useClock<T>(head: Playhead | null, pick: (s: Snapshot) => T, idle: T): T {
  const subscribe = useCallback((notify: () => void) => (head ? head.subscribe(notify) : () => {}), [head]);
  return useSyncExternalStore(subscribe, () => (head ? pick(head.read()) : idle));
}

/** The arena's place while there is nothing to draw: the same size as the stage, so nothing moves when it arrives. */
function StageShell({ red, blue, busy }: { red: string; blue: string; busy: boolean }) {
  return (
    <div className="stage stage-shell" data-testid="stage-loading" aria-busy={busy || undefined}>
      <p><span className="red">{red}</span> against <span className="blue">{blue}</span></p>
    </div>
  );
}

/**
 * What shows if the stage can't be fetched: the two names, the last action and the hold, so the bout still plays to its verdict.
 * Only the names are the picture (`role="img"`); the banner is outside it, so that nothing is flattened into its label. The hold
 * is announced by the one status region of the bout (see `BoutStage`), so what shows here is for the eye.
 */
function StageStill({ red, blue, beat, holding, label }: { red: string; blue: string; beat: Beat | null; holding: boolean; label: string }) {
  return (
    <div className="stage stage-shell" data-testid="stage-fallback">
      {beat && <div className="banner" data-testid="stage-banner">
        <span data-testid="text-action-banner">{actionLine(beat)}</span>
        {holding && <span className="banner-sub" aria-hidden="true" data-testid="text-verdict-hold">The verdict is in</span>}
      </div>}
      <p role="img" aria-label={label}><span className="red">{red}</span> against <span className="blue">{blue}</span></p>
    </div>
  );
}

export function BoutStage({ sel, red, blue, response, error, onRetry, reducedMotion, onVerdict, onChange }: {
  sel: Selection; red: Animal; blue: Animal; response: FightResponse | null; error: string | null;
  onRetry: () => void; reducedMotion: boolean; onVerdict: () => void; onChange: () => void;
}) {
  const beats = response?.beats ?? [];
  const [showFacts, setShowFacts] = useState(false);
  const [muted, setMuted] = useState(readAnnouncerMuted);
  const onVerdictRef = useRef(onVerdict);
  onVerdictRef.current = onVerdict;
  const last = beats.length - 1;

  // Fetch the two animals and the stage now, while the fight is still being scored (the VS screen has usually asked already: this joins
  // that load). It is held only until there is a bout to show: from then on the stage holds its own claim, and when the stage gives up
  // that claim goes with it, so a load that comes late is wanted by nobody.
  const floor = TERRAINS[sel.environment].floor;
  // Only while the fight is genuinely being scored: a response that came back without a story, or a request that failed, never shows the
  // stage, and so has nothing to prepare it for.
  const scoring = !response && !error;
  useEffect(() => {
    if (!scoring) return;
    const claim = claimBout([red.name as Species, blue.name as Species], floor);
    claim.ready.catch(() => {});
    return claim.release;
  }, [red.name, blue.name, floor, scoring]);

  const bout = useMemo(() => (response && beats.length > 0
    ? buildBout({ beats, outcome: response.result.outcome, mode: sel.mode, environment: sel.environment, red: red.name, blue: blue.name })
    : null), [response, beats, sel.mode, sel.environment, red.name, blue.name]);
  // One clock for the bout, with one owner. Whatever ends it (the last hold, a skip, leaving) goes through `deliver`, which
  // gives the verdict once for the run and never for a clock that has been replaced or left behind; only a real replay opens it again.
  const owner = useMemo(() => {
    if (!bout) return null;
    const own = { active: true, delivered: false, playhead: null as unknown as Playhead };
    own.playhead = createPlayhead(beats.length, { onDone: () => deliver(own) });
    return own;
    function deliver(o: typeof own) {
      if (!o.active || o.delivered) return;
      o.delivered = true;
      onVerdictRef.current();
    }
  }, [bout, beats.length]);
  const playhead = owner?.playhead ?? null;
  useEffect(() => {
    if (!owner) return;
    owner.active = true;
    return () => { owner.active = false; owner.playhead.pause(); };
  }, [owner]);

  // The clock starts when the stage has painted its first frame (or can't come), never on mount: a bout that started
  // before the picture would be a beat ahead of it. A visitor who pauses meanwhile keeps it paused.
  const [run, setRun] = useState({ head: null as Playhead | null, ready: false, held: false });
  const mine = run.head === playhead ? run : { head: playhead, ready: false, held: false };
  const runRef = useRef(mine);
  runRef.current = mine;
  // A report of readiness counts only from the clock it was made for, and only while that clock is the live one and has not given its verdict.
  const begin = () => {
    const now = runRef.current;
    if (!owner || !owner.active || owner.delivered || now.head !== owner.playhead || now.ready) return;
    setRun({ ...now, ready: true });
    if (!now.held) owner.playhead.play();
  };

  const index = useClock(playhead, (s) => s.beat, 0);
  const phase = useClock(playhead, (s) => s.phase, "approach");
  const running = useClock(playhead, (s) => s.playing, false);
  const holding = phase === "hold";
  // Before the first frame the controls already show Pause: the bout is about to play.
  const playing = mine.ready ? running : !mine.held;

  const toggle = () => {
    if (!playhead) return;
    if (!mine.ready) setRun({ ...mine, held: !mine.held });
    else if (running) playhead.pause();
    else playhead.play();
  };
  const replay = () => {
    if (!playhead || !owner) return;
    owner.delivered = false;
    if (mine.ready) return playhead.restart();
    setRun({ ...mine, held: false });
    playhead.seek(0);
  };
  const finish = () => {
    if (!owner) return onVerdict();
    owner.playhead.pause();
    if (owner.delivered) return;
    owner.delivered = true;
    onVerdict();
  };

  const beat = beats[index] ?? null;
  const unavailable = response?.narration_status === "unavailable";
  // The call follows the same gate as the meter and uses the same factors it shows (none when unscored).
  const calling = !!response && beats.length > 0 && !unavailable;
  const call = calling && !muted
    ? ringCall({ red: red.name, blue: blue.name, environment: sel.environment, beats,
      factors: response.result.advantage_score !== null ? response.result.factors : [], outcome: response.result.outcome, beatIndex: index })
    : null;
  // In a mirror match the narration names the species only, so neither corner's color is used.
  const picture = `${red.name} and ${blue.name} on the ${TERRAINS[sel.environment].name} floor`;
  const actorClass = red.name === blue.name ? "muted" : beat?.animal === red.name ? "red" : beat?.animal === blue.name ? "blue" : "muted";

  return (
    <div className="page" data-testid="stage-bout">
      <ArcadeBand height={90} />
      <div className="wrap" style={{ gap: 24, paddingTop: 28 }}>
        <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <h1 className="display" style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase" }} data-testid="text-bout-title">
              <span className="red">{red.name}</span><span className="dim" style={{ fontSize: 18, textTransform: "none" }}> vs </span><span className="blue">{blue.name}</span>
            </h1>
            <div className="muted" style={{ fontSize: 14 }}>{TERRAINS[sel.environment].name} · {MODE_COPY[sel.mode].rules}</div>
            <button type="button" className="btn-link standalone-only" style={{ alignSelf: "flex-start", minHeight: 44, alignItems: "center" }} onClick={onChange} data-testid="button-leave-bout">Change fighters</button>
          </div>
          {beats.length > 0 && <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div aria-hidden="true" style={{ display: "flex", gap: 8 }}>
              {beats.map((_, k) => (
                <div key={k} style={{
                  width: 12, height: 12, borderRadius: "50%",
                  background: k === index ? "var(--bronze)" : k < index ? "#8A7357" : "var(--line)",
                  boxShadow: k === index ? "0 0 0 3px #4A3B30" : undefined,
                }} />
              ))}
            </div>
            <div className="muted" style={{ fontSize: 14, fontWeight: 600 }} data-testid="text-progress">Beat {index + 1} of {beats.length}</div>
          </div>}
        </header>

        <TurnIndicator beat={beat} red={red.name} blue={blue.name} />
        {calling && <CallBanner call={call} reducedMotion={reducedMotion} />}
        {/* One status region for the whole bout, always there, so that a change of its text is what is announced. */}
        <div className="sr-only-x" role="status" data-testid="stage-status">{holding ? "The verdict is in" : ""}</div>
        <div className={`stage-frame${reducedMotion ? " reduced-motion" : ""}${playing ? "" : " paused"}`} data-testid="arena-stage"
          data-floor={TERRAINS[sel.environment].floor} data-phase={phase}
          data-clock={mine.ready ? (running ? "running" : "paused") : "waiting"}>
          {bout && playhead
            ? <LazyRigStage red={{ name: red.name as Species, mass_kg: red.mass_kg }} blue={{ name: blue.name as Species, mass_kg: blue.mass_kg }}
                bout={bout} playhead={playhead} reducedMotion={reducedMotion} label={picture} onReady={begin} onError={begin}
                fallback={<StageShell red={red.name} blue={blue.name} busy />} still={<StageStill red={red.name} blue={blue.name} beat={beat} holding={holding} label={picture} />} />
            : <StageShell red={red.name} blue={blue.name} busy={!error && !response} />}
        </div>
        {response && beats.length > 0 && !unavailable && (
          <EdgeMeter result={response.result} red={red.name} blue={blue.name} env={sel.environment}
            beatCount={beats.length} beatIndex={index} reducedMotion={reducedMotion} />
        )}

        <section aria-live="polite" className="panel" data-testid="panel-beat"
          style={{ display: "flex", flexDirection: "column", gap: 14, padding: 24, borderColor: "var(--line)" }}>
          {error ? <div role="alert" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 }} data-testid="status-fight-error">
            <span>Fight failed: {error}</span>
            <button type="button" className="btn btn-ghost" style={{ minHeight: 44 }} onClick={onRetry} data-testid="button-retry-fight">Try again</button>
          </div> : !response ? <div data-testid="status-fight-pending" aria-busy="true" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <span className="muted">The officials are scoring the bout...</span>
            <div className="skeleton" style={{ height: 22, width: "80%" }} />
            <div className="skeleton" style={{ height: 22, width: "55%" }} />
          </div> : unavailable || !beat ? <div data-testid="text-narration-unavailable" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="tag" style={{ alignSelf: "flex-start" }}>Narration unavailable</span>
            <p style={{ margin: 0, fontSize: 20, lineHeight: 1.45 }}>
              No play-by-play for this bout{response.narration_reason ? `: ${NARRATION_REASON[response.narration_reason] ?? "narration failed"}` : ""}.
            </p>
            <p className="muted" style={{ margin: 0, fontSize: 15 }}>The verdict still comes straight from the engine's scored factors.</p>
          </div> : <>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <span className="tag" data-testid="text-beat-action">{actionTag(beat.action)}</span>
              <span className={actorClass} style={{ fontSize: 14, fontWeight: 600 }} data-testid="text-beat-actor">{beat.animal ?? "No winner"}</span>
            </div>
            <p key={index} className="pop" style={{ margin: 0, fontSize: "clamp(18px, 2.4vw, 22px)", lineHeight: 1.45 }} data-testid="text-beat">{beat.text}</p>
            <div>
              <button type="button" className="btn-link" aria-expanded={showFacts} onClick={() => setShowFacts(!showFacts)} data-testid="button-toggle-facts">
                {showFacts ? "Hide facts" : "Show facts"}
              </button>
            </div>
            {showFacts && <ul style={{ margin: 0, padding: "0 0 0 18px", display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }} className="muted" data-testid="list-facts">
              {beat.facts_used.map((f, i) => <li key={i}><FactLine fact={f} /></li>)}
            </ul>}
          </>}
        </section>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, minWidth: 0, maxWidth: "100%" }}>
            {beats.length > 0 && <>
              <button type="button" className="icon-btn" aria-label="Previous moment" disabled={index === 0}
                onClick={() => playhead?.step(-1)} data-testid="button-prev"><ChevronLeft size={22} aria-hidden="true" /></button>
              <button type="button" className="icon-btn icon-btn-main" aria-label={playing ? "Pause" : "Play"}
                onClick={toggle} data-testid="button-play-pause">
                {playing ? <Pause size={22} aria-hidden="true" /> : <Play size={22} aria-hidden="true" />}
              </button>
              <button type="button" className="icon-btn" aria-label="Next moment" disabled={index >= last}
                onClick={() => playhead?.step(1)} data-testid="button-next"><ChevronRight size={22} aria-hidden="true" /></button>
              <button type="button" className="icon-btn" aria-label="Announcer calls" aria-pressed={!muted}
                onClick={() => { writeAnnouncerMuted(!muted); setMuted(!muted); }} data-testid="button-announcer">
                {muted ? <MegaphoneOff size={20} aria-hidden="true" /> : <Megaphone size={20} aria-hidden="true" />}
              </button>
              <button type="button" className="icon-btn" aria-label="Replay"
                onClick={replay} data-testid="button-replay"><RotateCcw size={20} aria-hidden="true" /></button>
            </>}
            {response && ((beats.length > 0 && !playing && index === last) || beats.length === 0) && (
              <button type="button" className="btn btn-primary pop bout-verdict" style={{ minHeight: 50, fontSize: 17 }} onClick={finish} data-testid="button-see-verdict">See the verdict</button>
            )}
          </div>
          {response && beats.length > 0 && (
            <button type="button" className="btn-link" onClick={finish} data-testid="button-skip">Skip to the verdict</button>
          )}
        </div>
      </div>
    </div>
  );
}
