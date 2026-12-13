/**
 * One presentation clock for both fighters and every effect. A timeline is built once from a scene,
 * a list of segments and a seed; `frameAt` is then a pure function of time.
 */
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
const GAP = 120;
/** A grapple is met halfway: the actor covers this share of the distance. */
const GRAPPLE_SHARE = 0.6;

type Track = { clip: Clip | null; offset: number; stance: number; reach: number; aim: number };
type DustEvent = { t: number; side: Side; feet: Vec[]; seed: number; size: number };
export type Segment = SegmentSpec & {
  start: number;
  length: number;
  /** Segment-local time of the contact event, and how long the clock freezes there. */
  contact: number;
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

/** The fighter a track describes at a segment-local animation time, kept inside its own back wall. */
function fighterAt(scene: Scene, side: Side, track: Track, time: number): Fighter {
  const placement = scene[side];
  const pose = track.clip ? samplePose(track.clip, time - track.offset) : samplePose(getClip(placement.species, "hit"), 0);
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
  const track = (side: Side, clip: Clip | null, offset = 0): Track =>
    ({ clip, offset, stance: stance[side], reach: 0, aim: 0 });
  // Travel for approach is a share of the space between the two, not of a solved contact.
  const open = () => Math.max(0, gapBetween(scene, stance));

  let actorTrack: Track, targetTrack: Track, contact: number;
  const action = spec.action;
  if (action === "knockdown") {
    const fall = getClip(species.target, "knockdown");
    actorTrack = track(actor, null);
    targetTrack = track(target, fall);
    contact = fall.contact.t;
  } else {
    const clip = getClip(species.actor, action);
    actorTrack = track(actor, clip);
    targetTrack = track(target, null);
    contact = clip.contact.t;

    if (action === "approach") {
      actorTrack.reach = open() * (spec.both ? 0.5 : 0.75);
      if (spec.both) {
        const theirs = getClip(species.target, "approach");
        targetTrack = { ...track(target, theirs), reach: actorTrack.reach };
      }
    } else if (action === "dodge") {
      const attack = getClip(species.target, "charge");
      const apex = apexOf(clip);
      actorTrack.offset = Math.max(0, attack.contact.t - apex);
      contact = apex + actorTrack.offset;
      targetTrack = track(target, attack, Math.max(0, apex - attack.contact.t));
      const at = { pose: samplePose(clip, 0), dx: stance[actor], aim: 0 };
      const found = solveContact(scene, target, samplePose(attack, attack.contact.t), at);
      targetTrack.reach = found.dx - stance[target];
      targetTrack.aim = found.aim;
    } else if (HITS.has(action)) {
      const actorPose = samplePose(clip, contact);
      const grapple = action === "grapple" ? getClip(species.target, "grapple") : null;
      const targetPose = grapple ? samplePose(grapple, grapple.contact.t) : samplePose(getClip(species.target, "hit"), 0);
      const found = solveContact(scene, actor, actorPose, { pose: targetPose, dx: stance[target], aim: 0 });
      const travel = found.dx - stance[actor] - actorPose.root.shift * scene[actor].scale;
      actorTrack.aim = found.aim;
      if (grapple) {
        // Whoever locks on sooner waits, so neither clip starts partway through.
        contact = Math.max(clip.contact.t, grapple.contact.t);
        actorTrack.offset = contact - clip.contact.t;
        actorTrack.reach = travel * GRAPPLE_SHARE;
        targetTrack = { ...track(target, grapple, contact - grapple.contact.t), reach: travel * (1 - GRAPPLE_SHARE) };
      } else {
        actorTrack.reach = travel;
        const reaction = getClip(species.target, action === "finish" ? "knockdown" : "hit");
        targetTrack = track(target, reaction, contact);
      }
    }
  }

  const hitStop = HITS.has(action) ? Math.round(45 + rng(seed)() * 30) : 0;
  const tracks = { [actor]: actorTrack, [target]: targetTrack } as Record<Side, Track>;
  const end = (t: Track) => (t.clip ? t.offset + t.clip.duration : 0);
  const length = Math.max(end(actorTrack), end(targetTrack), contact + 300) + hitStop;
  const segment: Segment = {
    ...spec, start: 0, length, contact, hitStop, tracks, seed, dust: [], impact: null,
  };

  const size = (side: Side) => clamp(scene[side].scale * 2.4, 0.95, 1.9);
  const dust = (t: number, side: Side, which: "front" | "hind" | "all") => {
    const fighter = fighterAt(scene, side, tracks[side], animTime(t, contact, hitStop));
    segment.dust.push({ t, side, feet: feetOf(scene, side, fighter, which), seed: seed + segment.dust.length * 31 + 7, size: size(side) });
  };
  if (action === "approach") {
    dust(contact, actor, "front");
    if (spec.both) dust(contact, target, "front");
  } else if (action === "retreat") {
    dust(220, actor, "hind");
    dust(contact, actor, "front");
  } else if (action === "charge" || action === "finish") {
    dust(actorTrack.clip!.keys[1]!.t, actor, "hind");
    dust(contact + hitStop, actor, "all");
  } else if (action === "bite" || action === "grapple") {
    dust(contact, actor, "front");
  } else if (action === "dodge") {
    dust(actorTrack.offset + actorTrack.clip!.keys[1]!.t, actor, "hind");
    dust(actorTrack.offset + actorTrack.clip!.contact.t, actor, "all");
    dust(targetTrack.offset + targetTrack.clip!.contact.t, target, "front");
  }
  if (action === "finish" || action === "knockdown") {
    const fall = targetTrack.clip!;
    dust(targetTrack.offset + fall.contact.t + hitStop, target, "all");
  }

  if (HITS.has(action)) {
    const fighter = fighterAt(scene, actor, actorTrack, contact);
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
  let at = 0;
  specs.forEach((spec, i) => {
    const segment = buildSegment(scene, spec, stance, seed * 101 + i * 17 + 1);
    segment.start = at;
    at += segment.length + (i < specs.length - 1 ? GAP : 0);
    for (const side of ["red", "blue"] as const) {
      stance[side] = fighterAt(scene, side, segment.tracks[side], segment.length).dx;
    }
    segments.push(segment);
  });
  return { scene, segments, total: at };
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

function segmentAt(tl: Timeline, t: number): Segment {
  let found = tl.segments[0]!;
  for (const s of tl.segments) if (s.start <= t) found = s;
  return found;
}

function fightersAt(tl: Timeline, seg: Segment, wall: number): Record<Side, Fighter> {
  const a = animTime(wall, seg.contact, seg.hitStop);
  return { red: fighterAt(tl.scene, "red", seg.tracks.red, a), blue: fighterAt(tl.scene, "blue", seg.tracks.blue, a) };
}

export function frameAt(tl: Timeline, time: number): Frame {
  const t = clamp(time, 0, tl.total);
  const seg = segmentAt(tl, t);
  const wall = Math.min(t - seg.start, seg.length);
  const fighters = fightersAt(tl, seg, wall);
  const fx = NO_FX();
  const age = wall - seg.contact;
  const dir = tl.scene[seg.actor].dir;

  fx.burst = burstFor(tl, seg, age);
  if (seg.impact && age >= 0 && age < 110) fx.accent = { ...seg.impact, r: fx.burst!.r, dir };
  if (seg.impact) fx.shake = shakeAt(seg.seed + 2, age, dir);

  // Speed dashes trail whoever is lunging: the attacker, and a dodger on the way out.
  const lunges: [Side, number][] = [];
  if (seg.action === "charge" || seg.action === "finish") lunges.push([seg.actor, seg.contact]);
  if (seg.action === "dodge") {
    const attacker = other(seg.actor);
    lunges.push([attacker, seg.tracks[attacker].offset + seg.tracks[attacker].clip!.contact.t], [seg.actor, seg.contact]);
  }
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
    const landed = wall - (fall.offset + fall.clip!.contact.t + seg.hitStop);
    if (landed >= 0) {
      fx.stars = starsFor(tl, target, fighters[target], Math.min(landed, 900));
      // The body hitting the sand is its own, smaller jolt.
      if (landed < 140) fx.shake = shakeAt(seg.seed + 5, landed, dir);
    }
  }
  return { fighters, fx };
}

/** The held still shown instead of motion: the contact pose, or the end pose where the ending is the point. */
export function reducedFrame(tl: Timeline, index: number): Frame {
  const seg = tl.segments[clamp(index, 0, tl.segments.length - 1)]!;
  const atEnd = !HITS.has(seg.action) && seg.action !== "dodge";
  const showEnd = atEnd || seg.action === "finish";
  const wall = showEnd ? seg.length : seg.contact;
  const fighters = fightersAt(tl, seg, wall);
  const fx = NO_FX();
  if (!showEnd) fx.burst = burstFor(tl, seg, 90);
  if (seg.action === "finish" || seg.action === "knockdown") {
    fx.stars = starsFor(tl, other(seg.actor), fighters[other(seg.actor)], 900);
  }
  return { fighters, fx };
}
