/**
 * Authored blows. One for each ordered pair of body types and each move, not for each pair of animals: which
 * anchor of the struck the strike is aimed at, and who is painted in front. Nothing is searched.
 *
 * The strike is then placed in closed form. The aim joint is pitched to the angle that brings the striking
 * anchor to the height of the target anchor (a circle meeting a line: one asin), and the attacker is moved
 * until the anchor stands on the surface of the struck at that height. How far from the struck the attacker's
 * body stands is whatever its reach makes it; there is no stand-off to tune.
 *
 * If a blow looks wrong, change the cell of the body types, never a single pair of animals.
 */
import { SHAKE_MAX } from "./effects";
import { outOfFrame } from "./look";
import { apply, bounds } from "./pose";
import { RIGS } from "./rigs/registry";
import { anchorPoint, fighterMatrices, fighterPolygons, frontEdge, strikePoint, toStage, type Fighter, type Scene, type Seat } from "./scene";
import type { Body, Contact, Side, Vec } from "./types";

export type Blow = {
  /** The anchor of the struck that the strike is aimed at. */
  at: string;
  /** Who is painted over the other while the blow lands. */
  front: "striker" | "struck";
  /** How far the striker may pitch down, in degrees: a tall animal stoops further than the usual 90 to a very much smaller one. */
  down?: number;
  /** How much further than usual the striker backs off once the blow has landed, in px: where more than its tip stays over what it struck (a gorilla leaning over a Komodo dragon). */
  back?: number;
};

/** The moves that are a blow to something: a grip has its own cells (holds.ts). */
export const BLOW_MOVES = ["charge", "bite", "finish"] as const;
export type BlowMove = (typeof BLOW_MOVES)[number];

const BODIES: readonly Body[] = ["quad", "long", "heavy", "swimmer", "upright", "bear", "lowhead"];

/** A body type, or a body type that is much `smaller` or `larger` than the striker (BLOW_SPLIT): the keys of a row's `vs`. */
export type Victim = Body | `${Body}/${"smaller" | "larger"}`;
/** A blow's reach is more sensitive to size than a hold's grip (holds.ts SIZE_SPLIT is 2): a victim 1.5 times as tall or as short as the striker is "larger" or "smaller". */
export const BLOW_SPLIT = 1.5;
type Row = { at: string; front?: Blow["front"]; vs?: Partial<Record<Victim, Partial<Blow>>> };

/** Every move of every attacking body type: where it strikes by default, and where it strikes a body type that asks otherwise. */
export const BLOWS: Record<Body, Record<BlowMove, Row>> = {
  quad: { charge: { at: "face" }, bite: { at: "neck" }, finish: { at: "head" } },
  // A crocodile can't lift its snout to a smaller long animal's raised head: it takes the neck, which it reaches.
  long: { charge: { at: "face", vs: { swimmer: { at: "flank" } } }, bite: { at: "neck", vs: { "long/smaller": { at: "back" } } }, finish: { at: "head", vs: { swimmer: { at: "head", front: "struck" }, "long/smaller": { at: "back" } } } },
  // Smaller animals are painted over a big one's trunk, so that its face stays clear of what it strikes.
  heavy: { charge: { at: "face", front: "struck" }, bite: { at: "neck", front: "struck", vs: { heavy: { at: "face" }, lowhead: { at: "face" } } }, finish: { at: "head", front: "struck", vs: { lowhead: { at: "face" } } } },
  swimmer: { charge: { at: "face", vs: { long: { at: "flank" } } }, bite: { at: "neck", vs: { lowhead: { at: "face" } } }, finish: { at: "head", vs: { lowhead: { at: "face" } } } },
  upright: { charge: { at: "face", vs: { lowhead: { at: "head" }, "long/smaller": { back: 16 } } }, bite: { at: "neck", vs: { "long/smaller": { at: "back" } } }, finish: { at: "head", vs: { heavy: { at: "face" }, lowhead: { at: "head" } } } },
  // A bear swipes with a forepaw as a lion does, and bites and finishes as one: seeded from the quad's row.
  // A bear stoops to a long animal far below its paw: pitched down past the usual 90 degrees, as it would to the ground.
  bear: { charge: { at: "face", vs: { "long/smaller": { at: "head", down: 120 } } }, bite: { at: "neck", vs: { "long/smaller": { front: "struck" } } }, finish: { at: "head", vs: { "long/smaller": { at: "head", down: 120, front: "struck" } } } },
  // A rhinoceros or a hippopotamus strikes low and forward, as a heavy body does: seeded from the heavy row.
  lowhead: { charge: { at: "face", front: "struck", vs: { heavy: { front: "striker" }, upright: { front: "striker" } } }, bite: { at: "neck", front: "struck", vs: { heavy: { at: "face" }, lowhead: { at: "face" } } }, finish: { at: "head", front: "struck", vs: { heavy: { front: "striker" }, upright: { front: "striker" }, lowhead: { at: "face" }, "long/smaller": { at: "leg" } } } },
};

/**
 * The blow of an `attacker` body type on a `victim` one, the victim's painted height being `ratio` times the attacker's. A victim that is
 * much smaller or larger may be struck somewhere else than a body type of its own size is (`vs` keys `victim/smaller`, `victim/larger`,
 * which override the plain `victim` entry): where a striker can't reach the point the body type asks for, or must stoop to. Never for a single pair of animals.
 */
export function blowFor(attacker: Body, victim: Body, move: BlowMove, ratio = 1): Blow {
  if (!BODIES.includes(attacker) || !BODIES.includes(victim)) throw new Error(`no blow for ${attacker} on ${victim}`);
  const row = BLOWS[attacker][move];
  const size = ratio >= BLOW_SPLIT ? "larger" : ratio <= 1 / BLOW_SPLIT ? "smaller" : null;
  return { at: row.at, front: row.front ?? "striker", ...row.vs?.[victim], ...(size ? row.vs?.[`${victim}/${size}`] : undefined) };
}

/** How far short of the surface the striking anchor stops, in px: touching, with the outlines just meeting, and no more. */
const STAND_OFF = 4;

const TAU = Math.PI * 2;
/** An angle turned into (-π, π]. */
const wrap = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Downward pitch may go further than upward. */
const PITCH: readonly [number, number] = [-30, 90];

/**
 * The pitch of the contact's aim joints that brings the striking anchor to height `y`. The anchor swings about
 * the joint that carries most of the aim, so it is a circle meeting a horizontal line; how fast it turns for
 * each degree is read off one probe, so that mirroring and any other joints that share the aim are included.
 */
export function pitchFor(scene: Scene, side: Side, f: Fighter, pair: Contact, y: number, down = PITCH[1]): number {
  const rig = RIGS[scene[side].species];
  const lead = Object.entries(pair.aim).reduce((best, e) => (e[1] > best[1] ? e : best))[0];
  const turned: Fighter = { ...f, aim: 0, aimWith: pair.aim };
  const pivot = rig.joints.find((j) => j.id === lead)!.pivot;
  const [px, py] = toStage(scene[side], apply(fighterMatrices(scene, side, turned)[lead]!, pivot), f.dx, f.dy);
  const from = strikePoint(scene, side, f, pair, 0);
  // The probe turns toward the target: a figure is stood on the floor as it is posed, and pitching into it lifts the whole body.
  const step = y < from[1] ? -10 : 10, probe = strikePoint(scene, side, f, pair, step);
  const radius = Math.hypot(from[0] - px, from[1] - py);
  if (radius < 1) return 0;
  const start = Math.atan2(from[1] - py, from[0] - px);
  const rate = wrap(Math.atan2(probe[1] - py, probe[0] - px) - start) / step;
  if (Math.abs(rate) < 1e-4) return 0;
  const along = Math.asin(clamp((y - py) / radius, -1, 1));
  // Either side of the circle meets the line; the nearer one is the pitch.
  const turns = [along, Math.PI - along].map((angle) => wrap(angle - start) / rate);
  const lo = PITCH[0], hi = Math.max(PITCH[1], down);
  const inside = turns.filter((t) => t >= lo && t <= hi).sort((a, b) => Math.abs(a) - Math.abs(b));
  return inFrame(scene, side, f, pair, clamp(inside[0] ?? turns.sort((a, b) => Math.abs(a) - Math.abs(b))[0]!, lo, hi));
}

/** The pitch eased back toward level, 3 degrees at a time, until the figure's ink is clear of the stage edges and the caption. */
function inFrame(scene: Scene, side: Side, f: Fighter, pair: Contact, pitch: number): number {
  const out = (turn: number) => outOfFrame(scene, fighterPolygons(scene, side, { ...f, aim: turn, aimWith: pair.aim }), { x: 0, y: -SHAKE_MAX.y });
  // Not the aim's doing if it is out of frame level as well, and nothing to ease if it is clear.
  if (pitch === 0 || out(pitch) <= 0 || out(0) > 0) return pitch;
  let turn = pitch;
  while (turn !== 0 && out(turn) > 0) turn = turn > 0 ? Math.max(0, turn - 3) : Math.min(0, turn + 3);
  return turn;
}

/** The x where a level line at `y` first meets the polygons coming from `dir`, or the nearest level that does meet. */
function surfaceAt(polys: Vec[][], y: number, dir: 1 | -1): number | null {
  const range = bounds(polys.flat());
  for (let off = 0; off <= range.maxY - range.minY; off += 1) {
    const edge = frontEdge(polys, y - off, dir) ?? frontEdge(polys, y + off, dir);
    if (edge !== null) return edge;
  }
  return null;
}

/**
 * Where a strike of `side`, in its contact pose `f`, is placed on `victim`: the pitch that brings its anchor to
 * the height of the blow's target, and the travel that puts the anchor on the surface at that height.
 */
export function placeStrike(scene: Scene, side: Side, f: Fighter, victim: Fighter, pair: Contact, blow: Pick<Blow, "at" | "down">): Seat {
  const other: Side = side === "red" ? "blue" : "red";
  const { dir } = scene[side];
  const target = anchorPoint(scene, other, victim, blow.at);
  const aim = pitchFor(scene, side, f, pair, target[1], blow.down);
  const tip = strikePoint(scene, side, f, pair, aim);
  const polys = fighterPolygons(scene, other, victim);
  const range = bounds(polys.flat());
  // Above or below the whole of the struck, only the nearest height that reaches it can be hit.
  const y = clamp(tip[1], range.minY + 1, range.maxY - 2);
  const edge = surfaceAt(polys, y, dir);
  return { dx: edge === null ? 0 : (edge - tip[0]) * dir - STAND_OFF, aim };
}
