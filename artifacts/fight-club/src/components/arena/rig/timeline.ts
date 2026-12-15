/**
 * What both fighters and every effect are doing at any time of a bout. A timeline is built once from a
 * scene, one segment per beat and a seed; `frameAt` is then a pure function of the playhead's time.
 * Each beat fills one live-bout slot (see clock.ts): wind-up in the approach, contact at 750 ms,
 * follow-through through contact and recoil, the way home in the settle.
 */
import { BEAT_MS, PHASE_MS, readClock, totalMs } from "./clock";
import { getClip } from "./clips";
import { burstPoints, dashLines, dustPuffs, DUST_LIFE, rng, shakeAt, type Line, type Offset, type Puff } from "./effects";
import { chooseGrips, gripTargets, solveHold, type GripPoint, type Hold } from "./grip";
import { apply, bounds, samplePose } from "./pose";
import { RIGS } from "./rigs/registry";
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
  /** Holding on to the other animal, posed by `on`. `mutual` when both hold each other. */
  grip?: { on: Track; points: GripPoint[]; mutual: boolean; back?: GripPoint[] };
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

/** How long before the blow a grip starts to close, and how long after the hold it takes to let go. */
const TAKE_HOLD_MS = 250;
const LET_GO_MS = 300;

/** 0 = the clip alone, 1 = fully holding on. */
function gripWeight(wall: number): number {
  const smooth = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };
  return wall <= SETTLE_MS ? smooth((wall - (CONTACT_MS - TAKE_HOLD_MS)) / TAKE_HOLD_MS) : 1 - smooth((wall - SETTLE_MS) / LET_GO_MS);
}

/** The clip's own fighter: stance, lunge and aim, with no grip. */
function clipFighter(scene: Scene, side: Side, track: Track, wall: number): Fighter {
  const placement = scene[side];
  const pose = track.clip ? samplePose(track.clip, track.time(wall)) : samplePose(getClip(placement.species, "hit"), 0);
  const dx = track.stance + pose.root.advance * track.reach + pose.root.shift * placement.scale;
  return { pose, dx, aim: track.aim * clamp(pose.root.advance, 0, 1), aimWith: track.aimWith };
}

/** The limb angles part way (`w`) from the clip's own to the grip's, each the short way round. */
function closing({ from, to }: Hold, w: number): Record<string, number> {
  const bend: Record<string, number> = {};
  for (const [joint, a] of Object.entries(from)) bend[joint] = a + (((((to[joint]! - a) % 360) + 540) % 360) - 180) * w;
  return bend;
}

/** Closes the fighter's limbs onto its grip points, as far as the grip has taken. */
function holding(scene: Scene, side: Side, fighter: Fighter, grip: NonNullable<Track["grip"]>, wall: number): Fighter {
  const w = gripWeight(wall);
  if (w <= 0) return fighter;
  const anchors = RIGS[scene[side].species].contacts.grapple.strike;
  let held = fighterAt(scene, other(side), grip.on, wall);
  const onto = () => gripTargets(scene, other(side), held, grip.points);
  if (grip.mutual) {
    // Both are moving in on each other, so they split the distance that one of them alone would have to cover.
    const alone = solveHold(scene, side, fighter, anchors, onto()).dx;
    const share = ((alone - fighter.dx) / 2) * w;
    held = { ...held, dx: held.dx + share };
    if (grip.back) {
      // The other is gripping back, which moves its limbs: aim at where that leaves them.
      const theirs = RIGS[scene[other(side)].species].contacts.grapple.strike;
      const mine = gripTargets(scene, side, { ...fighter, dx: fighter.dx + share }, grip.back);
      held = { ...held, bend: closing(solveHold(scene, other(side), held, theirs, mine), w) };
    }
  }
  const hold = solveHold(scene, side, fighter, anchors, onto());
  const bend = closing(hold, w);
  // A mirrored pair would hoist together and end up no closer, so neither leaves its own line.
  return { ...fighter, dx: fighter.dx + (hold.dx - fighter.dx) * w, dy: grip.mutual ? 0 : hold.dy * w, bend };
}

/** The fighter a track describes at a time within the beat, kept inside its own back wall. */
function fighterAt(scene: Scene, side: Side, track: Track, wall: number): Fighter {
  const placement = scene[side];
  const own = clipFighter(scene, side, track, wall);
  const fighter = track.grip ? holding(scene, side, own, track.grip, wall) : own;
  const b = bounds(fighterPolygons(scene, side, fighter).flat());
  const behind = placement.dir === 1 ? -b.minX : b.maxX - scene.width;
  return behind > -2 ? { ...fighter, dx: fighter.dx + behind + 2 } : fighter;
}

/**
 * Gives `side`'s track a grip on the other: picks the points, and lets the lunge end where they are so the
 * last of the approach closes on them.
 */
function takeHold(scene: Scene, side: Side, mine: Track, theirs: Track, mutual: boolean): Track {
  const at = (after: number) => {
    const wall = CONTACT_MS + after;
    return { holder: clipFighter(scene, side, mine, wall), held: fighterAt(scene, other(side), theirs, wall) };
  };
  const grip = { on: theirs, mutual, points: chooseGrips(scene, side, at, at(0).holder.dx) };
  // Each of a mirrored pair reads the other's track as it is, so neither may move its own lunge.
  if (mutual) return { ...mine, grip };
  const own = clipFighter(scene, side, mine, CONTACT_MS);
  const landed = holding(scene, side, own, grip, CONTACT_MS);
  const { advance } = own.pose.root;
  return { ...mine, grip, reach: advance > 0.05 ? mine.reach + (landed.dx - own.dx) / advance : mine.reach };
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

/** How far apart a lunge is first checked, and how close together where the two could have met in between. */
const LOOK_MS = 24, FINEST_MS = 2;
/** The least daylight between the two outlines, in pixels. */
const SKIN = 3;

type Box = ReturnType<typeof bounds>;
/** Margins beyond this are all the same to the search, which only has to tell near from far. */
const FAR = 100;

/** One instant of a dodge, with the attacker where it would be with no lunge at all. */
type Instant = {
  advance: number; need: number; back: number;
  mine: Vec[][]; corners: Vec[]; own: Box[]; tips: Vec[];
  them: Vec[][]; theirs: Vec[]; boxes: Box[];
};

/** How far `corners` slid right by `dx` keep from `polys` beyond `need`, or `best` if nothing comes nearer. */
function daylight(corners: Vec[], dx: number, polys: Vec[][], boxes: Box[], need: number, best: number): number {
  for (const [at, y] of corners) {
    const x = at + dx, reach = best + need;
    // No shape is nearer than its bounding box is, so only the boxes within reach are measured.
    const near = polys.filter((_, i) => {
      const b = boxes[i]!;
      return Math.max(b.minX - x, x - b.maxX, b.minY - y, y - b.maxY) < reach;
    });
    if (near.length) best = Math.min(best, signedDistance([x, y], near) - need);
  }
  return best;
}

const travelled = (a: Vec[], b: Vec[], dx: number) => (a.length === b.length
  ? a.reduce((max, [x, y], i) => Math.max(max, Math.hypot(b[i]![0] + dx - x, b[i]![1] - y)), 0)
  : Infinity);

/**
 * Shortens a lunge until the attacker stays clear of the dodger at every instant, not only at the ones
 * looked at: wherever the two move further between looks than the daylight they had, it looks in between.
 */
function keepClear(scene: Scene, attacker: Side, lunge: Track, dodger: Track) {
  const strikes = RIGS[scene[attacker].species].contacts.charge.strike;
  const { dir } = scene[attacker];
  const seen = new Map<number, Instant>();
  const at = (wall: number) => {
    let found = seen.get(wall);
    if (found) return found;
    // Reach only slides the lunge along the ground, so everything else is worked out once.
    const me = clipFighter(scene, attacker, { ...lunge, reach: 0 }, wall);
    const mine = fighterPolygons(scene, attacker, me);
    const them = fighterPolygons(scene, other(attacker), fighterAt(scene, other(attacker), dodger, wall));
    const back = bounds(mine.flat());
    found = {
      advance: me.pose.root.advance, need: Math.abs(wall - CONTACT_MS) <= 120 ? 10 : 4,
      back: dir === 1 ? back.minX : scene.width - back.maxX,
      mine, corners: mine.flat(), own: mine.map(bounds), tips: strikes.map((name) => anchorPoint(scene, attacker, me, name)),
      them, theirs: them.flat(), boxes: them.map(bounds),
    };
    seen.set(wall, found);
    return found;
  };
  /** How far right the lunge has carried the attacker, its back wall included. */
  const slid = (i: Instant) => dir * Math.max(lunge.reach * i.advance, 2 - i.back);
  const room = (i: Instant) => {
    const dx = slid(i);
    let best = daylight(i.tips, dx, i.them, i.boxes, i.need, FAR);
    best = daylight(i.corners, dx, i.them, i.boxes, SKIN, best);
    return daylight(i.theirs, -dx, i.mine, i.own, SKIN, best);
  };
  /** Where they last met: the first place to look again, which settles most shorter lunges at once. */
  let snag = 0;
  const crowded = (from: number, to: number, before: number, after: number): boolean => {
    if (before < 0 || after < 0) {
      snag = before < 0 ? from : to;
      return true;
    }
    if (to - from <= FINEST_MS) return false;
    const a = at(from), b = at(to);
    const moved = travelled(a.corners, b.corners, slid(b) - slid(a)) + travelled(a.theirs, b.theirs, 0);
    if (before + after >= moved) return false;
    const mid = (from + to) / 2, between = room(at(mid));
    return crowded(from, mid, before, between) || crowded(mid, to, between, after);
  };
  const touches = () => {
    let before = room(at(0));
    for (let from = 0; from < BEAT_MS; from += LOOK_MS) {
      const to = Math.min(BEAT_MS, from + LOOK_MS), after = room(at(to));
      if (crowded(from, to, before, after)) return true;
      before = after;
    }
    return false;
  };
  // With no lunge left there is nothing more to give back.
  while (lunge.reach > 0 && (room(at(snag)) < 0 || touches())) lunge.reach -= 4;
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
  const clipFor = (side: Side, role: Role) => getClip(scene[side].species, action, role, afloat(side), symmetric);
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
        both[side] = action === "grapple" ? { ...both[side], reach: travel / 2 } : { ...both[side], reach: travel / 2, aim, aimWith };
      }
    }
    actorTrack = both.red;
    targetTrack = both.blue;
    if (action === "grapple") {
      actorTrack = takeHold(scene, "red", both.red, both.blue, true);
      targetTrack = takeHold(scene, "blue", both.blue, both.red, true);
      const [red, blue] = [actorTrack.grip!, targetTrack.grip!];
      red.back = blue.points;
      blue.back = red.points;
    }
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
    } else if (action === "grapple") {
      const reaction = clipFor(target, "target");
      const { travel } = solve(actor, clip, reaction, action);
      targetTrack = { ...drive(target, reaction), reach: travel * (1 - GRAPPLE_SHARE) };
      actorTrack = takeHold(scene, actor, { ...actorTrack, reach: travel * GRAPPLE_SHARE }, targetTrack, false);
    } else if (isAttack(action)) {
      const reaction = clipFor(target, "target");
      const { travel, aim, aimWith } = solve(actor, clip, null, action);
      actorTrack = { ...actorTrack, aim, aimWith, reach: travel };
      targetTrack = react(target, reaction);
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
