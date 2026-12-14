/** Dev-only rig lab at /lab: the owner's judging bench. Never part of a production build (see App.tsx). */
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { AnimalFigure } from "../animal-figure";
import { soloBout } from "./bout";
import { ACTIONS, getClip } from "./clips";
import { samplePose } from "./pose";
import { RigFigure } from "./rig-figure";
import { createPlayhead, type Playhead } from "./playhead";
import { RigStage } from "./rig-stage";
import { SPECIES } from "./rigs";
import { FULL_BOUT, soloSegments, type SegmentSpec } from "./timeline";
import type { ActionName, Side, Species } from "./types";

type Solo = SegmentSpec["action"];
const SOLO_ACTIONS = ACTIONS.filter((a): a is Extract<ActionName, Solo> => !["hit", "grappled", "threat", "flee"].includes(a));
const WEAPON: Record<Species, string> = { Lion: "bite", "Saltwater crocodile": "bite", "African bush elephant": "tusks" };

/** The frame that says what an action is: the wind-up, the contact, the held end, or the top of the jump. */
function keyTime(species: Species, action: ActionName): number {
  const clip = getClip(species, action);
  if (action === "dodge") return 420;
  if (action === "approach" || action === "retreat") return 450;
  if (action === "bite") return clip.keys[1]!.t;
  if (action === "finish" || action === "knockdown") return clip.duration;
  return clip.contact.t;
}

function PoseSheet({ species }: { species: Species }) {
  return (
    <section className="rl-card" data-testid={`sheet-${species}`}>
      <h2>{species}</h2>
      <div className="rl-sheet">
        {(["neutral", ...SOLO_ACTIONS] as const).map((action) => (
          <figure key={action}>
            <RigFigure species={species} viewBox="-42 -38 312 186"
              pose={action === "neutral" ? undefined : samplePose(getClip(species, action), keyTime(species, action))} />
            <figcaption>{action}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

const MASS: Record<Species, number> = { Lion: 188, "Saltwater crocodile": 408, "African bush elephant": 6000 };

/** The scrub bar follows the playhead through the DOM, so a tick renders nothing. */
function Scrub({ playhead }: { playhead: Playhead }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const show = ({ ms }: { ms: number }) => { input.current!.value = String(ms); };
    show(playhead.read());
    return playhead.subscribe(show);
  }, [playhead]);
  return (
    <input ref={input} type="range" aria-label="Scrub" data-testid="scrub" min={0} max={playhead.total} step={1} defaultValue={0}
      onChange={(e) => { playhead.pause(); playhead.seek(Number(e.target.value)); }} />
  );
}

const Compare = memo(function Compare() {
  return (
    <section className="rl-card">
      <h2>Current vs new</h2>
      {SPECIES.map((species) => (
        <div key={species} className="rl-compare" data-testid={`compare-${species}`}>
          <figure><AnimalFigure animal={{ name: species, primary_weapon: WEAPON[species] as never }} /><figcaption>current {species}</figcaption></figure>
          <figure><RigFigure species={species} /><figcaption>new {species}</figcaption></figure>
        </div>
      ))}
    </section>
  );
});

export default function RigLab() {
  const query = new URLSearchParams(window.location.search);
  const pick = (key: string, fallback: Species) => SPECIES.find((s) => s === query.get(key)) ?? fallback;
  const [red, setRed] = useState<Species>(() => pick("red", "Lion"));
  const [blue, setBlue] = useState<Species>(() => pick("blue", "Saltwater crocodile"));
  const [actor, setActor] = useState<Side>("red");
  const [bout, setBout] = useState<{ segments: readonly SegmentSpec[]; name: string; run: number; autoplay: boolean }>(
    { segments: soloSegments("charge", "red"), name: "charge", run: 0, autoplay: false });
  const system = useReducedMotion();
  const [override, setOverride] = useState<boolean | null>(null);
  const reduced = override ?? system;
  const [speed, setSpeed] = useState(1);
  // A new bout gets a new clock; resizing, rotating and reduced motion all keep it.
  const playhead = useMemo(() => createPlayhead(bout.segments.length), [bout]);
  const stageBout = useMemo(() => ({ ...soloBout("approach", "red"), segments: bout.segments }), [bout]);
  useEffect(() => playhead.setSpeed(speed), [playhead, speed]);
  useEffect(() => {
    if (bout.autoplay) playhead.restart();
    return () => playhead.pause();
  }, [bout, playhead]);
  const playing = useSyncExternalStore(playhead.subscribe, () => playhead.read().playing);
  const view = query.get("view");

  const play = (name: Solo | "full bout", side: Side = actor) => setBout((b) => ({
    name, run: b.run + 1, autoplay: true, segments: name === "full bout" ? FULL_BOUT : soloSegments(name, side),
  }));
  const selector = (side: Side, value: Species, set: (s: Species) => void) => (
    <label className={`rl-pick rl-${side}`}>
      <span>{side} corner</span>
      <select value={value} data-testid={`pick-${side}`} onChange={(e) => { set(e.target.value as Species); setBout((b) => ({ ...b, autoplay: false })); }}>
        {SPECIES.map((s) => <option key={s}>{s}</option>)}
      </select>
    </label>
  );

  if (view === "sheet") return <main className="rl-page">{SPECIES.map((s) => <PoseSheet key={s} species={s} />)}</main>;
  if (view === "compare") return <main className="rl-page"><Compare /></main>;

  return (
    <main className="rl-page">
      <header className="rl-head">
        <h1>Rig lab</h1>
        <p>Prototype, not wired into the live bout. <a href="?view=sheet">Pose sheets</a> · <a href="?view=compare">Current vs new</a></p>
      </header>
      <div className="rl-picks">
        {selector("red", red, setRed)}
        {selector("blue", blue, setBlue)}
      </div>

      <RigStage red={{ name: red, mass_kg: MASS[red] }} blue={{ name: blue, mass_kg: MASS[blue] }}
        bout={stageBout} playhead={playhead} reducedMotion={reduced} />

      <div className="rl-controls">
        <button type="button" className="rl-main" data-testid="play-full" onClick={() => play("full bout")}>Full bout</button>
        <button type="button" data-testid="step-back" aria-label="Previous beat" onClick={() => playhead.step(-1)}>‹</button>
        <button type="button" data-testid="toggle-play" onClick={() => (playing ? playhead.pause() : playhead.play())}>{playing ? "Pause" : "Play"}</button>
        <button type="button" data-testid="step-forward" aria-label="Next beat" onClick={() => playhead.step(1)}>›</button>
        <button type="button" data-testid="restart" onClick={() => playhead.restart()}>Restart</button>
        <Scrub playhead={playhead} />
        <select aria-label="Speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
          {[1, 0.5, 0.25].map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
        <label className="rl-check"><input type="checkbox" data-testid="reduced" checked={reduced} onChange={(e) => setOverride(e.target.checked)} /> Reduced motion</label>
      </div>

      <div className="rl-controls">
        <div className="rl-roles" role="group" aria-label="Actor">
          {(["red", "blue"] as const).map((s) => (
            <button key={s} type="button" className={`rl-role rl-${s}`} aria-pressed={actor === s} data-testid={`actor-${s}`} onClick={() => setActor(s)}>
              {s === "red" ? red : blue} acts
            </button>
          ))}
        </div>
        {SOLO_ACTIONS.map((a) => (
          <button key={a} type="button" data-testid={`play-${a}`} aria-pressed={bout.name === a} onClick={() => play(a)}>{a}</button>
        ))}
      </div>

      <Compare />
    </main>
  );
}
