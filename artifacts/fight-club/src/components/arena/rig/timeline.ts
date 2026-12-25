/**
 * What both fighters and every effect are doing at any time of a bout. A timeline is built once from a
 * scene, one segment per beat and a seed; `frameAt` is then a pure function of the playhead's time.
 * Each beat fills one live-bout slot (see clock.ts): wind-up in the approach, contact at 750 ms,
 * follow-through through contact and recoil, the way home in the settle.
 */
import { BEAT_MS, PHASE_MS, readClock, totalMs } from "./clock";
import { getClip } from "./clips";
import { headway, shapes } from "./ink";
import { burstPoints, dashLines, dustPuffs, DUST_LIFE, rng, SHAKE_MAX, shakeAt, type Line, type Offset, type Puff } from "./effects";
import { gripTargets, limbAngles, solveHold, type GripPoint, type Hold } from "./grip";
import { cellFor, LOCKS, lockArm, lockLow, lockStance } from "./holds";
import { OUTLINE } from "./rig-art";
import { apply, bounds, extremes, samplePose } from "./pose";
import { RIGS } from "./rigs/registry";
import { behindWall, beyondFront, ceilingAt, KEEP_GAP, LUNGE_ROOM, anchorPoint, fighterMatrices, fighterPolygons, fighterShapes, strikePoint, toStage, type Fighter, type Scene } from "./scene";
import { blowFor, pitchFor, placeStrike } from "./strikes";
import type { AimWeights, Attack, Clip, Contact, Lean, Move, Pose, Rig, Role, SegmentSpec, Side, Vec } from "./types";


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
/** How far a holder stands back from its grip, in px; each of two in a lock-up, half of it. */
const HOLD_OFF = 6;
const LOCK_OFF = 1.5;
/** How far a clinch rocks, as a share of the stage, and how quickly. */
const SWAY = 0.006, SWAY_MS = 130;
/** How far apart a second gripping anchor sits from the first when both press the same place. */
const PAWS_APART = 5;

/** When the blow lands, in every beat. */
export const CONTACT_MS = PHASE_MS;
const SETTLE_MS = BEAT_MS - PHASE_MS;

/**
 * Clip time at `wall` ms into a beat, with the clip's `anchor` (its contact) pinned to CONTACT_MS and held
 * there for the hit-stop. Wind-ups play at their own speed unless they are too long for the approach.
 */
export function clipTime(clip: Clip, wall: number, hitStop: number, anchor = clip.contact.t, apart = 0): number {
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
  // Spread over the whole settle, and at rest by the beat's last millisecond; after a hold, at rest in `apart` ms.
  return Math.min(clip.duration, from + (wall - SETTLE_MS) * ((clip.duration - from) / (apart || BEAT_MS - 1 - SETTLE_MS)));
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
  /** Holding on to the other animal, posed by `on`, at `points` of its body, or at `fixed` places of the stage. */
  grip?: {
    on: Track; points: GripPoint[]; fixed?: Vec[];
    /** How far the holder stands back from where its anchors meet the grip points, in px: faces keep clear. */
    off?: number;
    /** The share of its full stretch a limb grips at, where not the usual: 1 is at arm's length. */
    arm?: number;
    /** The grip as it is first and last held, kept once solved. */
    ends?: Map<number, { then: Fighter } & Solved>;
  };
  /** How long the beat's hit-stop lasts. */
  frozen: number;
  /** The beat can shake the stage (a blow or a fall): its fighters are kept that much further inside their back wall. */
  shaky?: boolean;
  /**
   * Neutral beat: forward travel to the contact follows `together`, one curve for both sides, instead of each clip's own
   * advance, so that neither is seen to lead or to arrive first.
   */
  together?: boolean;
  /** How far, in px, it eases back from the one it struck once the hit-stop is over: until the settle, when it goes home. */
  back?: number;
  /**
   * The stance it holds or is held in: its contact pose turned by `use`, eased in as the grip takes and kept
   * still while it lasts. Shared by every copy of its track.
   */
  lean: { use: Lean | null; /** The one held turns its joints into the stance over twice the time the holder takes to close on it. */ early?: boolean };
};
type DustEvent = { t: number; side: Side; feet: Vec[]; seed: number; size: number };
export type Segment = SegmentSpec & {
  start: number;
  hitStop: number;
  tracks: Record<Side, Track>;
  seed: number;
  dust: DustEvent[];
  impact: { x: number; y: number } | null;
  /** The one a hold paints over the other, if it does. */
  front?: Side;
};
export type Timeline = { scene: Scene; segments: Segment[]; total: number };

/** Work that can be left and come back to: it pauses every few milliseconds. */
type Work<T> = Generator<void, T, void>;

export type Fx = {
  burst: { x: number; y: number; r: number; age: number; points: Vec[]; inner: Vec[] } | null;
  /** `dir` is the way the slash leans: toward the striker's opponent, or `0` for an upright one when nobody struck (a mirror match). */
  accent: { x: number; y: number; r: number; dir: 1 | -1 | 0 } | null;
  dashes: Line[];
  dust: Puff[];
  stars: { x: number; y: number; r: number }[];
  shake: Offset;
};
/** `front` is the one painted over the other, or null for the usual order (blue over red). */
export type Frame = { fighters: Record<Side, Fighter>; fx: Fx; front: Side | null };

const other = (s: Side): Side => (s === "red" ? "blue" : "red");
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * How a grip is taken and let go. The two are not done in one move: the stance (the joints and the way the body is
 * turned) is taken up first, while they are still apart, and only then do they close; and on the way out they are
 * pulled apart first, and only then does the stance unwind. Otherwise the two are close while the braced limbs and
 * heads move through each other.
 */
const TAKE_HOLD_MS = 250;
/** The stance is taken up this long before the closing starts. */
const BRACE_LEAD_MS = 0;
const LEAD_STRETCH = 1;
/** After the hold, the two are apart in this long, and the stance is let go of from this long in, over the rest of LET_GO_MS. */
export const APART_MS = 700;
const UNWIND_AFTER_MS = 80;
const LET_GO_MS = 740;

const smooth = (u: number) => { const v = Math.min(1, Math.max(0, u)); return v * v * (3 - 2 * v); };
/** A push: speed builds over the first quarter, holds, and eases off over the last quarter. Its fastest is 1.33 times its average (a smoothstep's is 1.5). */
const push = (u: number) => {
  const v = Math.min(1, Math.max(0, u)), r = 0.25, speed = 1 / (1 - r);
  return v < r ? (0.5 * speed * v * v) / r : v > 1 - r ? 1 - (0.5 * speed * (1 - v) * (1 - v)) / r : speed * (v - r / 2);
};

/** How far along its way to the contact two neutral fighters both are, 0 to 1, `wall` ms into the beat: gathering, then at speed into the blow. */
const together = (wall: number) => {
  const u = clamp(wall / CONTACT_MS, 0, 1);
  return u * u * (2 - u);
};

/** After a blow, the two come apart in this long, and stay so until the settle takes them home. */
const RECOIL_MS = 220;
/** How much of its `back` a fighter has taken at `wall`: 0 at the blow, 1 through the recoil, 0 again, exactly, by the beat's last millisecond, as the clip is. */
const recoiled = (wall: number, frozen: number) =>
  smooth((wall - CONTACT_MS - frozen) / RECOIL_MS) * (1 - smooth((wall - SETTLE_MS) / (BEAT_MS - 1 - SETTLE_MS)));
/** The clearance a striker leaves between its tip and the front of what it struck once it has backed off, in px. */
const BACK_GAP = 2;

/** 0 = the clip alone, 1 = fully holding on: `pos` for where the two stand and the limbs that grip, `pose` for the stance. */
function gripWeights(wall: number, slow = 1): { pos: number; pose: number } {
  if (wall <= SETTLE_MS) {
    const from = CONTACT_MS - TAKE_HOLD_MS * slow;
    // The one held takes its stance over twice as long, so it already starts early.
    const lead = slow > 1 ? 0 : BRACE_LEAD_MS;
    return { pos: smooth((wall - from) / (TAKE_HOLD_MS * slow)), pose: smooth((wall - (from - lead)) / (TAKE_HOLD_MS * slow + lead * LEAD_STRETCH)) };
  }
  return { pos: 1 - push((wall - SETTLE_MS) / APART_MS), pose: 1 - push((wall - SETTLE_MS - UNWIND_AFTER_MS) / (LET_GO_MS - UNWIND_AFTER_MS)) };
}
const gripWeight = (wall: number, slow = 1) => gripWeights(wall, slow).pos;

/**
 * The pose part way (`w`) from the clip as it plays into the braced stance: the clip's contact pose turned by
 * `lean`. Tails go on lashing; everything a grip could depend on holds still.
 */
function braced(pose: Pose, clip: Clip, lean: Lean, w: number, turned = w): Pose {
  if (w <= 0 && turned <= 0) return pose;
  // How far it advances and shifts goes with where they stand (`w`); every other turn of the body with the stance (`turned`).
  const at = samplePose(clip, clip.contact.t);
  const j: Record<string, number> = {};
  for (const id of new Set([...Object.keys(pose.j), ...Object.keys(at.j), ...Object.keys(lean.j ?? {})])) {
    const live = pose.j[id] ?? 0;
    j[id] = id.startsWith("tail") ? live : live + ((lean.j?.[id] ?? at.j[id] ?? 0) - live) * turned;
  }
  const still = { ...at.root, rot: lean.rot ?? at.root.rot, lift: lean.lift ?? at.root.lift };
  const root = { ...pose.root };
  const rolls = clip.keys.some((k) => (k.root?.sy ?? 1) < 0);
  for (const k of Object.keys(root) as (keyof typeof root)[]) {
    const by = k === "advance" ? w : k === "shift" ? w : turned;
    if (!(rolls && (k === "sx" || k === "sy" || k === "lift"))) root[k] = pose.root[k] + (still[k] - pose.root[k]) * by;
  }
  // A foot the stance takes up stays up for as long as the stance is on.
  const free = { ...pose.free };
  for (const foot of ["nf", "nh", "ff", "fh"] as const) {
    const live = free[foot] ?? 0;
    // A rolling body goes on turning while it holds, so its feet stay up as long as the clip has them up.
    const held = lean.lifted?.includes(foot) ? 1 : Math.max(at.free?.[foot] ?? 0, rolls ? live : 0);
    if (held || live) free[foot] = live + (held - live) * turned;
  }
  return { ...pose, j, root, free };
}

/** The clip's own fighter: stance, lunge and aim, with no grip. */
function clipFighter(scene: Scene, side: Side, track: Track, wall: number): Fighter {
  const placement = scene[side];
  let pose = track.clip ? samplePose(track.clip, track.time(wall)) : samplePose(getClip(placement.species, "hit"), 0);
  if (track.lean.use && track.clip) pose = braced(pose, track.clip, track.lean.use, gripWeights(wall).pos, gripWeights(wall, track.lean.early ? 2 : 1).pose);
  // A neutral beat goes to the contact on the shared curve, scaled to where its own clip stands at contact, so the two join up exactly.
  const advance = track.together && track.clip && wall <= CONTACT_MS ? together(wall) * samplePose(track.clip, track.clip.contact.t).root.advance : pose.root.advance;
  const dx = track.stance + advance * track.reach + pose.root.shift * placement.scale - (track.back ?? 0) * recoiled(wall, track.frozen);
  return { pose, dx, aim: track.aim * clamp(pose.root.advance, 0, 1), aimWith: track.aimWith };
}

const short = (deg: number) => (((deg % 360) + 540) % 360) - 180;

type Solved = { dx: number; dy: number; hold: Hold };

/** The grip solved outright at `wall`: where the holder must stand and how its limbs must lie. */
function solveAt(scene: Scene, side: Side, own: Fighter, grip: NonNullable<Track["grip"]>, wall: number, holder: Track): Solved {
  const them = other(side);
  const anchors = RIGS[scene[side].species].contacts.grapple.strike;
  const targets = grip.fixed ?? gripTargets(scene, them, fighterAt(scene, them, grip.on, wall, false), grip.points);
  const hold = solveHold(scene, side, own, anchors, targets, undefined, grip.arm);
  // A fighter's dx is its own travel, forward toward the other.
  const back = grip.off ?? 0;
  let { dy } = hold;
  // A roll turns the whole figure over about its grip, which stays where it is.
  if (own.pose.root.sy < 1) {
    const turned = { ...own, dx: hold.dx, dy: hold.dy, bend: hold.to };
    const m = fighterMatrices(scene, side, turned);
    dy += anchors.reduce((sum, name, i) => sum + targets[i]![1] - anchorPoint(scene, side, turned, name, m)[1], 0) / anchors.length;
  }
  return { dx: hold.dx - back, dy, hold };
}

/**
 * Closes the fighter's limbs onto its grip points, as far as the grip has taken. While it is held the grip is
 * solved afresh at every instant; taking hold and letting go ease between the clip as it plays and the grip
 * as it is first or last held, so a limb never chases a target that is itself on the way.
 */
function holding(scene: Scene, side: Side, track: Track, fighter: Fighter, wall: number): Fighter {
  const { pos: w } = gripWeights(wall);
  const { pose: turned } = gripWeights(wall, track.lean.early ? 2 : 1);
  if (w <= 0 && turned <= 0) return fighter;
  const grip = track.grip!;
  if (w >= 1 && turned >= 1) {
    const { dx, dy, hold } = solveAt(scene, side, fighter, grip, wall, track);
    return { ...fighter, dx, dy, bend: hold.to };
  }
  const at = wall < CONTACT_MS ? CONTACT_MS : SETTLE_MS;
  let end = grip.ends?.get(at);
  if (!end) {
    const then = clipFighter(scene, side, track, at);
    end = { then, ...solveAt(scene, side, then, grip, at, track) };
    (grip.ends ??= new Map()).set(at, end);
  }
  const { then, dx, dy, hold } = end;
  const live = limbAngles(scene, side, fighter, RIGS[scene[side].species].contacts.grapple.strike);
  const bend: Record<string, number> = {};
  for (const [joint, a] of Object.entries(live)) {
    // The way round is the one the held grip takes from its own clip pose, so it can't flip part way.
    const turn = short(hold.to[joint]! - hold.from[joint]!);
    bend[joint] = a + (turn + short(hold.to[joint]! - a - turn)) * turned;
  }
  return { ...fighter, dx: fighter.dx + (dx - then.dx) * w, dy: dy * w, bend };
}

/**
 * How far inside its back wall a fighter's body is kept, in px: its outline and a little over, and where the beat can shake
 * the stage (a blow or a fall) the most a shake moves it, with a margin.
 */
const wallGap = (track: Track) => OUTLINE / 2 + (track.shaky ? 2 + SHAKE_MAX.x : 0.5);

/** The fighter a track describes at a time within the beat, held clear of the other and inside its own back wall. */
function fighterAt(scene: Scene, side: Side, track: Track, wall: number, swaying = true, fit = false): Fighter {
  const placement = scene[side];
  const own = clipFighter(scene, side, track, wall);
  const held = track.grip ? holding(scene, side, track, own, wall) : own;
  // Caught together, the two sway as one: the same way on screen, which is opposite ways in their own travel.
  const sway = swaying && track.lean.use
    ? placement.dir * scene.width * SWAY * gripWeight(wall)
      * Math.sin(Math.max(0, Math.min(wall - CONTACT_MS, wall - CONTACT_MS - track.frozen)) / SWAY_MS) : 0;
  const fighter = sway ? { ...held, dx: held.dx + sway } : held;
  const gap = wallGap(track);
  const inside = (f: Fighter): Fighter => {
    const back = behindWall(scene, side, f);
    const walled = back > -gap ? { ...f, dx: f.dx + back + gap } : f;
    // A figure turned about, running away, has its front where its back was: it may not go off the far edge either.
    const past = beyondFront(scene, side, walled) + gap;
    return past > 0 ? { ...walled, dx: walled.dx - past } : walled;
  };
  const ahead = inside(fighter);
  const level = scene[side].afloat ? floated(scene, side, ahead) : ahead;
  // Only the frames that are shown are fitted under the caption: the searches that place blows and grips look at the pose as authored.
  // Easing a pose toward standing moves its ends a little, so a fitted frame is held inside its walls once more.
  if (!fit) return level;
  const fitted = fitFrame(scene, side, level);
  return fitted === level ? level : inside(fitted);
}

/** A figure afloat that would hang below the bottom of the stage rides up the stage by as much as it hangs. */
function floated(scene: Scene, side: Side, f: Fighter): Fighter {
  const p = scene[side];
  const m = fighterMatrices(scene, side, f);
  const { pts, joints } = extremes(RIGS[p.species], f.pose.eyes);
  let low = -Infinity;
  for (let i = 0; i < pts.length; i++) low = Math.max(low, toStage(p, apply(m[joints[i]!]!, pts[i]!), f.dx, f.dy)[1]);
  const over = low + OUTLINE / 2 - scene.height;
  return over > 0 ? { ...f, dy: (f.dy ?? 0) - over } : f;
}

/** How far the ink of a figure reaches above the caption or the top of the stage, in px; 0 if it is clear. */
function overhead(scene: Scene, side: Side, f: Fighter): number {
  const p = scene[side], pad = OUTLINE / 2 + SHAKE_MAX.y;
  const m = fighterMatrices(scene, side, f);
  const { pts, joints } = extremes(RIGS[p.species], f.pose.eyes);
  let worst = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = toStage(p, apply(m[joints[i]!]!, pts[i]!), f.dx, f.dy);
    worst = Math.max(worst, ceilingAt(scene.width, x, pad) - y);
  }
  return worst;
}

/**
 * A pose that would carry the ink over the caption or the top of the stage is relaxed toward standing, as little
 * as it takes: a rear-up, a leap or a raised arm that would go under the caption stops short of it.
 */
function fitFrame(scene: Scene, side: Side, f: Fighter): Fighter {
  if (overhead(scene, side, f) <= 0) return f;
  const relaxed = (k: number): Fighter => ({
    ...f, aim: f.aim * k,
    pose: { ...f.pose, root: Object.fromEntries(Object.entries(f.pose.root).map(([key, v]) => [key, key === "sx" || key === "sy" ? 1 + (v - 1) * k : v * k])) as Pose["root"],
      j: Object.fromEntries(Object.entries(f.pose.j).map(([key, v]) => [key, key.startsWith("tail") ? v : v * k])) },
  });
  // Standing as it does it is no better, so there is nothing to ease.
  if (overhead(scene, side, relaxed(0)) > 0) return f;
  let lo = 0, hi = 1;
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2;
    if (overhead(scene, side, relaxed(mid)) <= 0) lo = mid; else hi = mid;
  }
  return relaxed(lo);
}

/** How far a dodged strike's limb is kept off the dodger, in px, and when it is looked at: every so often around the blow. */
const MISS_BY = OUTLINE + 1.5;
/** How far two weapons that meet in a clash cross, in px. */
const CROSS = 1;
const MISS_STEP = 12.5;
const MISS_AT = Array.from({ length: 101 }, (_, i) => 250 + i * MISS_STEP);

/** The point of the held that a gripping anchor takes: one of its named anchors, riding its own joint. */
const pointOn = (rig: Rig, name: string): GripPoint => ({ joint: rig.anchors[name]!.joint, at: rig.anchors[name]!.at });

/**
 * Gives `side`'s track its authored hold on the other: the cell for the two body types sets both stances, the
 * point each gripping anchor takes and who is painted in front, and the holder is placed in closed form, so
 * that the last of the lunge closes on the grip. Nothing is searched.
 */
/** How tall `victim` is painted, as a multiple of how tall `attacker` is: what tells a size variant of a hold or a blow (holds.ts, strikes.ts). */
const heightRatio = (scene: Scene, attacker: Side, victim: Side): number =>
  (scene[victim].extent[1] * scene[victim].scale) / (scene[attacker].extent[1] * scene[attacker].scale);

function holdOn(scene: Scene, side: Side, mine: Track, theirs: Track): { track: Track; front: Side } {
  const holder = RIGS[scene[side].species], held = RIGS[scene[other(side)].species];
  const cell = cellFor(holder.body, held.body, heightRatio(scene, side, other(side)));
  mine.lean.use = cell.holder;
  mine.lean.early = cell.slow;
  theirs.lean.use = cell.held;
  theirs.lean.early = true;
  const grip = { on: theirs, points: cell.on.map((name) => pointOn(held, name)), off: cell.off ?? HOLD_OFF };
  const own = clipFighter(scene, side, mine, CONTACT_MS);
  const landed = solveAt(scene, side, own, grip, CONTACT_MS, mine);
  const { advance } = own.pose.root;
  return {
    track: { ...mine, grip, reach: advance > 0.05 ? mine.reach + (landed.dx - own.dx) / advance : mine.reach },
    front: cell.front === "holder" ? side : other(side),
  };
}

/**
 * A lock-up: with no named actor both take the authored stance of their body type and close on the same place,
 * the midpoint of where their gripping anchors would stand, each by the same travel. Nothing is searched.
 */
function lockUp(scene: Scene, tracks: Record<Side, Track>): Side | undefined {
  const sides = ["red", "blue"] as const;
  for (const side of sides) tracks[side].lean.use = lockStance(RIGS[scene[side].species].body, RIGS[scene[other(side)].species].body, heightRatio(scene, side, other(side)));
  const own = Object.fromEntries(sides.map((side) => [side, clipFighter(scene, side, tracks[side], CONTACT_MS)])) as Record<Side, Fighter>;
  const tips = sides.map((side) => anchorPoint(scene, side, own[side], RIGS[scene[side].species].contacts.grapple.strike[0]!));
  const middle: Vec = [(tips[0]![0] + tips[1]![0]) / 2, (tips[0]![1] + tips[1]![1]) / 2];
  const start = Object.fromEntries(sides.map((side) => [side, clipFighter(scene, side, tracks[side], 0).dx])) as Record<Side, number>;
  /** Each side closed on `at`: how far its body travels to do it, and the grip that lands there. */
  const close = (at: Vec) => {
    const one = (side: Side) => {
      const fixed = RIGS[scene[side].species].contacts.grapple.strike.map((_, i): Vec => [at[0], at[1] + i * PAWS_APART]);
      const grip = { on: tracks[other(side)], points: [], fixed, off: LOCK_OFF, arm: lockArm(RIGS[scene[side].species].body, RIGS[scene[other(side)].species].body, heightRatio(scene, side, other(side))) };
      const solved = solveAt(scene, side, own[side], grip, CONTACT_MS, tracks[side]);
      const tip = anchorPoint(scene, side, { ...own[side], dx: solved.dx + (grip.off ?? 0), dy: solved.dy, bend: solved.hold.to }, RIGS[scene[side].species].contacts.grapple.strike[0]!);
      return { grip, travel: solved.dx - start[side], miss: Math.hypot(tip[0] - fixed[0]![0], tip[1] - fixed[0]![1]), y: tip[1] };
    };
    return { red: one("red"), blue: one("blue") };
  };
  // Limbs reach unequally far, so the midpoint of the anchors leaves one body travelling further than the other:
  // the meeting point is moved by half the difference, toward whoever travelled further, and the two close again.
  const first = close(middle);
  const lean = (first.red.travel - first.blue.travel) / 2;
  // A limb that can't reach as high or low as the other sets the height they meet at.
  const stiff = first.red.miss > first.blue.miss ? first.red : first.blue;
  const low = Math.max(...sides.map((side) => lockLow(RIGS[scene[side].species].body, RIGS[scene[other(side)].species].body, heightRatio(scene, side, other(side))) * scene[side].scale));
  const meet: Vec = [middle[0] - lean * scene.red.dir, (stiff.miss > 1 ? stiff.y : middle[1]) + low];
  let closed = close(meet);
  // Where a limb fell short of the meeting height, the meeting point was moved in height as well, and the two bodies don't
  // travel by what the first difference said they would: correct once more by what is left, but only when it is more than a
  // pixel, so a pair that came out even is left where it stands.
  const left = (closed.red.travel - closed.blue.travel) / 2;
  if (Math.abs(left) > 1) {
    meet[0] -= left * scene.red.dir;
    closed = close(meet);
  }
  for (const side of sides) {
    const mine = tracks[side], { advance } = own[side].pose.root;
    mine.grip = closed[side].grip;
    if (advance > 0.05) mine.reach += (start[side] + closed[side].travel - own[side].dx) / advance;
  }
  return paintOrder(scene);
}

/**
 * How far a lunge may go before any of the lunger comes within MISS_BY of the dodger, looked at every few
 * milliseconds around the blow, as a travel that goes with the lunger's own advance. The dodger is posed as
 * its track has it; the lunge is the one the track describes, without any travel yet.
 */
function stopShort(scene: Scene, lunger: Side, track: Track, dodger: Side, theirs: Track): number {
  const bare: Track = { ...track, reach: 0 };
  /** How far the lunge may be scaled at `wall` before any of the lunger's ink comes within MISS_BY of the dodger's. */
  const reachAt = (wall: number): number => {
    const own = clipFighter(scene, lunger, bare, wall);
    const { advance } = own.pose.root;
    if (advance < 0.05) return Infinity;
    return headway(shapes(fighterPolygons(scene, lunger, own)), fighterShapes(scene, dodger, fighterAt(scene, dodger, theirs, wall)),
      scene[lunger].dir, [], MISS_BY) / advance;
  };
  let reach = Infinity, closest = 0;
  for (const wall of MISS_AT) {
    const at = reachAt(wall);
    if (at < reach) { reach = at; closest = wall; }
  }
  // The closest approach is rarely on a sample: look again, every millisecond, either side of the one that came nearest.
  if (reach < Infinity) for (let wall = closest - MISS_STEP; wall <= closest + MISS_STEP; wall++) reach = Math.min(reach, reachAt(wall));
  return reach;
}

/** Where nobody is shown winning, the body type that is painted over the other's is the one of the higher depth (holds.ts). */
function paintOrder(scene: Scene): Side | undefined {
  const [red, blue] = (["red", "blue"] as const).map((side) => LOCKS[RIGS[scene[side].species].body].depth) as [number, number];
  return red === blue ? undefined : red > blue ? "red" : "blue";
}

/**
 * How much of the gap a neutral approach opens at least, in px (about 9.5 px each of two); what a blow after it needs of the gap
 * that is left, in px (twice the 20 px the least attack travels, and a little); and how much of the gap an approach closes, as
 * a share of what it opens, between the two (each covers 0.5 of it, and the walk is 0.45 of the way by the end of the beat).
 */
const APPROACH_OPEN = 42, BLOW_NEEDS = 48, APPROACH_CLOSES = 0.45;

/** The least an attack travels to land, in px: enough to be seen to close. */
const MIN_TRAVEL = 24;

/** How far a track's figure travels into the blow, in px: what it covers between its stance and the instant of contact. */
function travelOf(scene: Scene, side: Side, track: Track): number {
  let back = Infinity;
  for (let wall = 0; wall <= CONTACT_MS; wall += 25) back = Math.min(back, fighterAt(scene, side, track, wall).dx);
  return fighterAt(scene, side, track, CONTACT_MS).dx - back;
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

function* buildSegment(scene: Scene, spec: SegmentSpec, stance: Record<Side, number>, seed: number, reserve = 0): Work<Segment> {
  const action = spec.action;
  // With no known actor both sides act the move, and neither is shown winning it.
  const actor = spec.actor ?? "red", target = other(actor);
  const symmetric = spec.actor === null;
  const hitStop = hitStopOf(action, seed);
  const shaky = HITS.has(action) || action === "knockdown";
  const still = (side: Side): Track => ({ clip: null, time: () => 0, stance: stance[side], reach: 0, aim: 0, frozen: hitStop, shaky, lean: { use: null } });
  /** Its contact (or `anchor`) lands on the beat's contact moment. */
  const drive = (side: Side, clip: Clip, anchor = clip.contact.t): Track => {
    const track = still(side);
    // Once it is holding (the stance is set after, and shared by every copy of the track) it is let go of quickly.
    return { ...track, clip, time: (wall) => clipTime(clip, wall, hitStop, anchor, track.lean.use ? APART_MS : 0) };
  };
  /** Starts when the blow has landed and the freeze is over. */
  const react = (side: Side, clip: Clip): Track =>
    ({ ...still(side), clip, time: (wall) => Math.max(0, wall - CONTACT_MS - hitStop) });
  const afloat = (side: Side) => !!scene[side].afloat;
  const clipFor = (side: Side, role: Role) => getClip(scene[side].species, action, role, afloat(side), spec.actor === null);
  // Travel for approach is a share of the space between the two, not of a solved contact, and leaves
  // enough between them for the next lunge to be seen.
  const open = () => {
    const gap = gapBetween(scene, stance);
    const room = Math.max(0, gap - scene.width * KEEP_GAP - (action === "approach" ? reserve : 0));
    if (action !== "approach" || !(symmetric || spec.both)) return room;
    // Where the pair has no more room than that, as when they stand as large as the stage lets them, each is still seen to close in:
    // at least APPROACH_OPEN px of the gap, so long as what is left is enough for the blow to be seen landing.
    return Math.max(room, Math.min(APPROACH_OPEN, Math.max(0, (gap - BLOW_NEEDS) / APPROACH_CLOSES)));
  };
  /**
   * The travel and pitch that land `side`'s strike on the other, posed by `against` or standing, and the one
   * the blow's cell paints in front. A grip is aimed at the first point its cell holds.
   */
  const solve = (side: Side, clip: Clip, against: Clip | null, move: Attack) => {
    const victim = other(side);
    const pose = samplePose(clip, clip.contact.t);
    const theirs = against ? samplePose(against, against.contact.t) : samplePose(getClip(scene[victim].species, "hit"), 0);
    const pair = RIGS[scene[side].species].contacts[move];
    const bodies = [RIGS[scene[side].species].body, RIGS[scene[victim].species].body] as const;
    const blow = move === "grapple" ? { at: "face", front: "striker" as const } : blowFor(...bodies, move, heightRatio(scene, side, victim));
    const found = placeStrike(scene, side, { pose, dx: stance[side], aim: 0 }, { pose: theirs, dx: stance[victim], aim: 0 }, pair, blow);
    return { travel: found.dx - pose.root.shift * scene[side].scale, aim: found.aim, aimWith: pair.aim, front: blow.front === "striker" ? side : victim };
  };
  /**
   * Both strike and neither is shown winning: each pitches to the height halfway between the two strike anchors, and
   * both travel to the middle of where they would stand, each by what it takes to get there.
   */
  const meet = (clips: Record<Side, Clip>, move: Exclude<Attack, "grapple">) => {
    const sides = ["red", "blue"] as const;
    const posed = Object.fromEntries(sides.map((side) => [side, { pose: samplePose(clips[side], clips[side].contact.t), dx: stance[side], aim: 0 }])) as Record<Side, Fighter>;
    const pair = Object.fromEntries(sides.map((side) => [side, RIGS[scene[side].species].contacts[move]])) as Record<Side, Contact>;
    // The height each would aim at, halfway between the two; where one can't pitch that high or low, the nearest both can.
    const wanted = sides.reduce((sum, side) => {
      const victim = other(side), blow = blowFor(RIGS[scene[side].species].body, RIGS[scene[victim].species].body, move, heightRatio(scene, side, victim));
      return sum + anchorPoint(scene, victim, { pose: samplePose(clips[victim], 0), dx: stance[victim], aim: 0 }, blow.at)[1];
    }, 0) / 2;
    const span = sides.map((side) => {
      const ys = [-30, 0, 30, 60, 90].map((a) => strikePoint(scene, side, posed[side], pair[side], a)[1]);
      return [Math.min(...ys), Math.max(...ys)] as const;
    });
    const lo = Math.max(span[0]![0], span[1]![0]), hi = Math.min(span[0]![1], span[1]![1]);
    const level = lo <= hi ? clamp(wanted, lo, hi) : (lo + hi) / 2;
    const aim = Object.fromEntries(sides.map((side) => [side, pitchFor(scene, side, posed[side], pair[side], level)])) as Record<Side, number>;
    const tips = Object.fromEntries(sides.map((side) => [side, strikePoint(scene, side, posed[side], pair[side], aim[side])])) as Record<Side, Vec>;
    const middle = (tips.red[0] + tips.blue[0]) / 2;
    return Object.fromEntries(sides.map((side) => [side, {
      // The two weapons cross a little where they meet.
      travel: (middle - tips[side][0]) * scene[side].dir + CROSS - posed[side].pose.root.shift * scene[side].scale,
      aim: aim[side], aimWith: pair[side].aim,
    }])) as Record<Side, { travel: number; aim: number; aimWith: AimWeights }>;
  };

  let actorTrack: Track, targetTrack: Track;
  let front: Side | undefined;
  if (action === "knockdown") {
    actorTrack = still(actor);
    targetTrack = drive(target, getClip(scene[target].species, "knockdown", "actor", afloat(target)));
  } else if (symmetric) {
    const clips = { red: clipFor("red", "actor"), blue: clipFor("blue", "actor") };
    const both = { red: drive("red", clips.red), blue: drive("blue", clips.blue) };
    if (action === "approach" || isAttack(action)) for (const side of ["red", "blue"] as const) both[side].together = true;
    if (action === "approach") for (const side of ["red", "blue"] as const) both[side].reach = open() * 0.5;
    else if (action === "grapple") {
      for (const side of ["red", "blue"] as const) both[side] = { ...both[side], reach: solve(side, clips[side], clips[other(side)], action).travel / 2 };
    } else if (isAttack(action)) {
      const met = meet(clips, action);
      for (const side of ["red", "blue"] as const) both[side] = { ...both[side], reach: met[side].travel, aim: met[side].aim, aimWith: met[side].aimWith };
      front = paintOrder(scene);
    }
    if (action === "grapple") front = lockUp(scene, both);
    actorTrack = both.red;
    targetTrack = both.blue;
  } else {
    const clip = clipFor(actor, "actor");
    actorTrack = drive(actor, clip);
    targetTrack = still(target);

    if (action === "approach") {
      actorTrack.reach = open() * (spec.both ? 0.5 : 0.75);
      if (spec.both) {
        targetTrack = { ...drive(target, clipFor(target, "actor")), reach: actorTrack.reach, together: true };
        actorTrack.together = true;
      }
    } else if (action === "drive_off") {
      actorTrack.reach = open() * 0.5;
      targetTrack = react(target, clipFor(target, "target"));
    } else if (action === "dodge") {
      // The dodger is highest exactly as the attack arrives.
      const attack = clipFor(target, "target");
      actorTrack = drive(actor, clip, apexOf(clip));
      targetTrack = drive(target, attack);
      // The lunge is aimed at where the dodger stood, and stops short of where it is.
      const pair = RIGS[scene[target].species].contacts.charge;
      const pose = samplePose(attack, attack.contact.t);
      const aimed = placeStrike(scene, target, { pose, dx: stance[target], aim: 0 }, { pose: samplePose(clip, 0), dx: stance[actor], aim: 0 }, pair,
        blowFor(RIGS[scene[target].species].body, RIGS[scene[actor].species].body, "charge", heightRatio(scene, target, actor)));
      targetTrack = { ...targetTrack, reach: aimed.dx - pose.root.shift * scene[target].scale, aim: aimed.aim, aimWith: pair.aim };
      targetTrack.reach = Math.min(targetTrack.reach, stopShort(scene, target, targetTrack, actor, actorTrack));
      // The dodger is painted in front, so its face stays clear; a heavy dodger's trunk hangs over the other, so it goes behind.
      front = ["heavy", "lowhead"].includes(RIGS[scene[actor].species].body) ? target : actor;
    } else if (action === "grapple") {
      const reaction = clipFor(target, "target");
      const { travel } = solve(actor, clip, reaction, action);
      targetTrack = { ...drive(target, reaction), reach: travel * (1 - GRAPPLE_SHARE) };
      let held = holdOn(scene, actor, { ...actorTrack, reach: travel * GRAPPLE_SHARE }, targetTrack);
      // The holder is the one seen to close: where the other would meet it too far, the other holds back.
      const closed = travelOf(scene, actor, held.track);
      if (closed < MIN_TRAVEL) {
        targetTrack = { ...targetTrack, reach: Math.max(0, targetTrack.reach - (MIN_TRAVEL - closed)) };
        held = holdOn(scene, actor, { ...actorTrack, reach: travel * GRAPPLE_SHARE }, targetTrack);
      }
      actorTrack = held.track;
      front = held.front;
    } else if (isAttack(action)) {
      const reaction = clipFor(target, "target");
      const { travel, aim, aimWith, front: ahead } = solve(actor, clip, null, action);
      actorTrack = { ...actorTrack, aim, aimWith, reach: travel };
      targetTrack = react(target, reaction);
      front = ahead;
    }
  }

  const tracks = { [actor]: actorTrack, [target]: targetTrack } as Record<Side, Track>;
  // After a blow the striker eases back until the front of what it struck is no further forward than its own tip: the pose is
  // held through the recoil, and otherwise the two stay pressed together with a face painted over for a second or more.
  if (action === "charge" || action === "bite" || action === "finish") {
    for (const side of symmetric ? (["red", "blue"] as const) : [actor]) tracks[side].back = backOff(scene, side, action, tracks);
    // A clash with no named actor favours neither side: the clearance the two need between them is shared equally.
    if (symmetric) tracks.red.back = tracks.blue.back = (tracks.red.back! + tracks.blue.back!) / 2;
  }
  const segment: Segment = { ...spec, start: 0, hitStop, tracks, seed, dust: [], impact: null, front };

  yield;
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
    // With no named actor both take off and land alike.
    for (const side of symmetric ? (["red", "blue"] as const) : [actor]) {
      dust(when(side, tracks[side].clip!.keys[1]!.t), side, "hind");
      dust(CONTACT_MS + hitStop, side, "all");
    }
  } else if (action === "bite" || action === "grapple") {
    for (const side of symmetric ? (["red", "blue"] as const) : [actor]) dust(CONTACT_MS, side, "front");
  } else if (action === "dodge") {
    for (const side of symmetric ? (["red", "blue"] as const) : [actor]) {
      dust(when(side, tracks[side].clip!.keys[1]!.t), side, "hind");
      dust(when(side), side, "all");
    }
    if (!symmetric) dust(CONTACT_MS, target, "front");
  }
  // A clash of two finishes has landed both already.
  if ((action === "finish" && !symmetric) || action === "knockdown") dust(when(target) + hitStop, target, "all");

  // A lock-up is no blow: nothing bursts where the two meet.
  if (isAttack(action) && !(symmetric && action === "grapple")) {
    const tip = (side: Side) => anchorPoint(scene, side, fighterAt(scene, side, tracks[side], CONTACT_MS),
      RIGS[scene[side].species].contacts[action].strike[0]!);
    // A clash with no named actor sparks between the two.
    const [x, y] = symmetric ? tip("red").map((v, i) => (v + tip("blue")[i]!) / 2) : tip(actor);
    segment.impact = { x: x!, y: y! };
  }
  return segment;
}

/**
 * How far `side` backs off after its blow, in px: how far the front of the one it struck reaches past its striking
 * anchor toward it, as the two are held through the recoil, and a clearance.
 */
function backOff(scene: Scene, side: Side, move: Exclude<Attack, "grapple">, tracks: Record<Side, Track>): number {
  const struck = other(side), hold = SETTLE_MS - 1;
  const tip = anchorPoint(scene, side, fighterAt(scene, side, tracks[side], hold), RIGS[scene[side].species].contacts[move].strike[0]!);
  const box = bounds(fighterPolygons(scene, struck, fighterAt(scene, struck, tracks[struck], hold)).flat());
  const dir = scene[side].dir;
  const reaching = dir === 1 ? tip[0] - box.minX : box.maxX - tip[0];
  const blow = blowFor(RIGS[scene[side].species].body, RIGS[scene[struck].species].body, move, heightRatio(scene, side, struck));
  return Math.max(0, reaching) + BACK_GAP + (blow.back ?? 0);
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
      get front() { return solve(i).front; },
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
  return { red: fighterAt(tl.scene, "red", seg.tracks.red, wall, true, true), blue: fighterAt(tl.scene, "blue", seg.tracks.blue, wall, true, true) };
}

/** Both fighters standing at their corners: a bout with nothing to play. */
/** Both standing where the bout begins, which needs nothing solved. */
export function idleFrame(tl: Timeline): Frame {
  const stand = (side: Side): Fighter => ({ pose: samplePose(getClip(tl.scene[side].species, "hit"), 0), dx: 0, aim: 0 });
  return { fighters: { red: stand("red"), blue: stand("blue") }, fx: NO_FX(), front: null };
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
  // Nobody struck, in a mirror match, so nothing leans or jolts toward one corner.
  const dir = seg.actor ? tl.scene[actor].dir : 0;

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
  return { fighters, fx, front: seg.front ?? null };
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
  return { fighters, fx, front: seg.front ?? null };
}
