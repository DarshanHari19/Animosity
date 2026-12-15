/**
 * What both fighters and every effect are doing at any time of a bout. A timeline is built once from a
 * scene, one segment per beat and a seed; `frameAt` is then a pure function of the playhead's time.
 * Each beat fills one live-bout slot (see clock.ts): wind-up in the approach, contact at 750 ms,
 * follow-through through contact and recoil, the way home in the settle.
 */
import { BEAT_MS, PHASE_MS, readClock, totalMs } from "./clock";
import { getClip } from "./clips";
import { CLEARANCE, contactRadius, headway, meetingOf, REACH, type Box, type Zone } from "./ink";
import { burstPoints, dashLines, dustPuffs, DUST_LIFE, rng, shakeAt, type Line, type Offset, type Puff } from "./effects";
import { chooseGrips, GRIP_GIVE, gripTargets, offFloor, hanging, limbAngles, solveHold, type GripPoint, type Hold } from "./grip";
import { apply, bounds, samplePose } from "./pose";
import { RIGS } from "./rigs/registry";
import { behindWall, signedDistance, anchorPoint, fighterMatrices, fighterPolygons, alsoZones, fighterShapes, receiving, seat, strikeZones, toStage, type Fighter, type Scene } from "./scene";
import type { AimWeights, Attack, Clip, Lean, Move, Pose, Role, SegmentSpec, Side, Vec } from "./types";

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
/** How far a clinch rocks, as a share of the stage, and how quickly. */
const SWAY = 0.006, SWAY_MS = 130;
/** The least share of the stage an approach leaves between the two. */
const KEEP_GAP = 0.14;
/**
 * Room, in pixels, an approach leaves for a mirrored attack that follows it. Both attack, so each covers half
 * of the solved travel and half of what the approach left: to reach the 24 px a charge may not fall under,
 * the gap needs twice that on top of what a one-sided attack asks for.
 */
const LUNGE_ROOM = 48;

/** How long before the blow, and after the hit-stop, a strike may be in contact with what it strikes. */
const STRIKE_IN_MS = 100, STRIKE_OUT_MS = 175;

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
  // Spread over the whole settle, and at rest by the beat's last millisecond.
  return Math.min(clip.duration, from + (wall - SETTLE_MS) * ((clip.duration - from) / (BEAT_MS - 1 - SETTLE_MS)));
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
  /**
   * Holding on to the other animal, posed by `on`. When both hold each other, `share` is how far (px) each
   * comes in toward the other: the same for both, so neither's place depends on the other's grip.
   */
  grip?: {
    on: Track; points: GripPoint[]; share?: number;
    /** The other's points on this figure, when some of `points` ride limbs that move to take them. */
    back?: GripPoint[];
    /** How far the holder may be eased back during the hold, where the grip was checked to reach from. */
    give?: number;
    /** The grip as it is first and last held, kept once solved. */
    ends?: Map<number, { then: Fighter } & Solved>;
  };
  /**
   * How far (px) to hold this side back from where its clip would put it, one value per GIVE_STEP of the
   * beat, so the two never paint over each other. One array per side, shared by every copy of its track.
   */
  give: number[];
  /** Set on a blow: all it may give at the instant it lands, so nothing around it can pull it short. */
  landing?: number;
  /** The turns added to its pose while a blow comes in. */
  guard?: Lean;
  /** How long the beat's hit-stop lasts. */
  frozen: number;
  /**
   * The stance it holds or is held in: its contact pose turned by `use`, eased in as the grip takes and kept
   * still while it lasts. Shared by every copy of its track.
   */
  lean: { use: Lean | null };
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

/** Work that can be left and come back to: it pauses every few milliseconds. */
type Work<T> = Generator<void, T, void>;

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
const LET_GO_MS = 650;

/** 0 = the clip alone, 1 = fully holding on. */
function gripWeight(wall: number): number {
  const smooth = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };
  return wall <= SETTLE_MS ? smooth((wall - (CONTACT_MS - TAKE_HOLD_MS)) / TAKE_HOLD_MS) : 1 - smooth((wall - SETTLE_MS) / LET_GO_MS);
}

/** The stances an animal can be caught in: as it braces, head wrenched up, or head forced down. */
const CAUGHT: Lean[] = [
  {}, { j: { neck: -18, head: -16 } }, { j: { neck: 16, head: 14 } },
  // Reared as far as the tallest animal can be without leaving the top of the stage (-14 took the elephant 13 px past it, -12 still 1).
  { rot: -10, j: { neck: -24, head: -20 }, lifted: ["nf", "ff"] }, { j: { neck: 30, head: 26 } },
];

/**
 * The pose part way (`w`) from the clip as it plays into the braced stance: the clip's contact pose turned by
 * `lean`. Tails go on lashing; everything a grip could depend on holds still.
 */
function braced(pose: Pose, clip: Clip, lean: Lean, w: number): Pose {
  if (w <= 0) return pose;
  const at = samplePose(clip, clip.contact.t);
  const mix = (a: number, b: number) => a + (b - a) * w;
  const j: Record<string, number> = {};
  for (const id of new Set([...Object.keys(pose.j), ...Object.keys(at.j), ...Object.keys(lean.j ?? {})])) {
    const live = pose.j[id] ?? 0;
    j[id] = id.startsWith("tail") ? live : mix(live, lean.j?.[id] ?? at.j[id] ?? 0);
  }
  const still = { ...at.root, rot: lean.rot ?? at.root.rot, lift: lean.lift ?? at.root.lift };
  const root = { ...pose.root };
  const rolls = clip.keys.some((k) => (k.root?.sy ?? 1) < 0);
  for (const k of Object.keys(root) as (keyof typeof root)[]) {
    if (!(rolls && (k === "sx" || k === "sy" || k === "lift"))) root[k] = mix(pose.root[k], still[k]);
  }
  // A foot the stance takes up stays up for as long as the stance is on.
  const free = { ...pose.free };
  for (const foot of ["nf", "nh", "ff", "fh"] as const) {
    const live = free[foot] ?? 0;
    // A rolling body goes on turning while it holds, so its feet stay up as long as the clip has them up.
    const held = lean.lifted?.includes(foot) ? 1 : Math.max(at.free?.[foot] ?? 0, rolls ? live : 0);
    if (held || live) free[foot] = mix(live, held);
  }
  return { ...pose, j, root, free };
}

/** A blow this close to the body, in pixels, has got there. */
const REACHED = 2.5;
/** How long a guard takes to come up before the blow, and to drop after the hit-stop. */
const GUARD_MS = 300;

/** The pose with a guard's turns added, as far as `w`. */
function guarded(pose: Pose, guard: Lean, w: number): Pose {
  if (w <= 0) return pose;
  const j = { ...pose.j };
  for (const [id, turn] of Object.entries(guard.j ?? {})) j[id] = (j[id] ?? 0) + turn * w;
  const root = { ...pose.root, rot: pose.root.rot + (guard.rot ?? 0) * w, lift: pose.root.lift + (guard.lift ?? 0) * w };
  return { ...pose, j, root };
}

function guardWeight(wall: number, frozen: number): number {
  const smooth = (u: number) => { const v = clamp(u, 0, 1); return v * v * (3 - 2 * v); };
  return wall <= CONTACT_MS ? smooth((wall - (CONTACT_MS - GUARD_MS)) / GUARD_MS)
    : 1 - smooth((wall - CONTACT_MS - frozen - GUARD_MS) / GUARD_MS);
}

/** The clip's own fighter: stance, lunge and aim, with no grip. */
function clipFighter(scene: Scene, side: Side, track: Track, wall: number): Fighter {
  const placement = scene[side];
  let pose = track.clip ? samplePose(track.clip, track.time(wall)) : samplePose(getClip(placement.species, "hit"), 0);
  if (track.lean.use && track.clip) pose = braced(pose, track.clip, track.lean.use, gripWeight(wall));
  if (track.guard) pose = guarded(pose, track.guard, guardWeight(wall, track.frozen));
  const dx = track.stance + pose.root.advance * track.reach + pose.root.shift * placement.scale;
  return { pose, dx, aim: track.aim * clamp(pose.root.advance, 0, 1), aimWith: track.aimWith };
}

const short = (deg: number) => (((deg % 360) + 540) % 360) - 180;

type Solved = { dx: number; dy: number; hold: Hold };

/** The grip solved outright at `wall`: where the holder must stand and how its limbs must lie. */
function solveAt(scene: Scene, side: Side, own: Fighter, grip: NonNullable<Track["grip"]>, wall: number, holder: Track): Solved {
  const them = other(side);
  const anchors = RIGS[scene[side].species].contacts.grapple.strike;
  const held = fighterAt(scene, them, grip.on, wall, false);
  const { share } = grip;
  let where = share === undefined ? held : { ...held, dx: held.dx + share };
  const back = eased(holder, wall, scene.width);
  if (grip.back && share !== undefined) {
    // The other is gripping back, which moves its limbs: take hold of where that leaves them.
    const mine = gripTargets(scene, side, { ...own, dx: own.dx + share - back }, grip.back);
    const reach = solveHold(scene, them, where, RIGS[scene[them].species].contacts.grapple.strike, mine, where.dx);
    where = { ...where, dy: reach.dy, bend: reach.to };
  }
  const targets = gripTargets(scene, them, where, grip.points);
  // The holder may be eased back from where it would stand, so its limbs are solved from where it will
  // really be; the travel returned is the one before easing, which the caller then takes off again.
  const meant = share === undefined
    ? (back ? solveHold(scene, side, own, anchors, targets).dx : undefined) : own.dx + share;
  const hold = solveHold(scene, side, own, anchors, targets, meant === undefined ? undefined : meant - back);
  let { dy } = hold;
  // A roll turns the whole figure over about its grip, which stays where it is.
  if (own.pose.root.sy < 1) {
    const turned = { ...own, dx: hold.dx, dy: hold.dy, bend: hold.to };
    const m = fighterMatrices(scene, side, turned);
    dy += anchors.reduce((sum, name, i) => sum + targets[i]![1] - anchorPoint(scene, side, turned, name, m)[1], 0) / anchors.length;
  }
  return { dx: hold.dx + back, dy, hold };
}

/**
 * Closes the fighter's limbs onto its grip points, as far as the grip has taken. While it is held the grip is
 * solved afresh at every instant; taking hold and letting go ease between the clip as it plays and the grip
 * as it is first or last held, so a limb never chases a target that is itself on the way.
 */
function holding(scene: Scene, side: Side, track: Track, fighter: Fighter, wall: number): Fighter {
  const w = gripWeight(wall);
  if (w <= 0) return fighter;
  const grip = track.grip!;
  if (w >= 1) {
    const { dx, dy, hold } = solveAt(scene, side, fighter, grip, wall, track);
    return { ...fighter, dx, dy, bend: hold.to };
  }
  const at = wall < CONTACT_MS ? CONTACT_MS : SETTLE_MS;
  let end = grip.ends?.get(at);
  if (!end) {
    const then = clipFighter(scene, side, track, at);
    end = { then, ...solveAt(scene, side, then, grip, at, track) };
    // Forgotten again whenever the easing of either side changes.
    (grip.ends ??= new Map()).set(at, end);
  }
  const { then, dx, dy, hold } = end;
  const live = limbAngles(scene, side, fighter, RIGS[scene[side].species].contacts.grapple.strike);
  const bend: Record<string, number> = {};
  for (const [joint, a] of Object.entries(live)) {
    // The way round is the one the held grip takes from its own clip pose, so it can't flip part way.
    const turn = short(hold.to[joint]! - hold.from[joint]!);
    bend[joint] = a + (turn + short(hold.to[joint]! - a - turn)) * w;
  }
  return { ...fighter, dx: fighter.dx + (dx - then.dx) * w, dy: dy * w, bend };
}

/** The fighter a track describes at a time within the beat, held clear of the other and inside its own back wall. */
function fighterAt(scene: Scene, side: Side, track: Track, wall: number, swaying = true): Fighter {
  const placement = scene[side];
  const own = clipFighter(scene, side, track, wall);
  const held = track.grip ? holding(scene, side, track, own, wall) : own;
  // Caught together, the two sway as one: the same way on screen, which is opposite ways in their own travel.
  const sway = swaying && track.lean.use
    ? placement.dir * scene.width * SWAY * gripWeight(wall)
      * Math.sin(Math.min(wall - CONTACT_MS, Math.max(0, wall - CONTACT_MS - track.frozen)) / SWAY_MS) : 0;
  const back = eased(track, wall, scene.width) - sway;
  const fighter = back ? { ...held, dx: held.dx - back } : held;
  const behind = behindWall(scene, side, fighter);
  return behind > -2 ? { ...fighter, dx: fighter.dx + behind + 2 } : fighter;
}

/** Other distances to try a mutual grip from, as shares of the stage. */
const STRETCH = [0, -0.02, 0.02, -0.045, 0.045];

/** How far a holder may be eased back while it rolls its grip. */
const ROLL_GIVE = 4.5;
/** The most either side of a mutual lock may be eased back while it is held. */
const MAX_GIVE = 6;
/** How far off a dodged strike is kept, and for how long either side of when it would land. */
const MISS_BY = 8.5, MISS_MS = 112;
/** How far short of each other, in pixels, two fighting points may meet. */
const APART = [0, 4, 7];
/** How many pairings of stances a mutual grip may try: on the first look, and on each closer one. */
const QUICK_TRIES = 96, CLOSE_TRIES = 48;

/** How far, in pixels, a fighter reaches above the top of the stage. */
const rise = (scene: Scene, side: Side, f: Fighter): number =>
  Math.max(0, -Math.min(...fighterPolygons(scene, side, f).flat().map((p) => p[1])));

/** How often to look at a rolling hold while it is turned over, in ms. */
const ROLL_LOOK_MS = 60;

/**
 * For a rolling hold, how far the figure still lies over the one it holds anywhere through the roll, given the
 * points it takes; undefined for a hold that doesn't turn over.
 */
function sweeps(scene: Scene, side: Side, mine: Track, theirs: Track): ((points: GripPoint[]) => number) | undefined {
  if (!mine.clip || !mine.clip.quick?.some((q) => q.why === "roll")) return undefined;
  const walls: number[] = [];
  for (let wall = CONTACT_MS; wall <= BEAT_MS; wall += ROLL_LOOK_MS) {
    if (clipFighter(scene, side, mine, wall).pose.root.sy < 0.95) walls.push(wall);
  }
  const pair = RIGS[scene[side].species].contacts.grapple;
  const radius = contactRadius(scene[side].scale) * 0.9;
  const limb = new Set(pair.limb), onto = receiving(scene, other(side), pair.onto, pair.spare);
  return (points) => {
    const grip = { on: theirs, points, give: ROLL_GIVE };
    let worst = 0;
    for (const wall of walls) {
      const own = clipFighter(scene, side, mine, wall);
      const at = solveAt(scene, side, own, grip, wall, mine);
      const turned = { ...own, dx: at.dx, dy: at.dy, bend: at.hold.to };
      const held = fighterAt(scene, other(side), theirs, wall, false);
      const zones: Zone[] = [
        ...pair.strike.map((name) => ({ at: anchorPoint(scene, side, turned, name), r: radius * REACH, by: side, limb, onto })),
        ...alsoZones(scene, side, turned, pair),
      ];
      const a = fighterShapes(scene, side, turned), b = fighterShapes(scene, other(side), held);
      worst = Math.max(worst, -headway(a, b, scene[side].dir, zones), meetingOf(a, b, zones) ? 1 : 0);
    }
    return worst;
  };
}

/**
 * Gives `side`'s track a grip on the other: tries its stances against the ways the other can be caught, keeps
 * the best, and lets the lunge end where the grip is so the last of the approach closes on it.
 */
function* takeHold(scene: Scene, side: Side, mine: Track, theirs: Track): Work<Track> {
  const holds = RIGS[scene[side].species].holds;
  let best: { lean: Lean; caught: Lean; points: GripPoint[]; cost: number } | null = null;
  // Plainer stances first; bounded, and a closer second look only if nothing clean turns up.
  const pairs: { lean: Lean; caught: Lean }[] = [];
  for (let sum = 0; sum < holds.length + CAUGHT.length - 1; sum++) {
    for (let c = 0; c <= Math.min(sum, CAUGHT.length - 1); c++) {
      if (holds[sum - c]) pairs.push({ lean: holds[sum - c]!, caught: CAUGHT[c]! });
    }
  }
  search: for (const { thorough, tries } of [{ thorough: false, tries: QUICK_TRIES }, { thorough: true, tries: CLOSE_TRIES }]) {
    for (const { lean, caught } of pairs.slice(0, tries)) {
      mine.lean.use = lean;
      theirs.lean.use = caught;
      const holder = clipFighter(scene, side, mine, CONTACT_MS), held = fighterAt(scene, other(side), theirs, CONTACT_MS, false);
      const found = yield* chooseGrips(scene, side, holder, held, { thorough, sweep: sweeps(scene, side, mine, theirs) });
      // A stance that rears either animal out of the top of the stage is no stance to take.
      const out = Math.max(rise(scene, side, holder), rise(scene, other(side), held));
      const cost = found.cost + (lean.lift ?? 0) * 0.2 + (out > 0 ? 60 + out * 12 : 0);
      const clean = found.clean && out <= 0;
      if (!best || clean || cost < best.cost) best = { lean, caught, points: found.points, cost };
      if (clean) break search;
    }
  }
  mine.lean.use = best!.lean;
  theirs.lean.use = best!.caught;
  // A rolling hold sweeps the body past what it grips, so it may be eased a little further.
  const give = mine.clip?.quick?.some((q) => q.why === "roll") ? ROLL_GIVE : GRIP_GIVE;
  const grip = { on: theirs, points: best!.points, give };
  const own = clipFighter(scene, side, mine, CONTACT_MS);
  const landed = solveAt(scene, side, own, grip, CONTACT_MS, mine);
  const { advance } = own.pose.root;
  return { ...mine, grip, reach: advance > 0.05 ? mine.reach + (landed.dx - own.dx) / advance : mine.reach };
}

/**
 * Both holding each other: they choose their stances together, and how close to come, splitting the distance
 * so neither is shown pulling the other in.
 */
function* lock(scene: Scene, red: Track, blue: Track): Work<[Track, Track]> {
  const tracks: Record<Side, Track> = { red, blue };
  const holds = (side: Side) => RIGS[scene[side].species].holds;
  const names = (side: Side) => RIGS[scene[side].species].contacts.grapple.strike;
  // Points may not ride the limbs that move to grip, so each side's grip can be solved on its own.
  const limbs = (side: Side) => new Set(names(side)
    .flatMap((n) => hanging(RIGS[scene[side].species], RIGS[scene[side].species].chains[n]!.joints[0])));
  const touch = (side: Side, f: Fighter, still: boolean): Zone[] =>
    strikeZones(scene, side, f, "grapple", contactRadius(scene[side].scale) * 0.9, { clash: true, still });
  // The one with the stiffer limbs has fewer places it can reach from, so it is tried as leader first.
  const flex = (side: Side) => RIGS[scene[side].species].chains[names(side)[0]!]!.joints.length;
  const leaders: Side[] = flex("blue") < flex("red") ? ["blue", "red"] : ["red", "blue"];
  let best: { lead: Side; lean: Record<Side, Lean>; points: Record<Side, GripPoint[]>; share: number; cost: number; give?: number } | null = null;
  // Every pairing of stances, the plainer ones first.
  const pairs: Record<Side, Lean>[] = [];
  for (let sum = 0; sum < holds("red").length + holds("blue").length - 1; sum++) {
    for (let b = 0; b <= Math.min(sum, holds("blue").length - 1); b++) {
      const lean = holds("red")[sum - b];
      if (lean) pairs.push({ red: lean, blue: holds("blue")[b]! });
    }
  }
  /** How far the finished pair must still be eased apart; anything meeting at all counts for something. */
  const overlap = (lead: Side, mine: Fighter, theirs: Fighter) => {
    const follow = other(lead);
    const a = fighterShapes(scene, lead, mine), b = fighterShapes(scene, follow, theirs);
    const zones = [...touch(lead, mine, false), ...touch(follow, theirs, true)];
    return Math.max(-headway(a, b, scene[lead].dir, zones), meetingOf(a, b, zones) ? 1 : -Infinity);
  };
  /** Tries one pairing from one end; true once the two have a clean hold on each other. */
  const attempt = function* (lean: Record<Side, Lean>, lead: Side, stretch: number, thorough: boolean): Work<boolean> {
    red.lean.use = lean.red;
    blue.lean.use = lean.blue;
    const lift = ((lean.red.lift ?? 0) + (lean.blue.lift ?? 0)) * 0.2;
    const follow = other(lead);
    const l = clipFighter(scene, lead, tracks[lead], CONTACT_MS), f = clipFighter(scene, follow, tracks[follow], CONTACT_MS);
    // The leader's point sets how close the two come.
    let first = yield* chooseGrips(scene, lead, l, f, { taken: limbs(follow), theirs: touch(follow, f, true), thorough });
    // Nothing clean at the distance its own reach asks for: try standing a little nearer or further off.
    if (stretch) {
      const dx = first.hold.dx + stretch * scene.width;
      first = yield* chooseGrips(scene, lead, l, f, { fixed: dx, taken: limbs(follow), theirs: touch(follow, f, true), thorough });
    }
    if (best && first.cost + lift >= best.cost) return false;
    const share = (first.hold.dx - l.dx) / 2;
    const reaching = { ...l, dx: l.dx + share, dy: first.hold.dy, bend: first.hold.to };
    const near = { ...f, dx: f.dx + share };
    const second = yield* chooseGrips(scene, follow, near, reaching, { fixed: near.dx, theirs: touch(lead, reaching, true), thorough });
    // Look once more now both have closed their limbs.
    const closed = { ...near, dy: second.hold.dy, bend: second.hold.to };
    const short = overlap(lead, reaching, closed);
    const cost = first.cost + second.cost + lift + (short > 0 ? 60 + short * 12 : 0);
    const points = { [lead]: first.points, [follow]: second.points } as Record<Side, GripPoint[]>;
    if (!best || cost < best.cost) best = { lead, lean, share, points, cost };
    if (!(first.clean && second.clean && short <= 0)) return false;
    best = { lead, lean, share, points, cost };
    return true;
  };
  /**
   * Paw to paw, jaws to jaws: the leader takes hold where the other fights from, braced and still, which
   * leaves them touching each other without either having to search past the other's head. `apart` (px)
   * stops them short of lying one on the other.
   */
  const tips = (lean: Record<Side, Lean>, lead: Side, apart: number) => {
    red.lean.use = lean.red;
    blue.lean.use = lean.blue;
    const follow = other(lead);
    const l = clipFighter(scene, lead, tracks[lead], CONTACT_MS), f = clipFighter(scene, follow, tracks[follow], CONTACT_MS);
    const ends = (side: Side, n: number): GripPoint[] => {
      const rig = RIGS[scene[side].species];
      // Face to face, the one's leading paw is opposite the other's trailing one.
      const theirs = [...names(side)].reverse();
      return Array.from({ length: n }, (_, i) => {
        const { joint, at: [x, y] } = rig.anchors[theirs[i % theirs.length]!]!;
        return { joint, at: [x + apart / scene[side].scale, y] };
      });
    };
    const points = { [lead]: ends(follow, names(lead).length), [follow]: ends(lead, names(follow).length) } as Record<Side, GripPoint[]>;
    const first = solveHold(scene, lead, l, names(lead), gripTargets(scene, follow, f, points[lead]));
    const share = (first.dx - l.dx) / 2;
    const reaching = { ...l, dx: l.dx + share, dy: first.dy, bend: first.to };
    const near = { ...f, dx: f.dx + share };
    const second = solveHold(scene, follow, near, names(follow), gripTargets(scene, lead, reaching, points[follow]), near.dx);
    const closed = { ...near, dy: second.dy, bend: second.to };
    const short = overlap(lead, reaching, closed);
    // How far each must be able to ease back for the two not to paint over each other.
    const give = Math.max(GRIP_GIVE, short / 2 + 2.5);
    // Judged on what would be painted: each point on the other's outline, with slack to hold on from a little back.
    const reaches = (side: Side, mine: Fighter, them: Fighter) => Math.max(...names(side).map((n) =>
      signedDistance(anchorPoint(scene, side, mine, n), fighterPolygons(scene, other(side), them))));
    const stretched = Math.max(
      solveHold(scene, lead, l, names(lead), gripTargets(scene, follow, f, points[lead]), first.dx - give).miss,
      solveHold(scene, follow, near, names(follow), gripTargets(scene, lead, reaching, points[follow]), near.dx - give).miss);
    const gap = Math.max(first.miss, second.miss, scene[lead].afloat ? 0 : first.hoist, scene[follow].afloat ? 0 : second.hoist,
      reaches(lead, reaching, closed), reaches(follow, closed, reaching), stretched - 2);
    const off = Math.max(offFloor(scene, lead, reaching), offFloor(scene, follow, closed));
    const lift = ((lean.red.lift ?? 0) + (lean.blue.lift ?? 0)) * 0.2;
    const eases = short <= MAX_GIVE * 1.5;
    const cost = lift + (gap > 1.5 ? 30 + gap * 12 : gap) + (eases ? Math.max(0, short) : 60 + short * 12)
      + (off > 1.5 ? 60 + off * 12 : 0);
    if (!best || cost < best.cost) best = { lead, lean, share, points, cost, give };
    if (!(gap <= 3 && eases && off <= 1.5)) return false;
    best = { lead, lean, share, points, cost, give };
    return true;
  };
  let locked = false;
  touching: for (const lean of pairs) {
    for (const lead of leaders) {
      for (const apart of APART) {
        locked = tips(lean, lead, apart);
        yield;
        if (locked) break touching;
      }
    }
  }
  // The search is bounded so that preparing a beat stays quick: a first look across the pairings, then a
  // closer one at the best distances, then a little nearer and further off.
  const rounds = [
    { thorough: false, stretches: [0], tries: QUICK_TRIES },
    { thorough: true, stretches: [0], tries: CLOSE_TRIES },
    { thorough: false, stretches: STRETCH.slice(1), tries: CLOSE_TRIES },
  ];
  search: for (const { thorough, stretches, tries } of locked ? [] : rounds) {
    let left = tries;
    for (const lean of pairs) {
      for (const stretch of stretches) {
        for (const lead of leaders) {
          if (yield* attempt(lean, lead, stretch, thorough)) break search;
          if (--left <= 0) continue search;
        }
      }
    }
  }
  red.lean.use = best!.lean.red;
  blue.lean.use = best!.lean.blue;
  const { lead, points, share, give } = best!;
  const gripping = (side: Side): Track => ({
    ...tracks[side],
    grip: { on: tracks[other(side)], points: points[side], share, back: side === lead ? undefined : points[lead], give },
  });
  return [gripping("red"), gripping("blue")];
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

/** How often the two are looked at, and how fast (share of the stage per ms) one may be eased back. */
const GIVE_STEP = 12, GIVE_SLOPE = 0.0007;
/** Either side of a blow the easing may build as fast as a knock: a share of the stage per ms. */
const KNOCK_SLOPE = 0.006;
/** A grapple is eased faster, and by no more than this (px) while the grip is held. */
const GRIP_SLOPE = 0.0012;

/** How far a track is eased back at `wall`, on a stage `width` wide. */
const eased = ({ give, landing, frozen }: Track, wall: number, width: number) => {
  if (!give.length) return 0;
  const at = clamp(wall / GIVE_STEP, 0, give.length - 1), i = Math.floor(at), next = give[i + 1] ?? give[i]!;
  const back = give[i]! + (next - give[i]!) * (at - i);
  if (landing === undefined) return back;
  // By the clock, not by the samples: the instant of the blow asks nothing but its own.
  const away = Math.max(0, CONTACT_MS - wall, wall - CONTACT_MS - frozen);
  return Math.min(back, landing + away * width * KNOCK_SLOPE);
};

/**
 * Fills the tracks' `give` so that the two never paint over each other, save where the blow is meant to land.
 * `order` says who gives ground first; a side against its own wall passes what it can't give to the other.
 * `split` shares it between them, for a move neither is shown winning.
 */
function* holdApart(scene: Scene, tracks: Record<Side, Track>, order: Side[], split: boolean, strikers: Side[], move: Attack | null,
  /** The strike a dodge is getting out of the way of. */
  dodged?: { by: Side; point: string }): Work<void> {
  const gripped = move === "grapple";
  const blow = !!move && !gripped;
  /** The blow is landed, and held, until the hit-stop is over. */
  const landedBy = CONTACT_MS + tracks.red.frozen;
  const count = Math.ceil(BEAT_MS / GIVE_STEP) + 1;
  const need: Record<Side, number[]> = { red: new Array(count).fill(0), blue: new Array(count).fill(0) };
  /** How far the two must be eased apart at `wall`; negative is the daylight between them. */
  const shortAt = (wall: number) => {
    const posed = { red: fighterAt(scene, "red", tracks.red, wall), blue: fighterAt(scene, "blue", tracks.blue, wall) };
    const polys = { red: fighterPolygons(scene, "red", posed.red), blue: fighterPolygons(scene, "blue", posed.blue) };
    // A dodged blow has to be seen to miss, so about the instant it would land its point is kept well off.
    const wide = dodged && Math.abs(wall - CONTACT_MS) <= MISS_MS
      ? MISS_BY - signedDistance(anchorPoint(scene, dodged.by, posed[dodged.by], dodged.point), polys[other(dodged.by)]) : -Infinity;
    const a = fighterShapes(scene, "red", posed.red), b = fighterShapes(scene, "blue", posed.blue);
    // Further apart than anything asks about: the daylight between their boxes is answer enough.
    const daylight = scene.red.dir === 1 ? b.box.minX - a.box.maxX : a.box.minX - b.box.maxX;
    const boxes = [a.box, b.box];
    if (daylight >= scene.width * 0.06) return { short: -daylight, boxes };
    // Ink may meet only while the strike is landing, or while the hold is on.
    const open = gripped ? wall >= CONTACT_MS - TAKE_HOLD_MS && wall <= SETTLE_MS + LET_GO_MS
      : wall >= CONTACT_MS - STRIKE_IN_MS && wall <= landedBy + STRIKE_OUT_MS;
    const zones: Zone[] = !move || !open ? [] : strikers.flatMap((side) => strikeZones(
      scene, side, posed[side], move, contactRadius(scene[side].scale) * 0.9,
      { clash: strikers.length > 1, still: side === "blue" }));
    // Most looks find them apart, which is quick to tell; how far one could slide is only worked out where
    // they meet. A miss is graded, for deciding where to look again.
    const gap = CLEARANCE + 0.5;
    if (!meetingOf(a, b, zones, gap)) {
      // Each grade is no more than the daylight really there, so doubt means looking again.
      const near = [6, scene.width * 0.02, scene.width * 0.04];
      const within = near.findIndex((d) => meetingOf(a, b, zones, gap + d));
      const short = -[0.1, ...near][within < 0 ? near.length : within]!;
      return { short: wide > 0 ? wide : short, boxes };
    }
    const slide = -headway(a, b, scene.red.dir, zones, gap, scene.width * 0.06);
    return { short: Math.max(wide > 0 ? wide : -Infinity, slide > 0 ? slide : meetingOf(a, b, zones) ? 1.5 : slide), boxes };
  };
  /** Records at sample `i` what each side must give, on top of what it already is giving where looked. */
  const give = (i: number, { short, boxes }: ReturnType<typeof shortAt>, already: Record<Side, number> = { red: 0, blue: 0 }) => {
    if (!(short > 0)) return false;
    const room = (side: Side) => {
      const b = boxes[side === "red" ? 0 : 1]!;
      return Math.max(0, (scene[side].dir === 1 ? b.minX : scene.width - b.maxX) - 2);
    };
    let left = short + 0.5, more = false;
    const knocked = blow && i * GIVE_STEP > landedBy;
    const giving = knocked ? [...order].reverse() : order;
    giving.forEach((side, turn) => {
      const rest = giving.slice(turn + 1).reduce((sum, s) => sum + room(s), 0);
      const share = (split || knocked) && !turn ? Math.max(left / 2, left - rest) : left;
      const given = Math.min(share, room(side));
      if (given > 0.25 && already[side] + given > need[side][i]!) {
        need[side][i] = already[side] + given;
        more = true;
      }
      left -= given;
    });
    return more;
  };
  /** What the blow itself asks of each, measured at the instant it lands and before anyone has moved. */
  const atContact = blow ? Math.max(0, shortAt(CONTACT_MS).short) : 0;
  const asked = (turn: number) => (atContact > 0 ? (split ? atContact / 2 : turn ? 0 : atContact) + 0.5 : 0);
  // Looked at every other step, and every few ms between wherever the two are close, so a fast swing that
  // passes through between two looks isn't missed.
  const close = scene.width * 0.06;
  const quickly = (from: number, to: number) => (["red", "blue"] as const).some((side) => {
    const { clip, time } = tracks[side];
    return !!clip?.quick?.some((q) => time(from) <= q.to && time(to) >= q.from);
  });
  const near = new Set<number>();
  let before = shortAt(0);
  give(0, before);
  for (let i = 2; i < count + 1; i += 2) {
    const at = Math.min(i, count - 1);
    const now = shortAt(Math.min(BEAT_MS, at * GIVE_STEP));
    give(at, now);
    const moved = Math.max(...now.boxes.flatMap((box, side) => (Object.keys(box) as (keyof Box)[])
      .map((edge) => Math.abs(box[edge] - before.boxes[side]![edge]))));
    const nearest = Math.max(before.short, now.short);
    if (nearest > -Math.min(close, moved * 1.5 + 4)) {
      for (const part of quickly((i - 2) * GIVE_STEP, at * GIVE_STEP) ? [0.25, 0.5, 0.75] : [0.5]) {
        const between = shortAt(Math.min(BEAT_MS, (i - 2 + 2 * part) * GIVE_STEP));
        give(i - 2, between);
        give(i - 1, between);
        give(at, between);
      }
      if (nearest > -6) near.add(i - 2).add(i - 1);
    }
    before = now;
    yield;
  }
  // Everything starts moving again at once when the hit-stop ends, which is its own brief chance to collide.
  if (blow) for (const wall of [landedBy + 1, landedBy + 5]) {
    const i = Math.floor(wall / GIVE_STEP), now = shortAt(wall);
    give(i, now);
    give(i + 1, now);
  }
  const slope = scene.width * (gripped ? GRIP_SLOPE : GIVE_SLOPE) * GIVE_STEP;
  // Nothing before or after a blow may pull it short of where it lands.
  if (blow) order.forEach((side, turn) => { tracks[side].landing = asked(turn); });
  const ease = () => {
    for (const side of order) {
      const n = need[side], into = tracks[side].give;
      into.length = 0;
      if (tracks[side].grip) tracks[side].grip!.ends = undefined;
      if (!n.some((v) => v > 0)) continue;
      // What is needed at one look is taken to be needed up to its neighbours too.
      const out = n.map((v, i) => Math.max(v, n[i - 1] ?? 0, n[i + 1] ?? 0));
      const smooth = () => {
        for (let i = 1; i < count; i++) out[i] = Math.max(out[i]!, out[i - 1]! - slope);
        for (let i = count - 2; i >= 0; i--) out[i] = Math.max(out[i]!, out[i + 1]! - slope);
      };
      smooth();
      // Level across the hit-stop, where both are meant to be frozen.
      const { frozen } = tracks[side];
      if (frozen) {
        const from = Math.floor(CONTACT_MS / GIVE_STEP), to = Math.ceil((CONTACT_MS + frozen) / GIVE_STEP);
        const top = Math.max(...out.slice(from, to + 1));
        out.fill(top, from, to + 1);
        smooth();
      }
      // While a grip is held nothing may open it: the ease in and out stops short of the hold.
      const held = tracks[side].grip?.give ?? GRIP_GIVE;
      if (gripped) for (let i = 0; i < count; i++) {
        const wall = i * GIVE_STEP;
        const outside = Math.max(0, CONTACT_MS - wall, wall - SETTLE_MS) / GIVE_STEP;
        out[i] = Math.min(out[i]!, held + outside * slope);
      }
      out[count - 2] = out[count - 1] = Math.max(out[count - 2]!, out[count - 1]!);
      into.push(...out);
    }
  };
  ease();
  // Then the finished poses are looked at again wherever the two were close, and whatever still touches is
  // given on top: easing one side moves what it reaches with, so one pass isn't always enough.
  let again: Iterable<number> = near;
  for (let pass = 0; pass < 2; pass++) {
    const changed = new Set<number>();
    for (const i of again) {
      // Where neither has been eased, the poses are the ones already looked at.
      if (!tracks.red.give[i] && !tracks.blue.give[i]) continue;
      yield;
      for (const part of quickly(i * GIVE_STEP, (i + 1) * GIVE_STEP) ? [0.25, 0.75] : [0.5]) {
        const wall = Math.min(BEAT_MS, (i + part) * GIVE_STEP);
        const now = shortAt(wall);
        if (!(now.short > 0.4)) continue;
        const already = { red: eased(tracks.red, wall, scene.width), blue: eased(tracks.blue, wall, scene.width) };
        const here = give(i, now, already), next = give(i + 1, now, already);
        if (here || next) changed.add(Math.max(0, i - 1)).add(i).add(i + 1);
      }
    }
    if (!changed.size) break;
    ease();
    again = changed;
  }
}

function* buildSegment(scene: Scene, spec: SegmentSpec, stance: Record<Side, number>, seed: number, reserve = 0): Work<Segment> {
  const action = spec.action;
  // With no known actor both sides act the move, and neither is shown winning it.
  const actor = spec.actor ?? "red", target = other(actor);
  const symmetric = spec.actor === null;
  const hitStop = hitStopOf(action, seed);
  const gives: Record<Side, number[]> = { red: [], blue: [] };
  const still = (side: Side): Track => ({ clip: null, time: () => 0, stance: stance[side], reach: 0, aim: 0, give: gives[side], frozen: hitStop, lean: { use: null } });
  /** Its contact (or `anchor`) lands on the beat's contact moment. */
  const drive = (side: Side, clip: Clip, anchor = clip.contact.t): Track =>
    ({ ...still(side), clip, time: (wall) => clipTime(clip, wall, hitStop, anchor) });
  /** Starts when the blow has landed and the freeze is over. */
  const react = (side: Side, clip: Clip): Track =>
    ({ ...still(side), clip, time: (wall) => Math.max(0, wall - CONTACT_MS - hitStop) });
  const afloat = (side: Side) => !!scene[side].afloat;
  const clipFor = (side: Side, role: Role) => getClip(scene[side].species, action, role, afloat(side), symmetric);
  // Travel for approach is a share of the space between the two, not of a solved contact, and leaves
  // enough between them for the next lunge to be seen.
  const open = () => Math.max(0, gapBetween(scene, stance) - scene.width * KEEP_GAP - (action === "approach" ? reserve : 0));
  /** The travel and pitch that land `side`'s strike on the other, posed by `against` or standing. */
  const solve = (side: Side, clip: Clip, against: Clip | null, move: Attack) => {
    const victim = other(side);
    const pose = samplePose(clip, clip.contact.t);
    const theirs = against ? samplePose(against, against.contact.t) : samplePose(getClip(scene[victim].species, "hit"), 0);
    const pair = RIGS[scene[side].species].contacts[move];
    /** The strike seated on the victim as `guard` has it, and how far short of the body it stops. */
    const seated = (guard: Lean | undefined) => {
      const held = { pose: guard ? guarded(theirs, guard, 1) : theirs, dx: stance[victim], aim: 0 };
      const found = seat(scene, side, { pose, dx: stance[side], aim: 0 }, held, pair);
      const at = anchorPoint(scene, side, { pose, dx: found.dx, aim: found.aim, aimWith: pair.aim }, pair.strike[0]!);
      return { found, guard, short: signedDistance(at, fighterPolygons(scene, victim, held)) };
    };
    // Plain first; a guard is taken up only where the blow can't get there otherwise. A grip has its own stances.
    let best = seated(undefined);
    for (const guard of move === "grapple" || against ? [] : RIGS[scene[victim].species].guards ?? []) {
      if (best.short <= REACHED) break;
      const next = seated(guard);
      if (next.short < best.short) best = next;
    }
    return { travel: best.found.dx - pose.root.shift * scene[side].scale, aim: best.found.aim, aimWith: pair.aim, guard: best.guard };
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
    if (action === "grapple") [actorTrack, targetTrack] = yield* lock(scene, both.red, both.blue);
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
    } else if (action === "grapple") {
      const reaction = clipFor(target, "target");
      const { travel } = solve(actor, clip, reaction, action);
      targetTrack = { ...drive(target, reaction), reach: travel * (1 - GRAPPLE_SHARE) };
      actorTrack = yield* takeHold(scene, actor, { ...actorTrack, reach: travel * GRAPPLE_SHARE }, targetTrack);
    } else if (isAttack(action)) {
      const reaction = clipFor(target, "target");
      const { travel, aim, aimWith, guard } = solve(actor, clip, null, action);
      actorTrack = { ...actorTrack, aim, aimWith, reach: travel };
      targetTrack = { ...react(target, reaction), guard };
    }
  }

  const tracks = { [actor]: actorTrack, [target]: targetTrack } as Record<Side, Track>;
  const segment: Segment = { ...spec, start: 0, hitStop, tracks, seed, dust: [], impact: null };

  const sides: Side[] = symmetric ? ["red", "blue"] : [actor, target];
  yield* holdApart(scene, tracks, sides, symmetric, symmetric ? ["red", "blue"] : [actor], isAttack(action) ? action : null,
    action === "dodge" && !symmetric ? { by: target, point: RIGS[scene[target].species].contacts.charge.strike[0]! } : undefined);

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

/** How long a blow freezes the beat it lands in. */
const hitStopOf = (action: SegmentSpec["action"], seed: number) => (HITS.has(action) ? Math.round(45 + rng(seed)() * 30) : 0);

/** The unsolved part of each timeline: how far it has got, and the work that takes it one pause further. */
const progress = new WeakMap<Timeline, { done: number; step(): void }>();

/** The room beat `i` must leave if the first beat after the approaches that follow it is a mirrored attack. */
function roomAfter(specs: readonly SegmentSpec[], i: number): number {
  if (specs[i]!.action !== "approach") return 0;
  const next = specs.slice(i + 1).find((s) => s.action !== "approach");
  return next && next.actor === null && isAttack(next.action) ? LUNGE_ROOM : 0;
}

/**
 * The bout, solved only as it is asked for: a segment's tracks are worked out the first time they are read,
 * along with every beat before it, since each starts where the last one left the two.
 */
export function buildTimeline(scene: Scene, specs: readonly SegmentSpec[], seed: number): Timeline {
  const segments: Segment[] = [];
  const stance: Record<Side, number> = { red: 0, blue: 0 };
  // A retreat needs ground to give up, so a lone retreat starts from the middle.
  const lone = specs.length === 1 ? specs[0]! : null;
  if (lone && (lone.action === "retreat" || lone.action === "breakoff")) {
    const gap = Math.max(0, gapBetween(scene, stance));
    for (const side of lone.actor ? [lone.actor] : (["red", "blue"] as const)) stance[side] = gap * (lone.actor ? 0.7 : 0.4);
  }
  const solved: Segment[] = [];
  const seedOf = (i: number) => specs[i]!.seed ?? seed * 101 + i * 17 + 1;
  let current: Work<Segment> | null = null;
  const state = {
    done: 0,
    step() {
      const i = state.done;
      current ??= buildSegment(scene, specs[i]!, stance, seedOf(i), roomAfter(specs, i));
      const next = current.next();
      if (!next.done) return;
      current = null;
      const segment = next.value;
      segment.start = i * BEAT_MS;
      for (const side of ["red", "blue"] as const) stance[side] = fighterAt(scene, side, segment.tracks[side], BEAT_MS).dx;
      solved.push(segment);
      state.done++;
    },
  };
  const solve = (i: number) => {
    while (state.done <= i) state.step();
    return solved[i]!;
  };
  specs.forEach((spec, i) => {
    segments.push({
      ...spec, seed: seedOf(i), start: i * BEAT_MS, hitStop: hitStopOf(spec.action, seedOf(i)),
      get tracks() { return solve(i).tracks; },
      get dust() { return solve(i).dust; },
      get impact() { return solve(i).impact; },
    });
  });
  const tl = { scene, segments, total: totalMs(specs.length) };
  progress.set(tl, state);
  return tl;
}

/** How many beats of a timeline are solved. */
export const preparedBeats = (tl: Timeline) => progress.get(tl)!.done;

/**
 * Solves the rest of a timeline a few milliseconds at a time, beat by beat in playing order. Drive it as
 * slowly as you like; asking for a frame further on simply finishes what is needed first.
 */
export function* preparing(tl: Timeline): Work<void> {
  const state = progress.get(tl)!;
  while (state.done < tl.segments.length) {
    state.step();
    yield;
  }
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
/** Both standing where the bout begins, which needs nothing solved. */
export function idleFrame(tl: Timeline): Frame {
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
