/** Dev-only rig lab at /lab: the owner's judging bench. Never part of a production build (see App.tsx). */
import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { ringCall } from "@/lib/announcer";
import { actionTag, ENVIRONMENTS, MODE_COPY, MODES, TERRAINS, type Env, type Mode } from "@/lib/arena";
import { AnimalFigure } from "../animal-figure";
import { CallBanner } from "../call-banner";
import { EdgeMeter } from "../edge-meter";
import { buildBout, soloBout } from "./bout";
import { ACTIONS, getClip } from "./clips";
import { labFight, massOf, SPECIES_LIST as SPECIES } from "./lab-bout";
import { createPlayhead, type Playhead, type Snapshot } from "./playhead";
import { samplePose } from "./pose";
import { RigFigure } from "./rig-figure";
import { RigStage } from "./rig-stage";
import type { ActionName, Move, Side, Species } from "./types";

type Solo = Extract<ActionName, Move>;
const SOLO_ACTIONS = ACTIONS.filter((a): a is Solo => !["hit", "grappled", "threat", "flee"].includes(a));
const WEAPON: Record<Species, string> = { Lion: "bite", "Saltwater crocodile": "bite", "African bush elephant": "tusks", Orca: "bite", Gorilla: "knuckles", "Great white shark": "bite", Tiger: "bite", "Grizzly bear": "swipe", "Polar bear": "swipe", Rhinoceros: "horn", Hippopotamus: "jaws", "Komodo dragon": "bite" };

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

/** Re-renders only when the picked part of the playhead's reading changes. */
function usePlayhead<T>(playhead: Playhead, select: (s: Snapshot) => T): T {
  return useSyncExternalStore(playhead.subscribe, () => select(playhead.read()));
}

/** The scrub bar follows the playhead through the DOM, so a tick renders nothing. */
function Scrub({ playhead }: { playhead: Playhead }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Another cleanup can emit after React has detached the input, hence the guard.
    const show = ({ ms }: { ms: number }) => { if (input.current) input.current.value = String(ms); };
    show(playhead.read());
    return playhead.subscribe(show);
  }, [playhead]);
  return (
    <input ref={input} type="range" aria-label="Scrub" data-testid="scrub" min={0} max={playhead.total} step={1} defaultValue={0}
      // Read the value first: pausing reports the old time, which puts the bar back.
      onChange={(e) => { const to = Number(e.target.value); playhead.pause(); playhead.seek(to); }} />
  );
}

/** Narration, meter and ring call, all read from the playhead the stage reads. */
function Story({ playhead, fight, red, blue, env, reduced }: {
  playhead: Playhead; fight: ReturnType<typeof labFight>; red: Species; blue: Species; env: Env; reduced: boolean;
}) {
  const index = usePlayhead(playhead, (s) => s.beat);
  const done = usePlayhead(playhead, (s) => s.done);
  const { beats, result } = fight;
  const beat = beats[index];
  if (!beat) return <p className="rl-note" data-testid="no-narration">No play-by-play: the engine gave no favoured or even verdict here.</p>;
  const call = ringCall({
    red, blue, environment: env, beats, factors: result.advantage_score !== null ? result.factors : [],
    outcome: result.outcome, beatIndex: index,
  });
  return (
    <>
      <CallBanner call={call} reducedMotion={reduced} />
      <EdgeMeter result={result} red={red} blue={blue} env={env} beatCount={beats.length} beatIndex={index} reducedMotion={reduced} />
      <section className="rl-card rl-story" aria-live="polite">
        <div className="rl-meta"><span data-testid="text-progress">Beat {index + 1} of {beats.length}</span><span>{actionTag(beat.action)}</span></div>
        <p data-testid="text-beat">{beat.text}</p>
        {done && <p className="rl-verdict" data-testid="verdict">
          {result.outcome.kind === "favored" ? `The engine favours the ${result.outcome.animal}.` : "Even matchup."}
        </p>}
      </section>
    </>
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

type Show = { move: Solo | "full"; side: Side | null; run: number; autoplay: boolean };

export default function RigLab() {
  const query = new URLSearchParams(window.location.search);
  const fromQuery = <T extends string>(key: string, options: readonly T[], fallback: T) => options.find((o) => o === query.get(key)) ?? fallback;
  const [red, setRed] = useState<Species>(() => fromQuery("red", SPECIES, "Lion"));
  const [blue, setBlue] = useState<Species>(() => fromQuery("blue", SPECIES, "Saltwater crocodile"));
  const [env, setEnv] = useState<Env>(() => fromQuery("env", ENVIRONMENTS, "land"));
  const [mode, setMode] = useState<Mode>(() => fromQuery("mode", MODES, "forced_fight"));
  const [actor, setActor] = useState<Side | null>("red");
  const [show, setShow] = useState<Show>({ move: "full", side: "red", run: 0, autoplay: false });
  const system = useReducedMotion();
  const [override, setOverride] = useState<boolean | null>(null);
  const reduced = override ?? system;
  const [speed, setSpeed] = useState(1);

  const fight = useMemo(() => labFight(red, blue, env, mode), [red, blue, env, mode]);
  const bout = useMemo(() => (show.move === "full"
    ? buildBout({ beats: fight.beats, outcome: fight.result.outcome, mode, environment: env, red, blue })
    : soloBout(show.move, show.side, TERRAINS[env].floor)), [show, fight, mode, env, red, blue]);
  // A new bout gets a new clock; resizing, rotating and reduced motion all keep it.
  const playhead = useMemo(() => createPlayhead(bout.segments.length), [bout]);
  useEffect(() => playhead.setSpeed(speed), [playhead, speed]);
  useEffect(() => {
    if (show.autoplay) playhead.restart();
    return () => playhead.pause();
  }, [show, playhead]);
  const playing = usePlayhead(playhead, (s) => s.playing);
  const view = query.get("view");

  const play = (move: Show["move"]) => setShow((s) => ({ move, side: actor, run: s.run + 1, autoplay: true }));
  const rest = () => setShow((s) => ({ ...s, move: "full", autoplay: false }));
  function picker<T extends string>(id: string, label: string, value: T, options: readonly T[], set: (v: T) => void, name: (v: T) => string = (v) => v) {
    return (
      <label className={`rl-pick rl-${id}`}>
        <span>{label}</span>
        <select value={value} data-testid={`pick-${id}`} onChange={(e) => { set(e.target.value as T); rest(); }}>
          {options.map((o) => <option key={o} value={o}>{name(o)}</option>)}
        </select>
      </label>
    );
  }

  if (view === "sheet") return <main className="rl-page">{SPECIES.map((s) => <PoseSheet key={s} species={s} />)}</main>;
  if (view === "compare") return <main className="rl-page"><Compare /></main>;

  return (
    <main className="rl-page">
      <header className="rl-head">
        <h1>Rig lab</h1>
        <p>Prototype, not wired into the live bout. <a href="?view=sheet">Pose sheets</a> · <a href="?view=compare">Current vs new</a></p>
      </header>
      <div className="rl-picks">
        {picker<Species>("red", "red corner", red, SPECIES, setRed)}
        {picker<Species>("blue", "blue corner", blue, SPECIES, setBlue)}
      </div>
      <div className="rl-picks">
        {picker<Env>("env", "floor", env, ENVIRONMENTS, setEnv, (e) => TERRAINS[e].name)}
        {picker<Mode>("mode", "rules", mode, MODES, setMode, (m) => MODE_COPY[m].label)}
      </div>

      <RigStage red={{ name: red, mass_kg: massOf(red) }} blue={{ name: blue, mass_kg: massOf(blue) }}
        bout={bout} playhead={playhead} reducedMotion={reduced} />

      <div className="rl-controls">
        <button type="button" className="rl-main" data-testid="play-full" onClick={() => play("full")}>Full bout</button>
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

      {show.move === "full" && <Story playhead={playhead} fight={fight} red={red} blue={blue} env={env} reduced={reduced} />}

      <div className="rl-controls">
        <div className="rl-roles" role="group" aria-label="Actor">
          {(["red", "blue"] as const).map((s) => (
            <button key={s} type="button" className={`rl-role rl-${s}`} aria-pressed={actor === s} data-testid={`actor-${s}`} onClick={() => setActor(s)}>
              {s === "red" ? red : blue} acts
            </button>
          ))}
          <button type="button" className="rl-role" aria-pressed={actor === null} data-testid="actor-neither" onClick={() => setActor(null)}>Neither acts</button>
        </div>
        {SOLO_ACTIONS.map((a) => (
          <button key={a} type="button" data-testid={`play-${a}`} aria-pressed={show.move === a} onClick={() => play(a)}>{a}</button>
        ))}
      </div>

      <Compare />
    </main>
  );
}
