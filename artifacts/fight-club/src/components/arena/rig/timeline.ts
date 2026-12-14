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
import { anchorPoint, fighterMatrices, fighterPolygons, seat, signedDistance, toStage, type Fighter, type Scene } from "./scene";
import type { AimWeights, Attack, Clip, Move, Role, SegmentSpec, Side, Vec } from "./types";

export type { SegmentSpec };

export const FULL_BOUT: SegmentSpec[] = [
  { action: "approach", actor: "red", both: true },
  { action: "charge", actor: "red" },
  { action: "bite", actor: "blue" },
  { action: "dodge", actor: "red" },
  { action: "grapple", actor: "blue" },
  { action: "finish", actor: "red" },
];

export const soloSegments = (action: Move, actor: Side): SegmentSpec[] => [{ action, actor }];

const HITS = new Set<Move>(["charge", "bite", "grapple", "finish"]);
const isAttack = (move: Move): move is Attack => HITS.has(move);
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

type Track = {
  clip: Clip | null;
  time: (wall: number) => number;
  stance: number;
  reach: number;
  /** Extra pitch of one joint, eased in with the advance. */
  aim: number;
  aimWith?: AimWeights;
  /** Per-moment correction that keeps a grip seated. */
  hold?: (wall: number) => { dx: number; aim: number };
};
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
  const grip = track.hold?.(wall);
  const dx = track.stance + pose.root.advance * track.reach + pose.root.shift * placement.scale + (grip?.dx ?? 0);
  const fighter: Fighter = { pose, dx, aim: track.aim * clamp(pose.root.advance, 0, 1) + (grip?.aim ?? 0), aimWith: track.aimWith };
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
  // In water the disturbance is where the surface is, whatever the depth of the foot.
  return anchors.map((a) => [toStage(placement, apply(m[a.joint]!, a.at), fighter.dx)[0], scene.waterY ?? scene.groundY]);
}

/** How long after contact a grip lets go, and how finely it is re-seated. */
const LET_GO_MS = 300;
const HOLD_STEP_MS = 50;
/** How far the grip's pitch may move between two of those. */
const HOLD_DRIFT = 15;

/** Re-seats the grip as both bodies move, from the contact to the settle, then eases it off. */
function holdOn(scene: Scene, actor: Side, mine: Track, theirs: Track, action: Attack): NonNullable<Track["hold"]> {
  const pair = RIGS[scene[actor].species].contacts[action];
  const samples: { dx: number; aim: number }[] = [];
  let from = mine.aim;
  for (let wall = CONTACT_MS; wall <= SETTLE_MS; wall += HOLD_STEP_MS) {
    const me = fighterAt(scene, actor, mine, wall);
    const drift = wall === CONTACT_MS ? Infinity : HOLD_DRIFT;
    const found = seat(scene, actor, me, fighterAt(scene, other(actor), theirs, wall), pair, from, drift);
    from = found.aim;
    samples.push({ dx: found.dx, aim: found.aim - me.aim });
  }
  return (wall) => {
    if (wall <= CONTACT_MS || wall >= SETTLE_MS + LET_GO_MS) return { dx: 0, aim: 0 };
    const at = (Math.min(wall, SETTLE_MS) - CONTACT_MS) / HOLD_STEP_MS;
    const i = Math.floor(at), u = at - i;
    const a = samples[i]!, b = samples[i + 1] ?? a;
    const keep = wall <= SETTLE_MS ? 1 : 1 - (wall - SETTLE_MS) / LET_GO_MS;
    return { dx: (a.dx + (b.dx - a.dx) * u) * keep, aim: (a.aim + (b.aim - a.aim) * u) * keep };
  };
}

/** Shortens a lunge until the strike stays clear of the dodger the whole way. */
function keepClear(scene: Scene, attacker: Side, lunge: Track, dodger: Track) {
  const name = RIGS[scene[attacker].species].contacts.charge.strike[0]!;
  const dir = scene[attacker].dir;
  // Reach only slides the lunge along the ground, so everything else is sampled once.
  const samples = Array.from({ length: BEAT_MS / 50 + 1 }, (_, i) => {
    const wall = i * 50;
    const me = fighterAt(scene, attacker, { ...lunge, reach: 0 }, wall);
    return {
      advance: me.pose.root.advance,
      tip: anchorPoint(scene, attacker, me, name),
      them: fighterPolygons(scene, other(attacker), fighterAt(scene, other(attacker), dodger, wall)),
      need: Math.abs(wall - CONTACT_MS) <= 100 ? 10 : 4,
    };
  });
  const crowded = () => samples.some(({ advance, tip, them, need }) =>
    signedDistance([tip[0] + dir * lunge.reach * advance, tip[1]], them) < need);
  for (let tries = 0; tries < 120 && crowded(); tries++) lunge.reach -= 4;
}

function buildSegment(scene: Scene, spec: SegmentSpec, stance: Record<Side, number>, seed: number): Segment {
  const action = spec.action;
  // With no known actor both sides act the move, and neither is shown winning it.
  const actor = spec.actor ?? "red", target = other(actor);
  const symmetric = spec.actor === null;
  const hitStop = HITS.has(action) ? Math.round(45 + rng(seed)() * 30) : 0;
  const still = (side: Side): Track => ({ clip: null, time: () => 0, stance: stance[side], reach: 0, aim: 0 });
  /** Its contact (or `anchor`) lands on the beat's contact moment. */
  const drive = (side: Side, clip: Clip, anchor = clip.contact.t): Track =>
    ({ ...still(side), clip, time: (wall) => clipTime(clip, wall, hitStop, anchor) });
  /** Starts when the blow has landed and the freeze is over. */
  const react = (side: Side, clip: Clip): Track =>
    ({ ...still(side), clip, time: (wall) => Math.max(0, wall - CONTACT_MS - hitStop) });
  const afloat = (side: Side) => !!scene[side].afloat;
  const clipFor = (side: Side, role: Role) => getClip(scene[side].species, action, role, afloat(side));
  // Travel for approach is a share of the space between the two, not of a solved contact.
  const open = () => Math.max(0, gapBetween(scene, stance));
  /** The travel and pitch that land `side`'s strike on the other, posed by `against` or standing. */
  const solve = (side: Side, clip: Clip, against: Clip | null, move: Attack) => {
    const victim = other(side);
    const pose = samplePose(clip, clip.contact.t);
    const theirs = against ? samplePose(against, against.contact.t) : samplePose(getClip(scene[victim].species, "hit"), 0);
    const pair = RIGS[scene[side].species].contacts[move];
    const found = seat(scene, side, { pose, dx: stance[side], aim: 0 }, { pose: theirs, dx: stance[victim], aim: 0 }, pair);
    return { travel: found.dx - pose.root.shift * scene[side].scale, aim: found.aim, aimWith: pair.aim };
  };

  let actorTrack: Track, targetTrack: Track;
  if (action === "knockdown") {
    actorTrack = still(actor);
    targetTrack = drive(target, getClip(scene[target].species, "knockdown", "actor", afloat(target)));
  } else if (symmetric) {
    const clips = { red: clipFor("red", "actor"), blue: clipFor("blue", "actor") };
    const both = { red: drive("red", clips.red), blue: drive("blue", clips.blue) };
    for (const side of ["red", "blue"] as const) {
      if (action === "approach") both[side].reach = open() * 0.5;
      else if (isAttack(action)) {
        const { travel, aim, aimWith } = solve(side, clips[side], clips[other(side)], action);
        both[side] = { ...both[side], reach: travel / 2, aim, aimWith };
      }
    }
    actorTrack = both.red;
    targetTrack = both.blue;
  } else {
    const clip = clipFor(actor, "actor");
    actorTrack = drive(actor, clip);
    targetTrack = still(target);

    if (action === "approach") {
      actorTrack.reach = open() * (spec.both ? 0.5 : 0.75);
      if (spec.both) targetTrack = { ...drive(target, clipFor(target, "actor")), reach: actorTrack.reach };
    } else if (action === "drive_off") {
      actorTrack.reach = open() * 0.5;
      targetTrack = react(target, clipFor(target, "target"));
    } else if (action === "dodge") {
      // The dodger is highest exactly as the attack arrives.
      const attack = clipFor(target, "target");
      actorTrack = drive(actor, clip, apexOf(clip));
      targetTrack = drive(target, attack);
      const at = { pose: samplePose(clip, 0), dx: stance[actor], aim: 0 };
      const pair = RIGS[scene[target].species].contacts.charge;
      const pose = samplePose(attack, attack.contact.t);
      const found = seat(scene, target, { pose, dx: stance[target], aim: 0 }, at, pair);
      targetTrack = { ...targetTrack, reach: found.dx - pose.root.shift * scene[target].scale, aim: found.aim, aimWith: pair.aim };
      keepClear(scene, target, targetTrack, actorTrack);
    } else if (isAttack(action)) {
      const reaction = clipFor(target, "target");
      const grapple = action === "grapple";
      const { travel, aim, aimWith } = solve(actor, clip, grapple ? reaction : null, action);
      actorTrack = { ...actorTrack, aim, aimWith, reach: grapple ? travel * GRAPPLE_SHARE : travel };
      targetTrack = grapple
        ? { ...drive(target, reaction), reach: travel * (1 - GRAPPLE_SHARE) }
        : react(target, reaction);
      if (grapple) actorTrack.hold = holdOn(scene, actor, actorTrack, targetTrack, action);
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
    if (spec.both || symmetric) dust(when(target), target, "front");
  } else if (action === "retreat" || action === "breakoff") {
    for (const side of symmetric ? (["red", "blue"] as const) : [actor]) {
      dust(when(side, 220), side, "hind");
      dust(when(side), side, "front");
    }
  } else if (action === "drive_off") {
    dust(when(actor), actor, "all");
    dust(when(target, 620), target, "all");
  } else if (action === "charge" || action === "finish") {
    dust(when(actor, actorTrack.clip!.keys[1]!.t), actor, "hind");
    dust(CONTACT_MS + hitStop, actor, "all");
  } else if (action === "bite" || action === "grapple") {
    dust(CONTACT_MS, actor, "front");
  } else if (action === "dodge") {
    dust(when(actor, actorTrack.clip!.keys[1]!.t), actor, "hind");
    dust(when(actor), actor, "all");
    if (!symmetric) dust(CONTACT_MS, target, "front");
  }
  if (action === "finish" || action === "knockdown") dust(when(target) + hitStop, target, "all");

  if (isAttack(action)) {
    const tip = (side: Side) => anchorPoint(scene, side, fighterAt(scene, side, tracks[side], CONTACT_MS),
      RIGS[scene[side].species].contacts[action].strike[0]!);
    // A clash with no named actor sparks between the two.
    const [x, y] = symmetric ? tip("red").map((v, i) => (v + tip("blue")[i]!) / 2) : tip(actor);
    segment.impact = { x: x!, y: y! };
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

export function buildTimeline(scene: Scene, specs: readonly SegmentSpec[], seed: number): Timeline {
  const segments: Segment[] = [];
  const stance: Record<Side, number> = { red: 0, blue: 0 };
  // A retreat needs ground to give up, so a lone retreat starts from the middle.
  const lone = specs.length === 1 ? specs[0]! : null;
  if (lone && (lone.action === "retreat" || lone.action === "breakoff")) {
    const gap = Math.max(0, gapBetween(scene, stance));
    for (const side of lone.actor ? [lone.actor] : (["red", "blue"] as const)) stance[side] = gap * (lone.actor ? 0.7 : 0.4);
  }
  specs.forEach((spec, i) => {
    const segment = buildSegment(scene, spec, stance, spec.seed ?? seed * 101 + i * 17 + 1);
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
  const [hx] = toStage(placement, apply(m[rig.anchors.head!.joint]!, rig.anchors.head!.at), fighter.dx);
  const spread = clamp(placement.scale * 34, 12, 30);
  // Above whatever is highest, so the stars never sit inside a mouth or a leg.
  const top = bounds(fighterPolygons(tl.scene, side, fighter).flat()).minY;
  return [0, 1, 2].map((i) => {
    const angle = time / 190 + (i * Math.PI * 2) / 3;
    const r = spread * 0.3;
    return {
      x: clamp(hx + Math.cos(angle) * spread, r, tl.scene.width - r),
      y: clamp(top - spread * 0.45 + Math.sin(angle) * spread * 0.3, r, tl.scene.groundY),
      r,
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
  const actor = seg.actor ?? "red";
  const dir = tl.scene[actor].dir;

  fx.burst = burstFor(tl, seg, age);
  if (seg.impact && age >= 0 && age < 110) fx.accent = { ...seg.impact, r: fx.burst!.r, dir };
  if (seg.impact) fx.shake = shakeAt(seg.seed + 2, age, dir);

  // Speed dashes trail whoever is lunging: the attacker, and a dodger on the way out.
  const lunges: [Side, number][] = [];
  if (seg.action === "charge" || seg.action === "finish") {
    for (const side of seg.actor ? [seg.actor] : (["red", "blue"] as const)) lunges.push([side, CONTACT_MS]);
  }
  if (seg.action === "dodge") lunges.push([other(actor), CONTACT_MS], [actor, CONTACT_MS]);
  for (const [side, peak] of lunges) {
    const since = wall - (peak - 220);
    if (since < 0 || since > 270) continue;
    const box = bounds(fighterPolygons(tl.scene, side, fighters[side]).flat());
    const retreating = seg.action === "dodge" && (side === actor || !seg.actor);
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
    const target = other(actor);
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
  const loser = other(seg.actor ?? "red");
  if (fall && wall === BEAT_MS) fx.stars = starsFor(tl, loser, fighters[loser], 900);
  return { fighters, fx };
}
