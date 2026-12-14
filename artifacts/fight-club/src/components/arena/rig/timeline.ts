/**
 * What both fighters and every effect are doing at any time of a bout. A timeline is built once from a
 * scene, one segment per beat and a seed; `frameAt` is then a pure function of the playhead's time.
 * Each beat fills one live-bout slot (see clock.ts): wind-up in the approach, contact at 750 ms,
 * follow-through through contact and recoil, the way home in the settle.
 */
import { BEAT_MS, PHASE_MS, readClock, totalMs } from "./clock";
import { getClip } from "./clips";
import { burstPoints, dashLines, dustPuffs, DUST_LIFE, rng, shakeAt, type Line, type Offset, type Puff } from "./effects";
import { apply, bounds, samplePose } from "./pose";
import { RIGS } from "./rigs";
import { fighterMatrices, fighterPolygons, solveContact, toStage, weaponPoint, type Fighter, type Scene } from "./scene";
import type { ActionName, Clip, Side, Vec } from "./types";

export type SegmentSpec = { action: Exclude<ActionName, "hit">; actor: Side; both?: boolean };

export const FULL_BOUT: SegmentSpec[] = [
  { action: "approach", actor: "red", both: true },
  { action: "charge", actor: "red" },
  { action: "bite", actor: "blue" },
  { action: "dodge", actor: "red" },
  { action: "grapple", actor: "blue" },
  { action: "finish", actor: "red" },
];

export const soloSegments = (action: SegmentSpec["action"], actor: Side): SegmentSpec[] => [{ action, actor }];

const HITS = new Set<ActionName>(["charge", "bite", "grapple", "finish"]);
/** A grapple is met halfway: the actor covers this share of the distance. */
const GRAPPLE_SHARE = 0.6;

/** When the blow lands, in every beat. */
export const CONTACT_MS = PHASE_MS;
const SETTLE_MS = BEAT_MS - PHASE_MS;

/**
 * Clip time at `wall` ms into a beat, with the clip's `anchor` (its contact) pinned to CONTACT_MS and held
 * there for the hit-stop. Wind-ups play at their own speed unless they are too long for the approach.
 */
export function clipTime(clip: Clip, wall: number, hitStop: number, anchor = clip.contact.t): number {
  const lead = Math.min(anchor, CONTACT_MS);
  if (wall <= CONTACT_MS) return Math.max(0, wall - (CONTACT_MS - lead)) * (anchor / lead);
  const freeze = CONTACT_MS + hitStop;
  if (wall <= freeze) return anchor;
  const recover = Math.max(clip.recover, anchor);
  if (wall <= SETTLE_MS) {
    const rate = Math.max(1, (recover - anchor) / (SETTLE_MS - freeze));
    return Math.min(recover, anchor + (wall - freeze) * rate);
  }
  const from = clipTime(clip, SETTLE_MS, hitStop, anchor);
  return Math.min(clip.duration, from + (wall - SETTLE_MS) * Math.max(1, (clip.duration - from) / (BEAT_MS - SETTLE_MS)));
}

/** The beat time at which a clip time is first reached. */
function wallAt(time: (wall: number) => number, t: number): number {
  let lo = 0, hi = BEAT_MS;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (time(mid) >= t) hi = mid;
    else lo = mid;
  }
  return hi;
}

type Track = { clip: Clip | null; time: (wall: number) => number; stance: number; reach: number; aim: number };
type DustEvent = { t: number; side: Side; feet: Vec[]; seed: number; size: number };
export type Segment = SegmentSpec & {
  start: number;
  hitStop: number;
  tracks: Record<Side, Track>;
  seed: number;
  dust: DustEvent[];
  impact: { x: number; y: number } | null;
};
export type Timeline = { scene: Scene; segments: Segment[]; total: number };

export type Fx = {
  burst: { x: number; y: number; r: number; age: number; points: Vec[]; inner: Vec[] } | null;
  accent: { x: number; y: number; r: number; dir: 1 | -1 } | null;
  dashes: Line[];
  dust: Puff[];
  stars: { x: number; y: number; r: number }[];
  shake: Offset;
};
export type Frame = { fighters: Record<Side, Fighter>; fx: Fx };

const other = (s: Side): Side => (s === "red" ? "blue" : "red");
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Animation time under a hit-stop: it holds at the contact time, then resumes. */
export function animTime(wall: number, contact: number, hitStop: number): number {
  if (wall <= contact) return wall;
  return wall <= contact + hitStop ? contact : wall - hitStop;
}

/** The fighter a track describes at a time within the beat, kept inside its own back wall. */
function fighterAt(scene: Scene, side: Side, track: Track, wall: number): Fighter {
  const placement = scene[side];
  const pose = track.clip ? samplePose(track.clip, track.time(wall)) : samplePose(getClip(placement.species, "hit"), 0);
  const dx = track.stance + pose.root.advance * track.reach + pose.root.shift * placement.scale;
  const fighter: Fighter = { pose, dx, aim: track.aim * clamp(pose.root.advance, 0, 1) };
  const b = bounds(fighterPolygons(scene, side, fighter).flat());
  const behind = placement.dir === 1 ? -b.minX : b.maxX - scene.width;
  return behind > -2 ? { ...fighter, dx: dx + behind + 2 } : fighter;
}

/** When the dodger is highest: the instant the attack has to miss. */
function apexOf(clip: Clip): number {
  return clip.keys.reduce((best, k) => ((k.root?.lift ?? 0) > (best.root?.lift ?? 0) ? k : best)).t;
}

function feetOf(scene: Scene, side: Side, fighter: Fighter, which: "front" | "hind" | "all"): Vec[] {
  const placement = scene[side];
  const rig = RIGS[placement.species];
  const m = fighterMatrices(scene, side, fighter);
  const anchors = which === "all" ? [...rig.feet.front, ...rig.feet.hind] : rig.feet[which];
  return anchors.map((a) => [toStage(placement, apply(m[a.joint]!, a.at), fighter.dx)[0], scene.groundY]);
}

function buildSegment(scene: Scene, spec: SegmentSpec, stance: Record<Side, number>, seed: number): Segment {
  const actor = spec.actor, target = other(actor);
  const species = { actor: scene[actor].species, target: scene[target].species };
  const action = spec.action;
  const hitStop = HITS.has(action) ? Math.round(45 + rng(seed)() * 30) : 0;
  const still = (side: Side): Track => ({ clip: null, time: () => 0, stance: stance[side], reach: 0, aim: 0 });
  /** Its contact (or `anchor`) lands on the beat's contact moment. */
  const drive = (side: Side, clip: Clip, anchor = clip.contact.t): Track =>
    ({ ...still(side), clip, time: (wall) => clipTime(clip, wall, hitStop, anchor) });
  /** Starts when the blow has landed and the freeze is over. */
  const react = (side: Side, clip: Clip): Track =>
    ({ ...still(side), clip, time: (wall) => Math.max(0, wall - CONTACT_MS - hitStop) });
  // Travel for approach is a share of the space between the two, not of a solved contact.
  const open = () => Math.max(0, gapBetween(scene, stance));

  let actorTrack: Track, targetTrack: Track;
  if (action === "knockdown") {
    actorTrack = still(actor);
    targetTrack = drive(target, getClip(species.target, "knockdown"));
  } else {
    const clip = getClip(species.actor, action);
    actorTrack = drive(actor, clip);
    targetTrack = still(target);

    if (action === "approach") {
      actorTrack.reach = open() * (spec.both ? 0.5 : 0.75);
      if (spec.both) targetTrack = { ...drive(target, getClip(species.target, "approach")), reach: actorTrack.reach };
    } else if (action === "dodge") {
      // The dodger is highest exactly as the attack arrives.
      const attack = getClip(species.target, "charge");
      actorTrack = drive(actor, clip, apexOf(clip));
      targetTrack = drive(target, attack);
      const at = { pose: samplePose(clip, 0), dx: stance[actor], aim: 0 };
      const found = solveContact(scene, target, samplePose(attack, attack.contact.t), at);
      targetTrack.reach = found.dx - stance[target];
      targetTrack.aim = found.aim;
    } else if (HITS.has(action)) {
      const actorPose = samplePose(clip, clip.contact.t);
      const grapple = action === "grapple" ? getClip(species.target, "grapple") : null;
      const targetPose = grapple ? samplePose(grapple, grapple.contact.t) : samplePose(getClip(species.target, "hit"), 0);
      const found = solveContact(scene, actor, actorPose, { pose: targetPose, dx: stance[target], aim: 0 });
      const travel = found.dx - stance[actor] - actorPose.root.shift * scene[actor].scale;
      actorTrack.aim = found.aim;
      if (grapple) {
        actorTrack.reach = travel * GRAPPLE_SHARE;
        targetTrack = { ...drive(target, grapple), reach: travel * (1 - GRAPPLE_SHARE) };
      } else {
        actorTrack.reach = travel;
        targetTrack = react(target, getClip(species.target, action === "finish" ? "knockdown" : "hit"));
      }
    }
  }

  const tracks = { [actor]: actorTrack, [target]: targetTrack } as Record<Side, Track>;
  const segment: Segment = { ...spec, start: 0, hitStop, tracks, seed, dust: [], impact: null };

  const size = (side: Side) => clamp(scene[side].scale * 2.4, 0.95, 1.9);
  const dust = (t: number, side: Side, which: "front" | "hind" | "all") => {
    const fighter = fighterAt(scene, side, tracks[side], t);
    segment.dust.push({ t, side, feet: feetOf(scene, side, fighter, which), seed: seed + segment.dust.length * 31 + 7, size: size(side) });
  };
  /** When a side's clip reaches `t`, or its contact. */
  const when = (side: Side, t = tracks[side].clip!.contact.t) => wallAt(tracks[side].time, t);
  if (action === "approach") {
    dust(when(actor), actor, "front");
    if (spec.both) dust(when(target), target, "front");
  } else if (action === "retreat") {
    dust(when(actor, 220), actor, "hind");
    dust(when(actor), actor, "front");
  } else if (action === "charge" || action === "finish") {
    dust(when(actor, actorTrack.clip!.keys[1]!.t), actor, "hind");
    dust(CONTACT_MS + hitStop, actor, "all");
  } else if (action === "bite" || action === "grapple") {
    dust(CONTACT_MS, actor, "front");
  } else if (action === "dodge") {
    dust(when(actor, actorTrack.clip!.keys[1]!.t), actor, "hind");
    dust(when(actor), actor, "all");
    dust(CONTACT_MS, target, "front");
  }
  if (action === "finish" || action === "knockdown") dust(when(target) + hitStop, target, "all");

  if (HITS.has(action)) {
    const fighter = fighterAt(scene, actor, actorTrack, CONTACT_MS);
    const [x, y] = weaponPoint(scene, actor, fighter);
    segment.impact = { x, y };
  }
  return segment;
}

/** Clear space between the two fighters' facing edges, standing at their current stances. */
function gapBetween(scene: Scene, stance: Record<Side, number>): number {
  const edge = (side: Side) => {
    const pose = samplePose(getClip(scene[side].species, "hit"), 0);
    const b = bounds(fighterPolygons(scene, side, { pose, dx: stance[side], aim: 0 }).flat());
    return scene[side].dir === 1 ? b.maxX : b.minX;
  };
  return edge("blue") - edge("red");
}

export function buildTimeline(scene: Scene, specs: SegmentSpec[], seed: number): Timeline {
  const segments: Segment[] = [];
  const stance: Record<Side, number> = { red: 0, blue: 0 };
  // A retreat needs ground to give up, so a lone retreat starts from the middle.
  if (specs.length === 1 && specs[0]!.action === "retreat") {
    stance[specs[0]!.actor] = Math.max(0, gapBetween(scene, stance)) * 0.7;
  }
  specs.forEach((spec, i) => {
    const segment = buildSegment(scene, spec, stance, seed * 101 + i * 17 + 1);
    segment.start = i * BEAT_MS;
    for (const side of ["red", "blue"] as const) {
      stance[side] = fighterAt(scene, side, segment.tracks[side], BEAT_MS).dx;
    }
    segments.push(segment);
  });
  return { scene, segments, total: totalMs(specs.length) };
}

const NO_FX = (): Fx => ({ burst: null, accent: null, dashes: [], dust: [], stars: [], shake: { x: 0, y: 0 } });
const BURST_LIFE = 260;

function burstFor(tl: Timeline, seg: Segment, age: number): Fx["burst"] {
  if (!seg.impact || age < 0 || age >= BURST_LIFE) return null;
  const smaller = Math.min(tl.scene.red.scale, tl.scene.blue.scale);
  const base = clamp(tl.scene.height * 0.05 + smaller * 14, 17, 36);
  const r = base * (age < 60 ? 0.8 + (age / 60) * 0.35 : 1.15 - ((age - 60) / (BURST_LIFE - 60)) * 0.35);
  const { x, y } = seg.impact;
  return { x, y, r, age, points: burstPoints(seg.seed, x, y, r), inner: burstPoints(seg.seed + 1, x, y, r * 0.55) };
}

function starsFor(tl: Timeline, side: Side, fighter: Fighter, time: number): Fx["stars"] {
  const placement = tl.scene[side];
  const rig = RIGS[placement.species];
  const m = fighterMatrices(tl.scene, side, fighter);
  const [hx] = toStage(placement, apply(m[rig.weapon.joint]!, [rig.weapon.at[0] - 28, rig.weapon.at[1]]), fighter.dx);
  const spread = clamp(placement.scale * 34, 12, 30);
  // Above whatever is highest, so the stars never sit inside a mouth or a leg.
  const top = bounds(fighterPolygons(tl.scene, side, fighter).flat()).minY;
  return [0, 1, 2].map((i) => {
    const angle = time / 190 + (i * Math.PI * 2) / 3;
    return {
      x: clamp(hx + Math.cos(angle) * spread, 6, tl.scene.width - 6),
      y: clamp(top - spread * 0.45 + Math.sin(angle) * spread * 0.3, 8, tl.scene.groundY),
      r: spread * 0.3,
    };
  });
}

function fightersAt(tl: Timeline, seg: Segment, wall: number): Record<Side, Fighter> {
  return { red: fighterAt(tl.scene, "red", seg.tracks.red, wall), blue: fighterAt(tl.scene, "blue", seg.tracks.blue, wall) };
}

/** Both fighters standing at their corners: a bout with nothing to play. */
function idleFrame(tl: Timeline): Frame {
  const stand = (side: Side): Fighter => ({ pose: samplePose(getClip(tl.scene[side].species, "hit"), 0), dx: 0, aim: 0 });
  return { fighters: { red: stand("red"), blue: stand("blue") }, fx: NO_FX() };
}

export function frameAt(tl: Timeline, time: number): Frame {
  if (!tl.segments.length) return idleFrame(tl);
  const t = clamp(time, 0, tl.total);
  const seg = tl.segments[readClock(t, tl.segments.length).beat]!;
  const wall = Math.min(t - seg.start, BEAT_MS);
  const fighters = fightersAt(tl, seg, wall);
  const fx = NO_FX();
  const age = wall - CONTACT_MS;
  const dir = tl.scene[seg.actor].dir;

  fx.burst = burstFor(tl, seg, age);
  if (seg.impact && age >= 0 && age < 110) fx.accent = { ...seg.impact, r: fx.burst!.r, dir };
  if (seg.impact) fx.shake = shakeAt(seg.seed + 2, age, dir);

  // Speed dashes trail whoever is lunging: the attacker, and a dodger on the way out.
  const lunges: [Side, number][] = [];
  if (seg.action === "charge" || seg.action === "finish") lunges.push([seg.actor, CONTACT_MS]);
  if (seg.action === "dodge") lunges.push([other(seg.actor), CONTACT_MS], [seg.actor, CONTACT_MS]);
  for (const [side, peak] of lunges) {
    const since = wall - (peak - 220);
    if (since < 0 || since > 270) continue;
    const box = bounds(fighterPolygons(tl.scene, side, fighters[side]).flat());
    const retreating = seg.action === "dodge" && side === seg.actor;
    const heading = (retreating ? -tl.scene[side].dir : tl.scene[side].dir) as 1 | -1;
    fx.dashes.push(...dashLines(seg.seed + (side === "red" ? 11 : 13), {
      x: heading === 1 ? box.minX + 4 : box.maxX - 4, top: box.minY + 4, bottom: box.maxY - 4, dir: heading,
    }, since / 270));
  }

  for (const e of seg.dust) {
    const since = wall - e.t;
    if (since >= 0 && since < DUST_LIFE) fx.dust.push(...dustPuffs(e.seed, e.feet, since, e.size));
  }

  if (seg.action === "finish" || seg.action === "knockdown") {
    const target = other(seg.actor);
    const fall = seg.tracks[target];
    const landed = wall - (wallAt(fall.time, fall.clip!.contact.t) + seg.hitStop);
    if (landed >= 0) {
      fx.stars = starsFor(tl, target, fighters[target], Math.min(landed, 900));
      // The body hitting the sand is its own, smaller jolt.
      if (landed < 140) fx.shake = shakeAt(seg.seed + 5, landed, dir);
    }
  }
  return { fighters, fx };
}

/**
 * The held still shown instead of motion, from the same clock: standing through the approach, the
 * contact pose through contact and recoil, the settled pose after. A fall is shown from the recoil on.
 */
export function heldFrame(tl: Timeline, time: number): Frame {
  if (!tl.segments.length) return idleFrame(tl);
  const { beat, phase } = readClock(time, tl.segments.length);
  const seg = tl.segments[beat]!;
  const fall = seg.action === "finish" || seg.action === "knockdown";
  const blow = HITS.has(seg.action) || seg.action === "dodge";
  const wall = phase === "approach" ? 0
    : blow && (phase === "contact" || (!fall && phase === "recoil")) ? CONTACT_MS
    : BEAT_MS;
  const fighters = fightersAt(tl, seg, wall);
  const fx = NO_FX();
  if (wall === CONTACT_MS) fx.burst = burstFor(tl, seg, 90);
  if (fall && wall === BEAT_MS) fx.stars = starsFor(tl, other(seg.actor), fighters[other(seg.actor)], 900);
  return { fighters, fx };
}
