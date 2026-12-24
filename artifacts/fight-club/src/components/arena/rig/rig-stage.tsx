/**
 * The playable arena. It owns no clock: on each playhead reading it asks the pure timeline for a frame and
 * writes it to the SVG. React only re-renders when the stage size, the fighters or the beat change.
 */
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { actionLine } from "@/lib/arena";
import type { HitMark } from "@/lib/hit-marks";
import { ArenaBackdrop } from "./arena-backdrop";
import { marksAt, type Bout } from "./bout";
import type { Playhead, Snapshot } from "./playhead";
import { apply } from "./pose";
import { matrixAttr, paintRig, pointsAttr, RigArt, show, write } from "./rig-art";
import { RIGS } from "./rigs/registry";
import { fighterMatrices, layoutScene, toStage, type Fighter, type Scene } from "./scene";
import { buildTimeline, frameAt, heldFrame, idleFrame, preparedBeats, preparing, type Frame, type Segment } from "./timeline";
import type { Side, Species } from "./types";
import "./rig.css";

const SIDES: Side[] = ["red", "blue"];
const FALLBACK_SIZE = { width: 358, height: 340 };
const DASHES = 16, DUST = 48, STARS = 3;
/** How long one stretch of preparation may hold the main thread: under 50 ms even at four times slower. */
const SLICE_MS = 8;

const points = (p: [number, number][]) => pointsAttr(p);

/** The elements a tick writes to, found once per drawing. */
type Nodes = {
  scene: Element;
  figure: Record<Side, Element>;
  shadow: Record<Side, Element>;
  marks: Record<Side, Element[]>;
  burst: Element; core: Element; accent: Element;
  dash: Element[]; dust: Element[]; star: Element[];
};

function collectNodes(svg: Element): Nodes {
  const one = (selector: string) => svg.querySelector(selector)!;
  const all = (selector: string) => [...svg.querySelectorAll(selector)];
  const sides = <T,>(of: (side: Side) => T) => ({ red: of("red"), blue: of("blue") });
  return {
    scene: one('[data-testid="rig-scene"]'),
    figure: sides((side) => one(`[data-side="${side}"]`)),
    shadow: sides((side) => one(`[data-shadow="${side}"]`)),
    marks: sides((side) => all(`[data-side="${side}"] [data-mark]`)),
    burst: one('[data-fx="burst"]'), core: one('[data-fx="burst-core"]'), accent: one('[data-fx="accent"]'),
    dash: all('[data-fx="dash"]'), dust: all('[data-fx="dust"]'), star: all('[data-fx="star"]'),
  };
}

function paintFighter(nodes: Nodes, scene: Scene, side: Side, fighter: Fighter) {
  const p = scene[side];
  const rig = RIGS[p.species];
  const m = fighterMatrices(scene, side, fighter);
  const [x, y] = toStage(p, [0, 0], fighter.dx, fighter.dy);
  const fig = nodes.figure[side];
  write(fig, "transform", matrixAttr([p.dir * p.scale, 0, 0, p.scale, x, y]));
  paintRig(fig, rig, m, fighter.pose.eyes);
  // The contact shadow follows the body and shrinks as it leaves the ground.
  const [cx] = toStage(p, apply(m.body!, rig.joints[0]!.pivot), fighter.dx);
  const air = Math.max(0, 1 - fighter.pose.root.lift / 90);
  const shadow = nodes.shadow[side];
  write(shadow, "cx", cx.toFixed(1));
  write(shadow, "rx", (p.extent[0] * p.scale * 0.42 * (0.55 + 0.45 * air)).toFixed(1));
  write(shadow, "opacity", (0.42 * air).toFixed(2));
}

const star = (x: number, y: number, r: number): [number, number][] => Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5;
  const reach = i % 2 ? r * 0.45 : r;
  return [x + Math.cos(a) * reach, y + Math.sin(a) * reach];
});

function paint(nodes: Nodes, scene: Scene, frame: Frame) {
  for (const side of SIDES) paintFighter(nodes, scene, side, frame.fighters[side]);
  // The one a hold puts in front is painted after the other; otherwise blue is, as ever.
  const [back, front] = frame.front === "red" ? (["blue", "red"] as const) : (["red", "blue"] as const);
  if (nodes.figure[back].nextElementSibling !== nodes.figure[front]) nodes.figure[back].after(nodes.figure[front]);
  const { fx } = frame;

  write(nodes.scene, "transform", `translate(${Math.round(fx.shake.x * 100) / 100} ${Math.round(fx.shake.y * 100) / 100})`);

  const fade = fx.burst ? Math.min(1, (260 - fx.burst.age) / 110) : 0;
  for (const [el, pts] of [[nodes.burst, fx.burst?.points], [nodes.core, fx.burst?.inner]] as const) {
    write(el, "points", pts ? points(pts) : "");
    write(el, "opacity", fade.toFixed(2));
  }
  // The single accent: a cream slash along the striking edge.
  const a = fx.accent;
  write(nodes.accent, "points", a ? points(a.dir === 0
    // Upright and even, for a strike that came from neither corner.
    ? [[a.x, a.y - a.r * 1.35], [a.x + a.r * 0.3, a.y + a.r * 0.05], [a.x, a.y + a.r * 1.2], [a.x - a.r * 0.3, a.y + a.r * 0.05]]
    : [
      [a.x - a.dir * a.r * 0.5, a.y - a.r * 1.35], [a.x + a.dir * a.r * 0.18, a.y - a.r * 0.1],
      [a.x + a.dir * a.r * 0.45, a.y + a.r * 1.2], [a.x - a.dir * a.r * 0.14, a.y + a.r * 0.08],
    ]) : "");

  nodes.dash.forEach((el, i) => {
    const d = fx.dashes[i];
    // A tapered wedge: thick at the mover, a point at the tail.
    write(el, "points", d ? points([[d.x1, d.y1 - d.width / 2], [d.x1, d.y1 + d.width / 2], [d.x2, d.y2]]) : "");
    write(el, "opacity", d ? d.opacity.toFixed(2) : "0");
  });
  nodes.dust.forEach((el, i) => {
    const d = fx.dust[i];
    write(el, "points", d ? points(Array.from({ length: 6 }, (_, k) => {
      const t = (k * Math.PI) / 3 + i;
      return [d.x + Math.cos(t) * d.r, d.y + Math.sin(t) * d.r * 0.8] as [number, number];
    })) : "");
    write(el, "opacity", d ? d.opacity.toFixed(2) : "0");
  });
  nodes.star.forEach((el, i) => {
    const s = fx.stars[i];
    write(el, "points", s ? points(star(s.x, s.y, s.r)) : "");
  });
}

const Fighters = memo(function Fighters({ scene }: { scene: Scene }) {
  return <>
    {SIDES.map((side) => <ellipse key={side} data-shadow={side} cy={scene.groundY + 2} ry="5" fill="#140B06" display={scene.waterY === null ? undefined : "none"} />)}
    {SIDES.map((side) => (
      <g key={`${side}:${scene[side].species}`} data-side={side}><RigArt rig={RIGS[scene[side].species]} marks /></g>
    ))}
  </>;
});

/** The water itself: a flat tint over everything below the surface, with a broken highlight along it. */
const Water = memo(function Water({ scene }: { scene: Scene }) {
  const { width, height, waterY, terrain } = scene;
  if (waterY === null) return null;
  const deep = terrain === "ocean";
  const ripples = Array.from({ length: Math.ceil(width / 46) + 1 }, (_, i) => i * 46 - 12);
  return (
    <g data-testid="rig-water" data-surface={waterY}>
      <rect x={-20} y={waterY} width={width + 40} height={height - waterY + 20} fill={deep ? "#1A5A86" : "#2C7390"} opacity={0.52} />
      <rect x={-20} y={waterY} width={width + 40} height={2} fill="#A9DDF2" opacity="0.75" />
      {ripples.map((x, i) => (
        <polygon key={x} points={`${x},${waterY + 1} ${x + 12},${waterY - 2.5} ${x + 26},${waterY + 1} ${x + 13},${waterY + 3}`} fill="#D8F1FB" opacity={i % 2 ? 0.55 : 0.85} />
      ))}
      {ripples.map((x, i) => (
        <rect key={x} x={x + (i % 3) * 14} y={waterY + 14 + ((i * 29) % Math.max(20, height - waterY - 24))} width={22} height={2} fill="#A9DDF2" opacity="0.3" />
      ))}
    </g>
  );
});

const Effects = memo(function Effects({ wet }: { wet: boolean }) {
  const pool = (n: number, name: string, props: object) =>
    Array.from({ length: n }, (_, i) => <polygon key={i} data-fx={name} points="" {...props} />);
  return (
    <g>
      {pool(DUST, "dust", { fill: wet ? "#E4F5FD" : "#EBCB92", stroke: wet ? "#4F93B8" : "#8A6236", strokeWidth: 1 })}
      {pool(DASHES, "dash", { fill: "#FFF0CC" })}
      {pool(1, "burst", { fill: "#FFB01F", stroke: "#1B0F08", strokeWidth: 2.5, strokeLinejoin: "miter" })}
      {pool(1, "burst-core", { fill: "#FFF6D2" })}
      {pool(1, "accent", { fill: "#FFFBEA", stroke: "#E8881A", strokeWidth: 1.2 })}
      {pool(STARS, "star", { fill: "#FFE14D", stroke: "#1B0F08", strokeWidth: 1.5, strokeLinejoin: "round" })}
    </g>
  );
});

/** The animal to draw and its live mass, which sets its size on stage. */
export type StageFighter = { name: Species; mass_kg: number };

/** Shows the first n slots of each kind of mark, n being how many of that kind the figure has taken. */
function paintMarks(drawn: Element[], marks: HitMark[]) {
  const counts = { scratch: 0, scuff: 0 };
  for (const mark of marks) counts[mark.kind]++;
  for (const el of drawn) show(el, Number(el.getAttribute("data-slot")) < counts[el.getAttribute("data-mark") as HitMark["kind"]]);
}

/** The line across the top of the stage. */
function bannerFor(scene: Scene, segment: Segment): string {
  const name = (side: Side) => scene[side].species.toUpperCase();
  const actor = segment.actor, victim = actor === "blue" ? "red" : "blue";
  if (segment.action === "knockdown") return `${name(victim)} GOES DOWN`;
  if (segment.action === "drive_off") return `${name(actor ?? "red")} DRIVES ${name(victim)} OFF`;
  if (segment.action === "breakoff") return "BOTH BREAK OFF";
  if (!actor) return `BOTH ${segment.action.toUpperCase()}`;
  return actionLine({ animal: scene[actor].species, action: segment.action, text: "", facts_used: [] });
}

export function RigStage({ red, blue, bout, playhead, reducedMotion, onReady, label }: {
  red: StageFighter; blue: StageFighter; bout: Bout; playhead: Playhead; reducedMotion: boolean;
  /** What the picture is called to a screen reader; by default the two animals. Say the floor here, as the page knows its name. */
  label?: string;
  /** Called once the bout's first frame is painted, once for each bout (not again after a resize): the moment to start the clock. */
  onReady?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  // Unknown until measured, so that nothing is ever laid out or solved for a size that won't be used.
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  // The bout whose first frame has been announced: a resize or a rotation solves it again for the new size, and says nothing.
  const announced = useRef<Bout | null>(null);
  const [beat, setBeat] = useState(() => playhead.read().beat);
  // The hold after the last beat: the banner keeps naming the last action and says the verdict is in.
  const [holding, setHolding] = useState(() => playhead.read().phase === "hold");
  // What went wrong while solving in the background, thrown from render so that whatever is above this stage (its error
  // boundary) decides what to do, not an unhandled error in a timer.
  const [broken, setBroken] = useState<{ error: unknown } | null>(null);

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = el;
      // An element with no size yet (hidden) gets the phone's, until it has one of its own.
      if (!width || !height) return setSize((s) => s ?? FALLBACK_SIZE);
      setSize((s) => (s?.width === width && s.height === height ? s : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const scene = useMemo(
    () => size && layoutScene(size, { species: red.name, mass: red.mass_kg }, { species: blue.name, mass: blue.mass_kg }, bout.terrain),
    [size, red.name, red.mass_kg, blue.name, blue.mass_kg, bout.terrain],
  );
  // Kept for as long as the bout and the stage are the same, so a replay solves nothing again.
  const timeline = useMemo(() => scene && buildTimeline(scene, bout.segments, 1), [scene, bout]);

  useLayoutEffect(() => {
    if (!timeline) return;
    const nodes = collectNodes(svg.current!);
    const show = ({ beat, marksThrough, phase }: Snapshot, frame: Frame) => {
      paint(nodes, timeline.scene, frame);
      const marks = marksAt(bout, marksThrough);
      for (const side of SIDES) paintMarks(nodes.marks[side], marks[side]);
      setBeat(beat);
      setHolding(phase === "hold");
    };
    // A frame that can't be drawn is the stage's failure, told once and thrown from render (see `broken`); it is never the clock's, which
    // keeps counting and keeps telling everyone else.
    let failed = false;
    const fail = (error: unknown) => {
      if (failed) return;
      failed = true;
      setBroken({ error });
    };
    const draw = (at: Snapshot) => {
      if (failed) return;
      try { show(at, reducedMotion ? heldFrame(timeline, at.ms) : frameAt(timeline, at.ms)); } catch (error) { fail(error); }
    };
    const solved = () => preparedBeats(timeline) > Math.min(playhead.read().beat, timeline.segments.length - 1);
    const arrive = () => {
      draw(playhead.read());
      // A first frame that could not be drawn is not a stage that is ready.
      if (failed || announced.current === bout) return;
      announced.current = bout;
      ready.current?.();
    };
    // A bout already under way is painted as it stands; a new one waits, standing, while its first beat is solved.
    let waiting = !solved() && playhead.read().ms === 0;
    if (waiting) show(playhead.read(), idleFrame(timeline));
    else arrive();
    const unsubscribe = playhead.subscribe(draw);

    const work = preparing(timeline);
    let timer: ReturnType<typeof setTimeout>;
    const slice = () => {
      const until = performance.now() + SLICE_MS;
      let done = false;
      try {
        do done = !!work.next().done;
        while (!done && !(waiting && solved()) && performance.now() < until);
        if (waiting && solved()) {
          waiting = false;
          arrive();
        }
      } catch (error) {
        return fail(error);
      }
      if (!done) timer = setTimeout(slice, 0);
    };
    timer = setTimeout(slice, 0);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [timeline, bout, reducedMotion, playhead]);

  if (broken) throw broken.error;

  const segment = timeline?.segments[Math.min(beat, timeline.segments.length - 1)];
  const line = scene && segment ? bannerFor(scene, segment) : null;

  return (
    <div ref={box} className="rl-stage" data-testid="rig-stage" data-motion={reducedMotion ? "reduced" : "full"} data-action={segment?.action}>
      {size && scene && <svg ref={svg} viewBox={`0 0 ${size.width} ${size.height}`} width="100%" height="100%" role="img" aria-label={label ?? `${red.name} against ${blue.name}`}>
        <g data-testid="rig-scene">
          <ArenaBackdrop width={size.width} height={size.height} groundY={scene.groundY} flooded={scene.terrain === "ocean"} />
          <Fighters scene={scene} />
          <Water scene={scene} />
          <Effects wet={scene.waterY !== null} />
        </g>
      </svg>}
      {/* Outside the shaking layer: interface never moves. */}
      {line && <div className="rl-banner" data-testid="rig-banner">
        {line}
        {/* For the eye: the page's own status region announces it. */}
        {holding && <span className="rl-hold" aria-hidden="true" data-testid="text-verdict-hold">The verdict is in</span>}
      </div>}
    </div>
  );
}
