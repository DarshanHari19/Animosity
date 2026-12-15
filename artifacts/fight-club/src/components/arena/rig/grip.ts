/**
 * Holding on. Each gripping limb is solved from scratch, at whatever moment is asked for, against a point
 * fixed to the other animal's body. There are no solved frames to fall between, so a grip can't come apart.
 */
import { apply, invert, jointMatrices, multiply, type Matrices } from "./pose";
import { RIGS } from "./rigs/registry";
import { anchorPoint, fighterMatrices, fighterPolygons, signedDistance, toStage, type Fighter, type Scene } from "./scene";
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
function hanging(rig: Rig, top: string): string[] {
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

/** Where the grip points are on a figure now, in stage pixels. */
export function gripTargets(scene: Scene, side: Side, fighter: Fighter, points: readonly GripPoint[]): Vec[] {
  const m = fighterMatrices(scene, side, fighter);
  return points.map(({ joint, at }) => toStage(scene[side], apply(m[joint]!, at), fighter.dx, fighter.dy));
}

/** The travel and limb angles that put each anchor on its target. */
export function solveHold(scene: Scene, side: Side, fighter: Fighter, anchors: readonly string[], targets: readonly Vec[]): Hold {
  const p = scene[side];
  const rig = RIGS[p.species];
  // Limbs are solved as if the body weren't squashed or rolled; a roll is then carried by the whole figure.
  const square = { ...fighter.pose, root: { ...fighter.pose.root, sx: 1, sy: 1 } };
  const m = jointMatrices(rig, square, p.afloat);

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
  const travel = limbs.reduce((sum, l) => sum + l.travel, 0) / limbs.length;

  const from: Record<string, number> = {};
  for (const l of limbs) for (const id of hanging(rig, l.first)) from[id] = localAngle(rig, m, id, square.j);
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
  const mean: Vec = [gaps.reduce((s, g) => s + g[0], 0) / gaps.length, gaps.reduce((s, g) => s + g[1], 0) / gaps.length];
  return {
    dx: dx + p.dir * mean[0], dy: mean[1], from, to,
    miss: Math.max(...gaps.map((g) => length(sub(g, mean)))), hoist: Math.abs(mean[1]),
  };
}

/** Points along the outline of a figure that are really on its surface, each tied to the joint it rides. */
function surface(scene: Scene, side: Side, fighter: Fighter): { point: GripPoint; stage: Vec }[] {
  const rig = RIGS[scene[side].species];
  const m = fighterMatrices(scene, side, fighter);
  const polys = fighterPolygons(scene, side, fighter);
  const found: { point: GripPoint; stage: Vec }[] = [];
  for (const part of rig.parts) for (const shape of part.shapes) {
    if (shape.detail || (shape.eyes && shape.eyes !== fighter.pose.eyes)) continue;
    shape.pts.forEach((a, i) => {
      const b = shape.pts[(i + 1) % shape.pts.length]!;
      const ja = shape.bind?.[i] ?? part.joint, jb = shape.bind?.[(i + 1) % shape.pts.length] ?? part.joint;
      // The corner, and the middle of the edge where both ends ride one joint.
      const spots: Vec[] = ja === jb ? [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]] : [a];
      for (const at of spots) {
        const stage = toStage(scene[side], apply(m[ja]!, at), fighter.dx, fighter.dy);
        if (signedDistance(stage, polys) >= -1.5) found.push({ point: { joint: ja, at }, stage });
      }
    });
  }
  return found;
}

/** Moments of a hold, after the blow, at which a grip point is tried out. */
const TRIALS = [0, 250, 500, 750, 1000, 1250, 1500];
const SHORTLIST = 28;

/**
 * Where each anchor takes hold. Chosen once, near an intended region and on the side facing the holder, and
 * tried across the whole hold for staying on the surface and within reach. `at` poses both animals.
 */
export function chooseGrips(
  scene: Scene, side: Side, at: (afterContact: number) => { holder: Fighter; held: Fighter }, lunge: number,
): GripPoint[] {
  const other: Side = side === "red" ? "blue" : "red";
  const pair = RIGS[scene[side].species].contacts.grapple;
  const now = at(0);
  const polys = fighterPolygons(scene, other, now.held).flat();
  const ys = polys.map((v) => v[1]), xs = polys.map((v) => v[0]);
  const height = Math.max(...ys) - Math.min(...ys), middle = (Math.max(...xs) + Math.min(...xs)) / 2;
  const m = fighterMatrices(scene, other, now.held);
  const zones = pair.onto.map((name) => anchorPoint(scene, other, now.held, name, m));

  const candidates = surface(scene, other, now.held).map((c) => {
    const zone = Math.min(...zones.map((z) => length(sub(c.stage, z))));
    const farSide = Math.max(0, (c.stage[0] - middle) * scene[side].dir);
    return { ...c, near: zone + farSide };
  }).sort((a, b) => a.near - b.near);
  const moments = TRIALS.map((t) => {
    const { holder, held } = at(t);
    return { holder, held, polys: fighterPolygons(scene, other, held) };
  });

  const chosen: typeof candidates = [];
  pair.strike.forEach((_, n) => {
    const names = pair.strike.slice(0, n + 1);
    const spread = (c: (typeof candidates)[number]) => (chosen[0] ? length(sub(c.stage, chosen[0].stage)) : 0);
    // A second hand takes hold near the first, but not on top of it.
    const open = candidates.filter((c) => !chosen[0] || (spread(c) >= 4 && spread(c) <= height * 0.5)).slice(0, SHORTLIST);
    let best: { c: (typeof candidates)[number]; cost: number } | null = null;
    for (const c of open.length ? open : candidates.slice(0, SHORTLIST)) {
      const points = [...chosen, c].map((x) => x.point);
      let cost = c.near + (chosen[0] ? Math.abs(spread(c) - height * 0.2) : 0);
      moments.forEach(({ holder, held, polys: body }, i) => {
        const targets = gripTargets(scene, other, held, points);
        const hold = solveHold(scene, side, holder, names, targets);
        const buried = Math.max(0, -signedDistance(targets[n]!, body) - 5);
        cost += (hold.miss * 6 + hold.hoist * 3 + buried * 4) / 3;
        if (i === 0) cost += Math.abs(hold.dx - lunge) * 0.15;
      });
      if (!best || cost < best.cost) best = { c, cost };
    }
    chosen.push(best!.c);
  });
  return chosen.map((c) => c.point);
}
