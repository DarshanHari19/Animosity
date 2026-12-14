/**
 * The playable arena. One Motion animation is the clock; each tick asks the pure timeline for a frame
 * and writes it to the SVG. React only re-renders when the stage size, the fighters or the beat change.
 */
import { animateValue } from "framer-motion";
import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { actionLine } from "@/lib/arena";
import { ArenaBackdrop } from "./arena-backdrop";
import { apply } from "./pose";
import { matrixAttr, paintRig, pointsAttr, RigArt } from "./rig-art";
import { RIGS } from "./rigs";
import { fighterMatrices, layoutScene, toStage, type Fighter, type Scene } from "./scene";
import { buildTimeline, frameAt, reducedFrame, type Frame, type SegmentSpec, type Timeline } from "./timeline";
import type { Side, Species } from "./types";
import "./rig.css";

/** Body masses, matching traits.json. Used only for on-screen scale. */
export const RIG_MASS: Record<Species, number> = { Lion: 188, "Saltwater crocodile": 408, "African bush elephant": 6000 };
const REDUCED_HOLD_MS = 1100;
const SIDES: Side[] = ["red", "blue"];
const FALLBACK_SIZE = { width: 358, height: 340 };
const DASHES = 16, DUST = 48, STARS = 3;

const points = (p: [number, number][]) => pointsAttr(p);

function paintFighter(node: Element, scene: Scene, side: Side, fighter: Fighter) {
  const p = scene[side];
  const rig = RIGS[p.species];
  const m = fighterMatrices(scene, side, fighter);
  const [x, y] = toStage(p, [0, 0], fighter.dx);
  const fig = node.querySelector(`[data-side="${side}"]`)!;
  fig.setAttribute("transform", matrixAttr([p.dir * p.scale, 0, 0, p.scale, x, y]));
  paintRig(fig, rig, m, fighter.pose.eyes);
  // The contact shadow follows the body and shrinks as it leaves the ground.
  const [cx] = toStage(p, apply(m.body!, rig.joints[0]!.pivot), fighter.dx);
  const air = Math.max(0, 1 - fighter.pose.root.lift / 90);
  const shadow = node.querySelector(`[data-shadow="${side}"]`)!;
  shadow.setAttribute("cx", cx.toFixed(1));
  shadow.setAttribute("rx", (p.extent[0] * p.scale * 0.42 * (0.55 + 0.45 * air)).toFixed(1));
  shadow.setAttribute("opacity", (0.42 * air).toFixed(2));
}

const star = (x: number, y: number, r: number): [number, number][] => Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5;
  const reach = i % 2 ? r * 0.45 : r;
  return [x + Math.cos(a) * reach, y + Math.sin(a) * reach];
});

function paint(node: Element, scene: Scene, frame: Frame) {
  for (const side of SIDES) paintFighter(node, scene, side, frame.fighters[side]);
  const { fx } = frame;
  const all = (name: string) => node.querySelectorAll(`[data-fx="${name}"]`);
  const one = (name: string) => node.querySelector(`[data-fx="${name}"]`)!;

  node.querySelector('[data-testid="rig-scene"]')!.setAttribute("transform",
    `translate(${Math.round(fx.shake.x * 100) / 100} ${Math.round(fx.shake.y * 100) / 100})`);

  const fade = fx.burst ? Math.min(1, (260 - fx.burst.age) / 110) : 0;
  for (const [name, pts] of [["burst", fx.burst?.points], ["burst-core", fx.burst?.inner]] as const) {
    one(name).setAttribute("points", pts ? points(pts) : "");
    one(name).setAttribute("opacity", fade.toFixed(2));
  }
  // The single accent: a cream slash along the striking edge.
  const a = fx.accent;
  one("accent").setAttribute("points", a ? points([
    [a.x - a.dir * a.r * 0.5, a.y - a.r * 1.35], [a.x + a.dir * a.r * 0.18, a.y - a.r * 0.1],
    [a.x + a.dir * a.r * 0.45, a.y + a.r * 1.2], [a.x - a.dir * a.r * 0.14, a.y + a.r * 0.08],
  ]) : "");

  all("dash").forEach((el, i) => {
    const d = fx.dashes[i];
    // A tapered wedge: thick at the mover, a point at the tail.
    el.setAttribute("points", d ? points([[d.x1, d.y1 - d.width / 2], [d.x1, d.y1 + d.width / 2], [d.x2, d.y2]]) : "");
    el.setAttribute("opacity", d ? d.opacity.toFixed(2) : "0");
  });
  all("dust").forEach((el, i) => {
    const d = fx.dust[i];
    el.setAttribute("points", d ? points(Array.from({ length: 6 }, (_, k) => {
      const t = (k * Math.PI) / 3 + i;
      return [d.x + Math.cos(t) * d.r, d.y + Math.sin(t) * d.r * 0.8] as [number, number];
    })) : "");
    el.setAttribute("opacity", d ? d.opacity.toFixed(2) : "0");
  });
  all("star").forEach((el, i) => {
    const s = fx.stars[i];
    el.setAttribute("points", s ? points(star(s.x, s.y, s.r)) : "");
  });
}

const Fighters = memo(function Fighters({ scene }: { scene: Scene }) {
  return <>
    {SIDES.map((side) => <ellipse key={side} data-shadow={side} cy={scene.groundY + 2} ry="5" fill="#140B06" />)}
    {SIDES.map((side) => (
      <g key={`${side}:${scene[side].species}`} data-side={side}><RigArt rig={RIGS[scene[side].species]} /></g>
    ))}
  </>;
});

const Effects = memo(function Effects() {
  const pool = (n: number, name: string, props: object) =>
    Array.from({ length: n }, (_, i) => <polygon key={i} data-fx={name} points="" {...props} />);
  return (
    <g>
      {pool(DUST, "dust", { fill: "#EBCB92", stroke: "#8A6236", strokeWidth: 1 })}
      {pool(DASHES, "dash", { fill: "#FFF0CC" })}
      {pool(1, "burst", { fill: "#FFB01F", stroke: "#1B0F08", strokeWidth: 2.5, strokeLinejoin: "miter" })}
      {pool(1, "burst-core", { fill: "#FFF6D2" })}
      {pool(1, "accent", { fill: "#FFFBEA", stroke: "#E8881A", strokeWidth: 1.2 })}
      {pool(STARS, "star", { fill: "#FFE14D", stroke: "#1B0F08", strokeWidth: 1.5, strokeLinejoin: "round" })}
    </g>
  );
});

export type RigStageHandle = { seek: (ms: number) => void };

export function RigStage({ red, blue, segments, seed, playing, reducedMotion, speed = 1, onDone, onProgress, seekRef }: {
  red: Species; blue: Species; segments: readonly SegmentSpec[]; seed: number; playing: boolean; reducedMotion: boolean;
  speed?: number; onDone?: () => void; onProgress?: (ms: number, total: number) => void; seekRef?: React.RefObject<RigStageHandle | null>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState(FALLBACK_SIZE);
  const [beat, setBeat] = useState(0);
  const time = useRef(0);
  const [restart, setRestart] = useState(0);
  const halt = useRef<() => void>(() => {});
  const callbacks = useRef({ onDone, onProgress });
  callbacks.current = { onDone, onProgress };

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const scene = useMemo(
    () => layoutScene(size, { species: red, mass: RIG_MASS[red] }, { species: blue, mass: RIG_MASS[blue] }),
    [size, red, blue],
  );
  const timeline: Timeline = useMemo(() => buildTimeline(scene, [...segments], seed), [scene, segments, seed]);

  const show = useCallback((ms: number) => {
    time.current = ms;
    paint(svg.current!, timeline.scene, frameAt(timeline, ms));
    let k = 0;
    timeline.segments.forEach((s, i) => { if (s.start <= ms) k = i; });
    setBeat(k);
    callbacks.current.onProgress?.(ms, timeline.total);
  }, [timeline]);

  // A new bout starts from the top.
  useLayoutEffect(() => {
    time.current = 0;
    setBeat(0);
    if (reducedMotion) paint(svg.current!, timeline.scene, reducedFrame(timeline, 0));
    else show(0);
  }, [timeline, reducedMotion, show]);

  useEffect(() => {
    if (!playing) return;
    if (reducedMotion) {
      // Held stills, one per beat. Nothing moves between them.
      let k = 0;
      const step = () => {
        paint(svg.current!, timeline.scene, reducedFrame(timeline, k));
        setBeat(k);
      };
      step();
      if (timeline.segments.length === 1) return;
      const timer = window.setInterval(() => {
        if (k >= timeline.segments.length - 1) {
          window.clearInterval(timer);
          callbacks.current.onDone?.();
          return;
        }
        k++;
        step();
      }, REDUCED_HOLD_MS);
      return () => window.clearInterval(timer);
    }
    if (time.current >= timeline.total) time.current = 0;
    const from = time.current;
    // Cleanup retires the callbacks before stopping, so a late tick can't repaint or touch a detached stage.
    let live = true;
    const controls = animateValue({
      keyframes: [from, timeline.total],
      duration: timeline.total - from,
      ease: "linear",
      onUpdate: (ms) => { if (live) show(ms); },
      onComplete: () => { if (live) callbacks.current.onDone?.(); },
    });
    controls.speed = speed;
    halt.current = () => { live = false; controls.stop(); };
    return () => halt.current();
  }, [timeline, playing, reducedMotion, show, speed, restart]);

  useImperativeHandle(seekRef, () => ({
    seek: (ms) => {
      if (reducedMotion) return;
      halt.current();
      show(ms);
      setRestart((n) => n + 1);
    },
  }), [reducedMotion, show]);

  const segment = timeline.segments[Math.min(beat, timeline.segments.length - 1)]!;
  const actor = scene[segment.actor].species;
  const label = segment.action === "knockdown"
    ? `${scene[segment.actor === "red" ? "blue" : "red"].species.toUpperCase()} GOES DOWN`
    : actionLine({ animal: actor, action: segment.action, text: "", facts_used: [] });

  return (
    <div ref={box} className="rl-stage" data-testid="rig-stage" data-motion={reducedMotion ? "reduced" : "full"} data-action={segment.action}>
      <svg ref={svg} viewBox={`0 0 ${size.width} ${size.height}`} width="100%" height="100%" role="img" aria-label={`${red} against ${blue}`}>
        <g data-testid="rig-scene">
          <ArenaBackdrop width={size.width} height={size.height} groundY={scene.groundY} />
          <Fighters scene={scene} />
          <Effects />
        </g>
      </svg>
      {/* Outside the shaking layer: interface never moves. */}
      <div className="rl-banner" data-testid="rig-banner">{label}</div>
    </div>
  );
}
