/**
 * Holding on. Each gripping limb is solved from scratch, at whatever moment is asked for, against a point
 * fixed to the other animal's body. There are no solved frames to fall between, so a grip can't come apart.
 */
import { contactRadius, headway, REACH, type Zone } from "./ink";
import { apply, invert, jointMatrices, multiply, type Matrices } from "./pose";
import { RIGS } from "./rigs/registry";
import { alsoZones, anchorPoint, buried, fighterMatrices, fighterPolygons, fighterShapes, receiving, signedDistance, SOLE_INK, toStage, type Fighter, type Scene } from "./scene";
import type { Rig, Side, Vec } from "./types";

/** A point on the held animal, riding one of its joints. */
export type GripPoint = { joint: string; at: Vec };
export type Hold = {
  /** Where the holder's figure has to be. */
  dx: number;
  dy: number;
  /** Local angles of every joint in the gripping limbs, as the clip has them and as the grip wants them. */
  from: Record<string, number>;
  to: Record<string, number>;
  /** How far the worst anchor still is from its point, in pixels: non-zero only if limbs disagree. */
  miss: number;
  /** How far the whole figure had to be hoisted or dropped to make the grip, in pixels. */
  hoist: number;
};

/** The share of its full stretch a limb likes to grip at. */
const COMFORT = 0.85;

const DEG = 180 / Math.PI;
const angle = ([x, y]: Vec) => Math.atan2(y, x) * DEG;
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const length = ([x, y]: Vec) => Math.hypot(x, y);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const parentOf = (rig: Rig, id: string) => rig.joints.find((j) => j.id === id)!.parent ?? "root";
const pivotOf = (rig: Rig, id: string) => rig.joints.find((j) => j.id === id)!.pivot;

/** The joints a limb moves: its first joint and everything hanging from it, parents first. */
export function hanging(rig: Rig, top: string): string[] {
  const under = new Set([top]);
  for (const j of rig.joints) if (j.parent && under.has(j.parent)) under.add(j.id);
  return [...under];
}

/** A joint's turn from its parent. A squashed one isn't a pure turn, so its angle is read off the pose. */
const localAngle = (rig: Rig, m: Matrices, id: string, posed: Record<string, number>) => {
  if (rig.limp.some((l) => "squash" in l && hanging(rig, l.joint).includes(id))) return posed[id] ?? 0;
  const [a, b] = multiply(invert(m[parentOf(rig, id)]!), m[id]!);
  return Math.atan2(b, a) * DEG;
};

/** The angles the gripping limbs have as the figure is posed, before any grip. */
export function limbAngles(scene: Scene, side: Side, fighter: Fighter, anchors: readonly string[]): Record<string, number> {
  const rig = RIGS[scene[side].species];
  const square = { ...fighter.pose, root: { ...fighter.pose.root, sx: 1, sy: 1 } };
  const m = jointMatrices(rig, square, scene[side].afloat);
  const out: Record<string, number> = {};
  for (const name of anchors) for (const id of hanging(rig, rig.chains[name]!.joints[0])) out[id] = localAngle(rig, m, id, square.j);
  return out;
}

/** Where the grip points are on a figure now, in stage pixels. */
export function gripTargets(scene: Scene, side: Side, fighter: Fighter, points: readonly GripPoint[]): Vec[] {
  const m = fighterMatrices(scene, side, fighter);
  return points.map(({ joint, at }) => toStage(scene[side], apply(m[joint]!, at), fighter.dx, fighter.dy));
}

/** The travel and limb angles that put each anchor on its target. */
export function solveHold(
  scene: Scene, side: Side, fighter: Fighter, anchors: readonly string[], targets: readonly Vec[],
  /** Set when the figure may not move to its grip: only the limbs reach, from this travel. */
  fixed?: number,
): Hold {
  const p = scene[side];
  const rig = RIGS[p.species];
  // Limbs are solved as if the body weren't squashed or rolled; a roll is then carried by the whole figure.
  const square = { ...fighter.pose, root: { ...fighter.pose.root, sx: 1, sy: 1 } };
  const m = jointMatrices(rig, square, p.afloat);
  const from: Record<string, number> = {};
  for (const name of anchors) for (const id of hanging(rig, rig.chains[name]!.joints[0])) from[id] = localAngle(rig, m, id, square.j);

  // A reaching limb can change what the figure stands on, which moves the limb's own root: the second
  // pass solves against where the first one left the body.
  const first = reachFor(scene, side, fighter, anchors, targets, m, from, fixed);
  const stood = jointMatrices(rig, { ...square, j: { ...square.j, ...first.to } }, p.afloat);
  return Math.abs(stood.root![5] - m.root![5]) + Math.abs(stood[rig.joints[0]!.id]![5] - m[rig.joints[0]!.id]![5]) < 1e-6
    ? first : reachFor(scene, side, fighter, anchors, targets, stood, from, fixed);
}

/** One pass of the grip: limb angles and travel, against the body as `m` has it. */
function reachFor(
  scene: Scene, side: Side, fighter: Fighter, anchors: readonly string[], targets: readonly Vec[], m: Matrices,
  from: Record<string, number>, fixed?: number,
): Hold {
  const p = scene[side];
  const rig = RIGS[p.species];
  const limbs = anchors.map((name, i) => {
    const chain = rig.chains[name]!;
    const anchor = rig.anchors[name]!;
    const first = chain.joints[0]!, last = chain.joints[chain.joints.length - 1]!;
    const into = invert(m[parentOf(rig, first)]!);
    const tip = apply(multiply(invert(m[last]!), m[anchor.joint]!), anchor.at);
    const [tx, ty] = targets[i]!;
    const along = p.dir === 1 ? tx : p.stageWidth - tx;
    // The target in the limb's own frame before the figure travels, and how travel moves it there.
    const q = apply(into, [(along - p.ox) / p.scale, (ty - p.oy) / p.scale]);
    const c: Vec = [into[0], into[1]];
    const root = pivotOf(rig, first);
    const elbow = chain.joints.length > 1 ? pivotOf(rig, last) : null;
    const upper = elbow ? length(sub(elbow, root)) : 0;
    const lower = length(sub(tip, elbow ?? root));
    const comfortable = elbow ? COMFORT * (upper + lower) : lower;
    // Stand back far enough that the target is a comfortable reach in front of the limb.
    const w = sub(q, root);
    const cc = c[0] * c[0] + c[1] * c[1], wc = w[0] * c[0] + w[1] * c[1];
    const travel = (wc - Math.sqrt(Math.max(0, wc * wc - cc * (w[0] * w[0] + w[1] * w[1] - comfortable ** 2)))) / cc;
    return { chain, anchor, first, last, q, c, root, elbow, tip, upper, lower, travel };
  });
  const travel = fixed === undefined ? limbs.reduce((sum, l) => sum + l.travel, 0) / limbs.length : fixed / p.scale;

  const to = { ...from };
  for (const { chain, first, last, q, c, root, elbow, tip, upper, lower } of limbs) {
    const goal: Vec = [q[0] - travel * c[0], q[1] - travel * c[1]];
    const heading = angle(sub(goal, root));
    if (!elbow) {
      to[first] = heading - angle(sub(tip, root));
      continue;
    }
    const reach = clamp(length(sub(goal, root)), Math.abs(upper - lower) + 0.01, upper + lower - 0.01);
    const open = Math.acos(clamp((upper * upper + reach * reach - lower * lower) / (2 * upper * reach), -1, 1)) * DEG;
    const bone = heading + chain.bend * open;
    const joint: Vec = [root[0] + upper * Math.cos(bone / DEG), root[1] + upper * Math.sin(bone / DEG)];
    const end: Vec = [root[0] + reach * Math.cos(heading / DEG), root[1] + reach * Math.sin(heading / DEG)];
    to[first] = bone - angle(sub(elbow, root));
    to[last] = angle(sub(end, joint)) - angle(sub(tip, elbow)) - to[first]!;
  }

  // Whatever the limbs couldn't do, the whole figure does.
  const dx = travel * p.scale;
  const bent = fighterMatrices(scene, side, { ...fighter, bend: to });
  const gaps = limbs.map(({ anchor }, i) => sub(targets[i]!, toStage(p, apply(bent[anchor.joint]!, anchor.at), dx)));
  const mean: Vec = [
    fixed === undefined ? gaps.reduce((s, g) => s + g[0], 0) / gaps.length : 0,
    gaps.reduce((s, g) => s + g[1], 0) / gaps.length,
  ];
  // Only a swimming figure can rise or sink to its grip; a standing one keeps its feet where they are.
  const lift = p.afloat ? mean[1] : 0;
  return {
    dx: dx + p.dir * mean[0], dy: lift, from, to,
    miss: Math.max(...gaps.map((g) => length(sub(g, [mean[0], lift])))), hoist: Math.abs(mean[1]),
  };
}

/** Points along the outline of a figure that are really on its surface, each tied to the joint it rides. */
function surface(scene: Scene, side: Side, fighter: Fighter): { point: GripPoint; stage: Vec; limb: string }[] {
  const rig = RIGS[scene[side].species];
  const m = fighterMatrices(scene, side, fighter);
  const polys = fighterPolygons(scene, side, fighter);
  const found: { point: GripPoint; stage: Vec; limb: string }[] = [];
  for (const part of rig.parts) for (const shape of part.shapes) {
    if (shape.detail || (shape.eyes && shape.eyes !== fighter.pose.eyes)) continue;
    shape.pts.forEach((a, i) => {
      const b = shape.pts[(i + 1) % shape.pts.length]!;
      const ja = shape.bind?.[i] ?? part.joint, jb = shape.bind?.[(i + 1) % shape.pts.length] ?? part.joint;
      // The corner, and the middle of the edge where both ends ride one joint.
      const spots: Vec[] = ja === jb ? [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]] : [a];
      for (const at of spots) {
        const stage = toStage(scene[side], apply(m[ja]!, at), fighter.dx, fighter.dy);
        if (!buried(stage, polys, 1.5)) found.push({ point: { joint: ja, at }, stage, limb: shape.limb ?? part.joint });
      }
    });
  }
  return found;
}

/** How many spots are tried for reach, and how many of the best for keeping clear and keeping the feet down. */
const SHORTLIST = 30;
const FINALISTS = 12;

/** How far the lowest leg is off the floor the pose stands it on, in pixels; 0 for swimmers. */
export function offFloor(scene: Scene, side: Side, fighter: Fighter): number {
  const p = scene[side];
  const rig = RIGS[p.species];
  if (p.afloat) return 0;
  const m = fighterMatrices(scene, side, fighter);
  let low = -Infinity;
  for (const part of rig.parts) {
    if (!/^[nf][fh]\d$/.test(part.joint)) continue;
    for (const shape of part.shapes) {
      if (shape.detail) continue;
      for (const at of shape.pts) low = Math.max(low, toStage(p, apply(m[part.joint]!, at), fighter.dx, fighter.dy)[1]);
    }
  }
  return low === -Infinity ? 0 : Math.abs(low - (scene.groundY - SOLE_INK - Math.max(0, fighter.pose.root.lift) * p.scale));
}

/** `clean`: every point in reach, nothing painted over and the feet down, so there is no need to look on. */
export type Choice = { points: GripPoint[]; hold: Hold; cost: number; clean: boolean };

/** How far off a grip point, in pixels, still counts as holding it. */
const IN_REACH = 4;
/** How far a holder may be eased back during the hold, and how far off a point it may then be. */
export const GRIP_GIVE = 3;
const EASED_REACH = 5;

/**
 * Where each anchor takes hold of the other as it is braced, near an intended region and on the side facing
 * the holder. The lower the `cost`, the better the grip: within reach, on the surface, neither body painted
 * over the other and the holder's feet where they were. `fixed` holds the holder's travel; `theirs` are
 * contact points the held animal brings of its own; `taken` are joints no point may ride.
 */
export function* chooseGrips(
  scene: Scene, side: Side, holder: Fighter, held: Fighter,
  options: { fixed?: number; theirs?: readonly Zone[]; taken?: ReadonlySet<string>; thorough?: boolean;
    sweep?: (points: GripPoint[]) => number } = {},
): Generator<void, Choice, void> {
  const other: Side = side === "red" ? "blue" : "red";
  const pair = RIGS[scene[side].species].contacts.grapple;
  const radius = contactRadius(scene[side].scale) * 0.9;
  const body = fighterPolygons(scene, other, held);
  const all = body.flat();
  const ys = all.map((v) => v[1]), xs = all.map((v) => v[0]);
  const height = Math.max(...ys) - Math.min(...ys), middle = (Math.max(...xs) + Math.min(...xs)) / 2;
  const m = fighterMatrices(scene, other, held);
  const zones = pair.onto.map((name) => anchorPoint(scene, other, held, name, m));
  const theirShapes = fighterShapes(scene, other, held);
  // Only the regions the grip is meant for; where the two hold each other, the other's holding limbs as well.
  const limb = new Set(pair.limb), onto = receiving(scene, other, pair.onto, pair.spare);
  for (const zone of options.theirs ?? []) for (const part of zone.limb ?? []) onto.add(part);
  const reachable = surface(scene, other, held).filter((c) => !options.taken?.has(c.point.joint));
  const meant = reachable.filter((c) => onto.has(c.limb));
  // The outlines of the held that a hold may not touch, and how near one may be to a point taken.
  const apart = fighterShapes(scene, other, held).polys.filter((_, i) => !onto.has(theirShapes.of!.owners[i]!));
  const keep = radius * 1.4;
  const clear = options.theirs ? meant : meant.filter((c) => apart.every((poly) => signedDistance(c.stage, [poly]) > keep));

  const candidates = (clear.length >= 8 ? clear : meant.length ? meant : reachable).map((c) => {
    const zone = Math.min(...zones.map((z) => length(sub(c.stage, z))));
    const farSide = Math.max(0, (c.stage[0] - middle) * scene[side].dir);
    return { ...c, near: zone + farSide };
  }).sort((a, b) => a.near - b.near);

  const chosen: typeof candidates = [];
  let hold: Hold | null = null, total = 0, clean = true;
  for (let n = 0; n < pair.strike.length; n++) {
    const names = pair.strike.slice(0, n + 1);
    const spread = (c: (typeof candidates)[number]) => (chosen[0] ? length(sub(c.stage, chosen[0].stage)) : 0);
    // A second hand takes hold near the first, but not on top of it.
    const open = candidates.filter((c) => !chosen[0] || (spread(c) >= 4 && spread(c) <= height * 0.5));
    // Points from all over the facing side, not only the ones nearest a region.
    const list = open.length ? open : candidates;
    const tried = options.thorough ? list : [...list.slice(0, SHORTLIST), ...list.slice(SHORTLIST).filter((_, i) => i % 5 === 0)];
    const measure = (c: (typeof candidates)[number]) => {
      const targets = gripTargets(scene, other, held, [...chosen, c].map((x) => x.point));
      const solved = solveHold(scene, side, holder, names, targets, options.fixed);
      const buried = Math.max(0, -signedDistance(targets[n]!, body) - 5);
      // Beyond a few pixels the grip is visibly off, which is far worse than any choice of spot.
      const gap = Math.max(solved.miss, scene[side].afloat ? 0 : solved.hoist);
      const cost = c.near * 0.2 + (chosen[0] ? Math.abs(spread(c) - height * 0.2) * 0.2 : 0)
        + buried * 2 + (gap > 1.5 ? 30 + gap * 12 : gap);
      return { c, cost, gap, solved };
    };
    const reached: ReturnType<typeof measure>[] = [];
    for (const c of tried) {
      reached.push(measure(c));
      if (reached.length % 8 === 0) yield;
    }
    reached.sort((a, b) => a.cost - b.cost);

    let best: ((typeof reached)[number] & { clean: boolean }) | null = null;
    for (const found of options.thorough ? reached.slice(0, FINALISTS * 4) : reached.slice(0, FINALISTS)) {
      // Sorted by the cheap cost, so nothing further down can beat what is already clean.
      if (best && found.cost >= best.cost) break;
      const solved = { ...holder, dx: found.solved.dx, dy: found.solved.dy, bend: found.solved.to };
      const at: Zone[] = [
        ...names.map((name) => ({ at: anchorPoint(scene, side, solved, name), r: radius * REACH, by: side, limb, onto })),
        ...alsoZones(scene, side, solved, pair),
        ...(options.theirs ?? []),
      ];
      const short = -headway(fighterShapes(scene, side, solved), theirShapes, scene[side].dir, at);
      const off = offFloor(scene, side, solved);
      // The limbs must have the slack to hold on from a little further back.
      const stretched = solveHold(scene, side, holder, names,
        gripTargets(scene, other, held, [...chosen, found.c].map((x) => x.point)), found.solved.dx - GRIP_GIVE).miss;
      // A hold that sweeps the body (a roll) must stay clear of the held all the way through.
      const swept = options.sweep && n === pair.strike.length - 1 ? options.sweep([...chosen, found.c].map((x) => x.point)) : 0;
      const cost = found.cost + (short > 0 ? 60 + short * 12 : 0) + (off > 1.5 ? 60 + off * 12 : 0)
        + (stretched > EASED_REACH ? 30 + stretched * 12 : 0) + (swept > 0 ? 60 + swept * 12 : 0);
      if (!best || cost < best.cost) best = { ...found, cost, clean: found.gap <= IN_REACH && stretched <= EASED_REACH && short <= 0 && off <= 1.5 && swept <= 0 };
      yield;
    }
    chosen.push(best!.c);
    hold = best!.solved;
    total += best!.cost;
    clean &&= best!.clean;
  }
  return { points: chosen.map((c) => c.point), hold: hold!, cost: total, clean };
}
