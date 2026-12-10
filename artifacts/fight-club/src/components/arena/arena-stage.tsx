import { Fragment, type CSSProperties } from "react";
import type { Animal, Beat } from "@workspace/api-client-react";
import { AnimalFigure, bodyTypeFor, FIGURE_REFERENCE, figureSize } from "./animal-figure";
import type { HitMark } from "@/lib/hit-marks";
import { actionLine, cubeRootScale, fitFigureScales, TERRAINS, type Env, type Mode, type Side } from "@/lib/arena";

type Pose = { x: number; y: number; r: number; o: number };
const REST: Pose = { x: 0, y: 0, r: 0, o: 1 };

/** Offsets are toward the opponent (positive x) for whichever side is posed. */
export function poseFor(beat: Beat | null, side: Side, actorSide: Side | null, mode: Mode): Pose {
  if (!beat || actorSide === null) return REST;
  const actor = side === actorSide;
  switch (beat.action) {
    case "approach": return actor ? { ...REST, x: 50 } : REST;
    case "charge": return actor ? { ...REST, x: 130, r: -4 } : { ...REST, x: -10 };
    case "dodge": return actor ? { ...REST, x: -40, y: -40, r: -8 } : REST;
    case "bite": return actor ? { ...REST, x: 100, y: -10, r: -5 } : { ...REST, x: -12, r: 4 };
    case "grapple": return { ...REST, x: 95, r: actor ? -6 : 3 };
    case "retreat": return actor ? { ...REST, x: -90 } : { ...REST, x: 20 };
    case "finish":
      if (actor) return { ...REST, x: 110, r: -3 };
      return mode === "forced_fight" ? { x: -10, y: 18, r: -78, o: 0.85 } : { ...REST, x: -140, o: 0.7 };
  }
}

export type Phase = "approach" | "contact" | "recoil" | "settle" | "hold";
export const PHASES: Phase[] = ["approach", "contact", "recoil", "settle"];

/** Each beat plays as four distinct moments built from its contact pose. */
export function phasePose(beat: Beat | null, side: Side, actorSide: Side | null, mode: Mode, phase: Phase): Pose {
  const p = poseFor(beat, side, actorSide, mode);
  if (!beat || actorSide === null) return p;
  const actor = side === actorSide;
  const ends = beat.action === "retreat" || beat.action === "finish";
  switch (phase) {
    case "approach": return actor || beat.action === "grapple" ? { ...REST, x: Math.round(p.x * 0.55) } : REST;
    case "contact": return p;
    case "recoil":
      if (beat.action === "finish" && !actor) return p;
      return { ...p, x: Math.round(p.x * 0.75) - (actor ? 0 : 14), r: Math.round(p.r * 0.5) };
    case "settle":
    case "hold":
      return ends ? p : { ...REST, x: Math.round(p.x * 0.35) };
  }
}

export type Role = "actor" | "target" | "idle";
export type Effect = { role: Role; motion: string | null; impact: boolean; ghost: boolean };

/**
 * Small per-action effects layered on the poses above (CSS transforms and opacity only). The beat's
 * acting animal is the actor and the other figure the target. Effects play in the contact and recoil
 * moments, so a paused step shows them. `motion` is a CSS class that the stage drops under reduced motion.
 */
export function effectFor(beat: Beat | null, side: Side, actorSide: Side | null, phase: Phase): Effect {
  const none: Effect = { role: "idle", motion: null, impact: false, ghost: false };
  if (!beat || actorSide === null) return none;
  const actor = side === actorSide;
  const role: Role = actor ? "actor" : "target";
  const live = phase === "contact" || phase === "recoil";
  switch (beat.action) {
    case "charge": return { ...none, role, motion: live ? (actor ? "fx-dash" : "fx-stagger fx-flash") : null };
    case "bite": return { role, motion: live ? (actor ? "fx-snap" : "fx-shake fx-flash") : null, impact: !actor && live, ghost: false };
    case "dodge": return { ...none, role, motion: actor && live ? "fx-hop" : null, ghost: actor && phase !== "approach" };
    case "grapple": return { ...none, role, motion: live ? (actor ? "fx-clinch" : "fx-clinch fx-flash") : null };
    case "approach": return { ...none, role };
    case "retreat": return { ...none, role };
    case "finish": return { ...none, role, motion: actor && live ? "fx-snap" : null };
  }
}

function transformFor(p: Pose, side: Side): string {
  const dir = side === "red" ? 1 : -1;
  return `translate(${p.x * dir}px, ${p.y}px) rotate(${p.r * dir}deg)`;
}

/** Shallow water surface and figure footing, as % of stage height. Water sits above the figures. */
export const SHALLOW_SURFACE = 40;
export const SHALLOW_FOOT = 22;
// Reference staging floods 190px of a 280px arena, leaving the upper arches visible.
export const OCEAN_SURFACE = 68;
/** Share of the croc's own SVG height (back and eyes at y 88-94 of 140) dropped below the surface. */
export const CROC_SINK = 34;

function footFor(floor: string, submergedCroc: boolean): string {
  // A submerged croc's box bottom sits on the surface; the nested offset sinks it by a share of its own height.
  if (floor === "shallows") return submergedCroc ? `${SHALLOW_SURFACE}%` : `${SHALLOW_FOOT}%`;
  if (floor === "ocean") return submergedCroc ? `${OCEAN_SURFACE}%` : "34%";
  return "28%";
}

// Scratches sit on the body; dust puffs sit on the ground line near the legs. Positions are % of the figure box.
const SCRATCH_SLOTS = [{ x: 46, y: 34 }, { x: 62, y: 48 }, { x: 34, y: 50 }];
const DUST_SLOTS = [{ x: 26, y: 90 }, { x: 52, y: 94 }, { x: 76, y: 90 }];

/**
 * Flat cartoon hit marks laid over a figure (the figure's own drawing is untouched). Each mark is its own
 * fixed-size SVG with `meet` scaling, so nothing stretches with the figure box. Static, so they show under reduced motion.
 */
function HitMarks({ side, marks }: { side: Side; marks: HitMark[] }) {
  if (marks.length === 0) return null;
  const seen = { scratch: 0, scuff: 0 };
  return (
    <div aria-hidden="true" className="hit-marks" data-testid={`hit-marks-${side}`}>
      {marks.map((m, n) => {
        const k = seen[m.kind]++;
        const { x, y } = m.kind === "scratch" ? SCRATCH_SLOTS[k % 3]! : DUST_SLOTS[k % 3]!;
        const style = { left: `${x}%`, top: `${y}%` };
        return m.kind === "scratch"
          ? <svg key={m.beat} data-testid={`hit-mark-${side}-${n}`} data-kind="scratch" preserveAspectRatio="xMidYMid meet"
              className="hit-mark hit-mark-scratch" style={style} viewBox="0 0 24 24">
              <path d="M5 3 L14 20 M11 2 L20 18 M17 3 L23 13" stroke="#2A1F18" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            </svg>
          : <svg key={m.beat} data-testid={`hit-mark-${side}-${n}`} data-kind="scuff" preserveAspectRatio="xMidYMid meet"
              className="hit-mark hit-mark-scuff" style={style} viewBox="0 0 48 18" fill="#E6D3A8" stroke="#8A7350" strokeWidth="0.8">
              <ellipse cx="12" cy="12" rx="10" ry="5" opacity=".9" /><ellipse cx="26" cy="9" rx="9" ry="4.5" opacity=".65" /><ellipse cx="38" cy="13" rx="7" ry="3.5" opacity=".4" />
            </svg>;
      })}
    </div>
  );
}

export function ArenaStage({ red, blue, environment, mode, beat, reducedMotion, phase = "contact", paused = false, holding = false, marks = { red: [], blue: [] } }: {
  red: Animal; blue: Animal; environment: Env; mode: Mode; beat: Beat | null; reducedMotion: boolean;
  phase?: Phase; paused?: boolean; holding?: boolean; marks?: { red: HitMark[]; blue: HitMark[] };
}) {
  const floor = TERRAINS[environment].floor;
  const [rs, bs] = cubeRootScale(red.mass_kg, blue.mass_kg);
  // `scale` stays the cube-root mass scale (data-scale); `fit` sizes the box so the drawn animal keeps that ratio.
  const [rf, bf] = fitFigureScales([rs, bs], [figureSize(red), figureSize(blue)], FIGURE_REFERENCE);
  const actorSide: Side | null = beat?.animal == null ? null
    : beat.animal === red.name ? "red" : beat.animal === blue.name ? "blue" : null;
  const fighters: [Side, Animal, number, number][] = [["red", red, rs, rf], ["blue", blue, bs, bf]];

  return (
    <div className={`stage${reducedMotion ? " reduced-motion" : ""}${paused ? " paused" : ""}`} data-testid="arena-stage" data-floor={floor}
      data-phase={phase}
      role="img" aria-label={`${red.name} and ${blue.name} on the ${TERRAINS[environment].name} floor`}>
      <svg aria-hidden="true" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMax slice"
        style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "54%" }}>
        <rect x="0" y="0" width="1200" height="230" fill="#2B221B" />
        <rect x="0" y="0" width="1200" height="14" fill="#3A2E25" />
        <rect x="0" y="48" width="1200" height="6" fill="#3A2E25" />
        {Array.from({ length: 10 }, (_, i) => (
          <path key={i} d={`M${20 + i * 120} 230 V140 a40 40 0 0 1 80 0 V230 Z`} fill="#1A1410" />
        ))}
      </svg>

      {floor === "sand" && <div aria-hidden="true" className="stage-floor floor-sand" data-testid="floor-sand" />}
      {floor === "shallows" && <>
        <div aria-hidden="true" className="stage-floor floor-shallows-bed" />
        <svg aria-hidden="true" viewBox="0 0 400 60" preserveAspectRatio="none"
          style={{ position: "absolute", left: 0, bottom: `${SHALLOW_SURFACE - 6}%`, width: "100%", height: 60, zIndex: 1 }}>
          <path d="M30 60 V18 M38 60 V26 M46 60 V12 M354 60 V20 M362 60 V10 M370 60 V28" stroke="#6E8A4A" strokeWidth="3" strokeLinecap="round" fill="none" />
        </svg>
        <div aria-hidden="true" className="stage-floor floor-shallows-water" data-testid="floor-shallows"
          style={{ height: `${SHALLOW_SURFACE}%`, zIndex: 3 }} />
      </>}
      {floor === "ocean" && <>
        <div aria-hidden="true" className="stage-floor floor-ocean" data-testid="floor-ocean" style={{ height: `${OCEAN_SURFACE}%` }} />
        <div aria-hidden="true" className="stage-floor floor-ocean-veil" data-testid="floor-ocean-veil" style={{ height: `${OCEAN_SURFACE}%`, zIndex: 3 }} />
        <svg aria-hidden="true" viewBox="0 0 400 120" preserveAspectRatio="none"
          style={{ position: "absolute", left: 0, bottom: 20, width: "100%", height: 120 }}>
          <path d="M20 30 q20 -10 40 0 t40 0 M240 50 q20 -10 40 0 t40 0 M110 90 q20 -10 40 0 t40 0" stroke="#4E8597" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      </>}

      {holding
        ? <div className="banner banner-hold pop" data-testid="text-verdict-hold" role="status">The verdict is in</div>
        : beat && <div key={actionLine(beat) + beat.text} className="banner pop" data-testid="text-action-banner">{actionLine(beat)}</div>}

      {fighters.map(([side, animal, scale, fit]) => {
        const pose = phasePose(beat, side, actorSide, mode, phase);
        const spec = bodyTypeFor(animal);
        const croc = spec.type === "reptile" && spec.variant !== "komodo";
        const submerged = croc && floor !== "sand";
        const fx = effectFor(beat, side, actorSide, phase);
        // Mirror match: the narration can't say which of two identical animals was hit, so no hit flash.
        if (red.name === blue.name && fx.motion) fx.motion = fx.motion.replace(/\s*fx-flash/, "") || null;
        const motion = !reducedMotion;
        const facing = side === "red" ? "right" : "left";
        const boxStyle = {
          bottom: footFor(floor, submerged), zIndex: 2, width: `${36 * fit}%`, "--dir": side === "red" ? 1 : -1,
        } as CSSProperties;
        return (
          <Fragment key={side}>
            {motion && fx.ghost && (
              <div aria-hidden="true" className={`fighter fighter-${side} fx-ghost`} data-testid={`fx-ghost-${side}`} style={{ ...boxStyle, zIndex: 1 }}>
                <AnimalFigure animal={animal} facing={facing} />
              </div>
            )}
            <div className={`fighter fighter-${side}${submerged ? " submerged" : ""}${fx.role === "actor" ? " fighter-acting" : ""}`} data-testid={`figure-${side}`}
              data-scale={scale.toFixed(3)} data-motion={reducedMotion ? "reduced" : "full"} data-submerged={submerged ? "true" : "false"}
              data-role={fx.role} data-action={fx.role === "idle" ? undefined : beat?.action}
              style={{
                ...boxStyle,
                transform: reducedMotion ? undefined : transformFor(pose, side),
                opacity: reducedMotion ? undefined : pose.o,
              }}>
              {fx.impact && (
                <svg aria-hidden="true" viewBox="0 0 24 24" className={`fx-impact fx-impact-${side}${motion ? " fx-impact-anim" : ""}`} data-testid={`fx-impact-${side}`}>
                  <path d="M12 1l2.6 7.4L22 6l-4.6 6L23 17l-7.6-.4L12 23l-3.4-6.4L1 17l5.6-5L2 6l7.4 2.4z" fill="#E8C27A" stroke="#7A4B1E" strokeWidth="1.2" strokeLinejoin="round" />
                </svg>
              )}
              <HitMarks side={side} marks={marks[side]} />
              <div className={motion && fx.motion ? fx.motion : undefined} data-testid={`fx-${side}`}>
                <div className={floor === "ocean" && !reducedMotion ? "bob" : undefined} data-testid={`bob-${side}`}>
                  {submerged
                    ? <div className="croc-offset" data-testid={`croc-offset-${side}`} style={{ transform: `translateY(${CROC_SINK}%)` }}>
                        <AnimalFigure animal={animal} facing={facing} />
                      </div>
                    : <AnimalFigure animal={animal} facing={facing} />}
                </div>
              </div>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
