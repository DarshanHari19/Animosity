/**
 * The acceptance criteria for this phase, as one audit of what the stage would paint. Nothing here calls
 * into the solver's own choices: it reads frames, geometry and the data declared on rigs and clips.
 */
import { describe, expect, it, beforeAll } from "vitest";
import type { Env, Mode } from "@/lib/arena";
import traits from "../../../../../api-server/server/traits.json";
import { hanging } from "./grip";
import { apart, meetingOf, REACH, type Shapes, type Zone } from "./ink";
import { FACE_VISIBLE, facesCovered, gripCovered, GRIP_VISIBLE, outOfFrame } from "./look";
import { apply, samplePose } from "./pose";
import { OUTLINE } from "./rig-art";
import { RIGS, SPECIES } from "./rigs";
import { anchorPoint, fighterMatrices, fighterPolygons, fighterShapes, layoutScene, signedDistance, SOLE_INK, toStage, type Fighter, type Scene } from "./scene";
import { buildBout } from "./bout";
import { selectPairs } from "./pair-select";
import { BEAT_MS, PHASE_MS } from "./clock";
import { labFight } from "./lab-bout";
import { buildTimeline, frameAt, type Timeline } from "./timeline";
import type { Attack, Foot, SegmentSpec, Side, Species, Terrain } from "./types";

const mass = (name: Species) => (traits as unknown as { name: string; mass_kg: number }[]).find((a) => a.name === name)!.mass_kg;
export const PHONE = { width: 358, height: 340 };
export const DESKTOP = { width: 920, height: 440 };
export const PAIRS = SPECIES.flatMap((a) => SPECIES.map((b) => [a, b] as const));
const SIDES = ["red", "blue"] as const;
const other = (s: Side): Side => (s === "red" ? "blue" : "red");

const S = (action: SegmentSpec["action"], actor: Side | null, both?: boolean): SegmentSpec => ({ action, actor, both });
/** Every move after several different ones, by either corner and by neither. */
export const SEQUENCES: Record<string, SegmentSpec[]> = {
  a: [S("approach", "red", true), S("charge", "red"), S("bite", "blue"), S("dodge", "red"), S("grapple", "blue"), S("finish", "red")],
  b: [S("approach", "blue"), S("dodge", "red"), S("grapple", "red"), S("bite", "red"), S("charge", "blue"), S("finish", "blue")],
  c: [S("charge", "blue"), S("grapple", null), S("dodge", "blue"), S("approach", "red"), S("bite", null), S("drive_off", "red")],
  d: [S("approach", "red"), S("dodge", "blue"), S("breakoff", null), S("charge", null), S("grapple", "red"), S("drive_off", "blue")],
};

const ENVIRONMENTS: Record<Terrain, Env> = { sand: "land", shallows: "shallow_water", ocean: "deep_water" };
const MODES: readonly Mode[] = ["realistic", "forced_fight"];

/**
 * The bouts the lab's fight adapter narrates on this floor, exactly as the live stage would play them: one for
 * each pair and mode that gets beats at all, mirrors included.
 */
export function narrated(terrain: Terrain, pairs: readonly (readonly [Species, Species])[] = PAIRS) {
  return pairs.flatMap(([red, blue]) => MODES.flatMap((mode) => {
    const fight = labFight(red, blue, ENVIRONMENTS[terrain], mode);
    if (!fight.beats.length) return [];
    const bout = buildBout({ beats: fight.beats, outcome: fight.result.outcome, mode, environment: ENVIRONMENTS[terrain], red, blue });
    return [{ red, blue, mode, specs: bout.segments }];
  }));
}

const ATTACKS = new Set(["charge", "bite", "grapple", "finish"]);
/** The disc around an intended contact point inside which ink may meet: a mouthful or a paw's width. */
const zoneRadius = (scale: number) => Math.min(40, Math.max(10, 20 * scale)) * REACH;
/** When a strike may be in contact, in beat time: as it lands and through the longest hit-stop; a hold, while it is on. */
const STRIKE = [650, PHASE_MS + 250] as const, HOLD = [PHASE_MS - 250, BEAT_MS - PHASE_MS + 650] as const;
/** The settled hold, in beat time: while it lasts the gripping limbs are looked at, and a face is covered for no reason. */
export const SETTLED = [900, 2100] as const;
const OFFSET = 2.5, FRAME = 1000 / 60;

/**
 * How far the deepest corner of `from` reaches into `into`, in px. A corner is not counted where a blow is landing: in
 * a zone, between the striking limb and what it strikes.
 */
function sunk(from: Shapes, into: Shapes, zones: readonly Zone[]): number {
  let deep = 0;
  const [mine, theirs] = [from.of!, into.of!];
  from.polys.forEach((poly, i) => {
    // The bodies: trunks, ears, heads and limbs reach where they like, and what must stay readable of those is the face.
    if (mine.owners[i] !== "body" || apart(from.boxes[i]!, into.box, 0)) return;
    for (const [x, y] of poly) {
      if (x < into.box.minX || x > into.box.maxX || y < into.box.minY || y > into.box.maxY) continue;
      into.polys.forEach((other, j) => {
        if (theirs.owners[j] !== "body") return;
        const d = -signedDistance([x, y], [other]);
        if (d <= deep) return;
        const excused = zones.some((z) => (x - z.at[0]) ** 2 + (y - z.at[1]) ** 2 <= z.r * z.r
          && ((z.by === mine.side && !!z.limb?.has(mine.owners[i]!) && !!z.onto?.has(theirs.owners[j]!))
            || (z.by === theirs.side && !!z.limb?.has(theirs.owners[j]!) && !!z.onto?.has(mine.owners[i]!))));
        if (!excused) deep = d;
      });
    }
  });
  return deep;
}

export type Faults = Record<"ground" | "overlap" | "face" | "touch" | "clear" | "grip" | "snap" | "travel" | "frame", string[]>;

/** How far two bodies may overlap away from the blow itself, in px: the stage is about 2.6 times as wide on the desktop. */
export const OVERLAP = { phone: 8, desktop: 16 } as const;
/**
 * How far apart the polygons of a dodged blow's lunger and the dodger must stay, in px: the width of the outline, so that
 * their ink does not meet. NEAR more than that, and they are looked at every millisecond. How far off the body a blow's anchor may land.
 */
export const CLEAR = OUTLINE, NEAR = 12, TOUCH = 6;
/** The least an attack travels on the phone, in px. */
export const MIN_ATTACK_TRAVEL = 20;
/** How long, in a row, a face may be covered as a grapple starts or ends, in a roll or fall or around a blow's contact, in ms; and every look at faces is this many ms apart. */
export const COVER_MS = 250, FACE_STEP = 33;
/**
 * `pnpm test:rig-dense` sets RIG_DENSE and reads every bout every 11 ms, from two starts that share no grid with the solver. The
 * ordinary run reads every pair, floor and size through complete beats every FACE_STEP ms, from one start.
 */
export const DENSE = process.env.RIG_DENSE === "1";
export const LOOK_STEP = DENSE ? 11 : FACE_STEP;
const SNAP_STARTS = DENSE ? [1.7, 9.4] : [1.7];
/** How far over its limit an anchor may go in a single frame (not over two), in px. */
export const SNAP_SLACK = 2;

/** The worst fault per move, so a failure reads as a list of broken moves and not a wall of instants. */
export function collector() {
  const found = new Map<string, { kind: keyof Faults; by: number; text: string }>();
  return {
    /** `text` may be a function, which is only called for a fault that is kept: most looks find none. */
    note(kind: keyof Faults, where: string, by: number, text: string | (() => string)) {
      const key = `${kind}|${where}`;
      if (by > 0 && by > (found.get(key)?.by ?? 0)) found.set(key, { kind, by, text: `${where}: ${typeof text === "function" ? text() : text}` });
    },
    list(): Faults {
      const out: Faults = { ground: [], overlap: [], face: [], touch: [], clear: [], grip: [], snap: [], travel: [], frame: [] };
      for (const f of found.values()) out[f.kind].push(f.text);
      return out;
    },
  };
}

/** Is this side's clip inside one of its named fast windows? */
function authored(tl: Timeline, time: number, side: Side): string | null {
  const beat = Math.min(tl.segments.length - 1, Math.floor(time / BEAT_MS));
  const track = tl.segments[beat]!.tracks[side];
  if (!track.clip) return null;
  const t = track.time(time - beat * BEAT_MS);
  return track.clip.quick?.find((q) => t >= q.from && t <= q.to)?.why ?? null;
}

/** Has the clip, or the stance held over it, declared this foot off the ground? */
function declaredUp(tl: Timeline, time: number, side: Side, foot: Foot): boolean {
  const beat = Math.min(tl.segments.length - 1, Math.floor(time / BEAT_MS));
  const track = tl.segments[beat]!.tracks[side];
  const wall = time - beat * BEAT_MS;
  // A stance is taken up and let go of around the hold.
  // The stance carries the clip's own contact lifts with it, from a little before the grip closes until it has let go.
  if (track.lean.use && wall >= PHASE_MS - 500 && wall <= BEAT_MS - PHASE_MS + 740
    && (track.lean.use.lifted?.includes(foot) || (track.clip && (samplePose(track.clip, track.clip.contact.t).free?.[foot] ?? 0) > 0))) return true;
  if (!track.clip) return false;
  const t = track.time(wall);
  return !!track.clip.lifts?.some((l) => l.feet.includes(foot) && t > l.from && (l.to === undefined || t < l.to));
}

/** How far each leg's own sole is below the ground, in pixels; nothing for swimmers. */
export function soles(scene: Scene, side: Side, fighter: Fighter): [Foot, number][] {
  const p = scene[side];
  const rig = RIGS[p.species];
  if (p.afloat) return [];
  const m = fighterMatrices(scene, side, fighter);
  const low = new Map<Foot, number>();
  for (const part of rig.parts) {
    const foot = /^([nf][fh])\d$/.exec(part.joint)?.[1] as Foot | undefined;
    if (!foot) continue;
    for (const s of part.shapes) {
      if (s.detail) continue;
      s.pts.forEach((pt, i) => {
        low.set(foot, Math.max(low.get(foot) ?? -Infinity, toStage(p, apply(m[s.bind?.[i] ?? part.joint]!, pt), fighter.dx, fighter.dy)[1]));
      });
    }
  }
  // The ink, outline included, against the floor line: positive is sunk into it.
  return [...low].map(([foot, y]) => [foot, y + SOLE_INK - scene.groundY]);
}

/** The places the two may meet just now: the declared striking limb against the declared receiving regions. */
export function declaredZones(scene: Scene, spec: SegmentSpec, fighters: Record<Side, Fighter>, wall: number): Zone[] {
  const attack = ATTACKS.has(spec.action) ? (spec.action as Attack) : null;
  const actors: readonly Side[] = spec.actor ? [spec.actor] : SIDES;
  const open = attack === "grapple" ? HOLD : STRIKE;
  if (!attack || wall < open[0] || wall > open[1]) return [];
  return actors.flatMap((by) => {
    const pair = RIGS[scene[by].species].contacts[attack];
    const them = RIGS[scene[other(by)].species];
    const onto = new Set(pair.onto.flatMap((region) => them.regions[region]!));
    for (const limb of (pair.spare ?? []).flatMap((region) => them.regions[region] ?? [])) onto.delete(limb);
    // Two that strike at once may cross weapons.
    const weapons = new Set<string>();
    if (actors.length > 1) for (const limb of [...them.contacts[attack].limb, ...(them.contacts[attack].clash ?? [])]) weapons.add(limb);
    for (const limb of weapons) onto.add(limb);
    const extras: Zone[] = (pair.also ?? []).map((extra) => {
      const there = new Set(extra.onto.flatMap((region) => them.regions[region] ?? []));
      return { at: anchorPoint(scene, by, fighters[by], extra.at), r: extra.reach * scene[by].scale, by, limb: new Set(extra.limb), onto: there };
    });
    return [...extras, ...pair.strike.flatMap((name) => {
      const at = anchorPoint(scene, by, fighters[by], name), r = zoneRadius(scene[by].scale);
      const zones: Zone[] = [{ at, r, by, limb: new Set(pair.limb), onto }];
      if (actors.length > 1 && pair.clash?.length) zones.push({ at, r, by, limb: new Set(pair.clash), onto: weapons });
      return zones;
    })];
  });
}

export function auditBout(found: ReturnType<typeof collector>, scene: Scene, specs: readonly SegmentSpec[], label: string, step: number, withSnaps = true) {
  const tl = buildTimeline(scene, specs, 4);
  const phone = scene.width < 500;
  specs.forEach((spec, beat) => {
    const where = `${label}#${beat} ${spec.action} ${spec.actor ?? "both"}`;
    const attack = ATTACKS.has(spec.action) ? (spec.action as Attack) : null;
    const actors: readonly Side[] = spec.actor ? [spec.actor] : SIDES;
    const falls = (side: Side) => (spec.action === "finish" || spec.action === "knockdown") && !actors.includes(side);

    // How long each face is covered, in ms: the longest run in a row while a grapple starts or ends, a roll, a fall or a blow on it is
    // happening, and in all at any other time.
    // A covered run is one of an event if any look in it falls in a roll, a fall, a grapple's start or end or a blow's window, however far it goes on after.
    type Run = { len: number; event: boolean; from: number; to: number };
    const none = (): Run => ({ len: 0, event: false, from: 0, to: 0 });
    const run: Record<Side, Run> = { red: none(), blue: none() };
    const during: Record<Side, number> = { red: 0, blue: 0 }, otherwise: Record<Side, number> = { red: 0, blue: 0 };
    const spans: Record<Side, [number, number]> = { red: [Infinity, 0], blue: [Infinity, 0] };
    const close = (side: Side) => {
      const r = run[side];
      if (r.len) {
        if (r.event) during[side] = Math.max(during[side], r.len);
        else {
          otherwise[side] += r.len;
          spans[side] = [Math.min(spans[side][0], r.from), Math.max(spans[side][1], r.to)];
        }
      }
      run[side] = none();
    };
    // Around a blow's contact, a face of either animal in it may be painted over: the striker's behind the struck, or the other way round.
    const inBlow = !!attack && attack !== "grapple";
    // Likewise a fall or a roll: a face of either animal in it may be painted over by the other.
    const falling = spec.action === "finish" || spec.action === "knockdown";
    for (let wall = OFFSET; wall < BEAT_MS; wall += step) {
      const f = frameAt(tl, beat * BEAT_MS + wall);
      const polys = { red: fighterPolygons(scene, "red", f.fighters.red), blue: fighterPolygons(scene, "blue", f.fighters.blue) };
      // Every foot by itself: on the ground unless declared off it just now, and never under it. A body being
      // thrown or rolled over carries its raised feet where it likes.
      for (const side of SIDES) for (const [foot, below] of soles(scene, side, f.fighters[side])) {
        const up = declaredUp(tl, beat * BEAT_MS + wall, side, foot);
        if (up && ((falls(side) && wall > PHASE_MS) || authored(tl, beat * BEAT_MS + wall, side) === "roll")) continue;
        found.note("ground", `${where} ${side} ${foot}`, (up ? below : Math.abs(below)) - 2, () => `${foot} ${below.toFixed(1)}px below at ${wall}`);
      }
      // The whole stage is shaken; the ink, outline included, stays inside it on all four edges and out of the caption.
      const outside = outOfFrame(scene, [...polys.red, ...polys.blue], f.fx.shake);
      found.note("frame", where, outside, () => `ink is ${outside.toFixed(1)}px outside the stage or under the caption at ${Math.round(beat * BEAT_MS + wall)}`);
      const zones = declaredZones(scene, spec, f.fighters, wall);
      const shape = { red: fighterShapes(scene, "red", f.fighters.red, polys.red), blue: fighterShapes(scene, "blue", f.fighters.blue, polys.blue) };
      // A hold is read by the visual rules instead (look-audit.ts): bodies may overlap in a clinch.
      if (spec.action !== "grapple") {
        // How deep the one reaches into the other: the blow's own limb may be in what it strikes.
        const deep = Math.max(sunk(shape.red, shape.blue, zones), sunk(shape.blue, shape.red, zones));
        found.note("overlap", where, deep - OVERLAP[phone ? "phone" : "desktop"], () => `bodies overlap ${deep.toFixed(1)}px at ${wall}`);
        if (spec.action === "dodge" && spec.actor) {
          const lunger = other(spec.actor);
          // Ink to ink, the lunger's whole body against the dodger's. The nearest the two come is rarely on a look: where they are
          // near, every millisecond either side of it is read.
          if (meetingOf(shape[lunger], shape[spec.actor], [], CLEAR + NEAR)) {
            const now = beat * BEAT_MS + wall;
            for (let ms = Math.max(0, now - step); ms <= Math.min(tl.total, now + step); ms++) {
              const g = frameAt(tl, ms);
              const hit = meetingOf(fighterShapes(scene, lunger, g.fighters[lunger]), fighterShapes(scene, spec.actor, g.fighters[spec.actor]), [], CLEAR);
              if (hit) found.note("clear", where, 1, `the lunger's ink comes within ${CLEAR}px of the dodger's at ${hit.map((v) => v.toFixed(0))} at ${(ms - beat * BEAT_MS).toFixed(0)}`);
            }
          }
        }
      }
      // Every beat, whole, at every look: only the one painted behind can be covered, and boxes that don't meet
      // can't cover anything. A face is painted over for a moment in a roll, a fall or as a blow lands on it, and never otherwise.
      const front: Side = f.front ?? "blue", behind = other(front);
      if (Math.round((wall - OFFSET) / step) % Math.round(FACE_STEP / step) === 0) {
        const near = !apart(shape.red.box, shape.blue.box, 0);
        const seen = near ? facesCovered(scene, behind, f.fighters[behind], f.fighters[front]) : { face: 0, eye: 0 };
        if (seen.face > 1 - FACE_VISIBLE || seen.eye > 0) {
          const now = beat * BEAT_MS + wall;
          const event = SIDES.some((side) => authored(tl, now, side) === "roll") || (falling && wall > PHASE_MS) || (inBlow && wall >= STRIKE[0] && wall <= STRIKE[1])
            || (spec.action === "grapple" && (wall < SETTLED[0] || wall > SETTLED[1]));
          const r = run[behind];
          if (!r.len) r.from = Math.round(wall);
          r.len += Math.max(step, FACE_STEP);
          r.to = Math.round(wall);
          r.event ||= event;
        } else close(behind);
        // Each gripping limb of the holder, by itself, stays at least 60% in view while the hold is settled.
        if (near && spec.action === "grapple" && spec.actor === behind && wall >= SETTLED[0] && wall <= SETTLED[1]) {
          const hidden = gripCovered(scene, behind, f.fighters[behind], f.fighters[front]);
          found.note("grip", `${where} ${behind} hidden`, hidden - (1 - GRIP_VISIBLE), () => `a gripping limb is ${(hidden * 100).toFixed(0)}% hidden at ${wall}`);
        }
      }
      if (spec.action === "grapple" && wall >= PHASE_MS && wall <= BEAT_MS - PHASE_MS) {
        for (const side of spec.actor ? actors : SIDES) for (const name of RIGS[scene[side].species].contacts.grapple.strike) {
          const gap = signedDistance(anchorPoint(scene, side, f.fighters[side], name), polys[other(side)]);
          found.note("grip", `${where} ${side} ${name}`, gap - 6, () => `${gap.toFixed(1)}px off at ${wall}`);
        }
      }
    }

    for (const side of SIDES) close(side);
    for (const side of SIDES) {
      found.note("face", `${where} ${side}`, otherwise[side], `its face is covered for ${otherwise[side]} ms outside any roll, fall or blow (from ${spans[side][0]} to ${spans[side][1]})`);
      found.note("face", `${where} ${side} event`, during[side] - COVER_MS, `its face is covered for ${during[side]} ms in a row as a grapple starts or ends, in a roll or fall or around a blow`);
    }
    // A blow lands on its target: the striking anchor is at the other's surface, and not buried in it, once it has landed.
    if (attack && attack !== "grapple") for (const side of actors) {
      const f = frameAt(tl, beat * BEAT_MS + PHASE_MS + 1);
      const victim = fighterPolygons(scene, other(side), f.fighters[other(side)]);
      const gap = signedDistance(anchorPoint(scene, side, f.fighters[side], RIGS[scene[side].species].contacts[attack].strike[0]!), victim);
      const ys = victim.flat().map((p) => p[1]), height = Math.max(...ys) - Math.min(...ys);
      found.note("touch", `${where} ${side}`, Math.max(gap - TOUCH, -gap - Math.max(6, height * 0.08)), `the blow ends ${gap.toFixed(1)}px from its target`);
    }
    // A dodge is a lunge at the one dodging; when both dodge (a mirror match) nobody is lunged at.
    const lunging: readonly Side[] = spec.action === "dodge" ? (spec.actor ? [other(spec.actor)] : []) : attack ? actors : [];
    if (phone) for (const side of lunging) {
      let back = Infinity;
      for (let wall = 0; wall <= PHASE_MS; wall += 25) back = Math.min(back, frameAt(tl, beat * BEAT_MS + wall).fighters[side].dx);
      const travel = frameAt(tl, beat * BEAT_MS + PHASE_MS).fighters[side].dx - back;
      found.note("travel", `${where} ${side}`, MIN_ATTACK_TRAVEL - travel, `travels ${travel.toFixed(1)}px`);
    }
  });
  if (withSnaps) snaps(found, scene, tl, specs, label);
}

/** The fast moment, if any, the clip declares for this joint just now: its own joints and what hangs off them. */
function fastAt(scene: Scene, tl: Timeline, time: number, side: Side, joint: string): string | null {
  const beat = Math.min(tl.segments.length - 1, Math.floor(time / BEAT_MS));
  const track = tl.segments[beat]!.tracks[side];
  if (!track.clip) return null;
  const rig = RIGS[scene[side].species];
  const t = track.time(time - beat * BEAT_MS);
  return track.clip.quick?.find((q) => t >= q.from && t <= q.to && q.joints.some((j) => hanging(rig, j).includes(joint)))?.why ?? null;
}

/**
 * No anchor moves more than 1% of the stage per 5 ms, over one frame and over two, read off the rendered
 * coordinates from starts that share no grid with the solver. Strikes, leaps, turns and impacts may go five
 * times that, for the joints and the time their clip declares.
 */
export function snaps(found: ReturnType<typeof collector>, scene: Scene, tl: Timeline, specs: readonly SegmentSpec[], label: string) {
  const anchorsAt = (time: number) => {
    const f = frameAt(tl, time);
    return SIDES.map((side) => {
      const m = fighterMatrices(scene, side, f.fighters[side]);
      return Object.keys(RIGS[scene[side].species].anchors).map((name) => anchorPoint(scene, side, f.fighters[side], name, m));
    });
  };
  for (const offset of SNAP_STARTS) {
    const seen: ReturnType<typeof anchorsAt>[] = [];
    for (let i = 0, t = offset; t < tl.total; i++, t = offset + i * FRAME) {
      seen.push(anchorsAt(t));
      for (const frames of [1, 2]) {
        const before = seen[i - frames];
        if (!before) continue;
        const from = t - frames * FRAME;
        SIDES.forEach((side, s) => {
          const rig = RIGS[scene[side].species];
          const names = Object.keys(rig.anchors);
          // One percent of the stage per 5 ms, rounded as the criteria state it (3.6 px on the phone, 9.2 px on the desktop).
          const base = (Math.ceil(scene.width * 0.1) / 10) * ((frames * FRAME) / 5);
          seen[i]![s]!.forEach(([x, y], a) => {
            const [px, py] = before[s]![a]!;
            const moved = Math.hypot(x - px, y - py);
            if (moved <= base) return;
            const joint = rig.anchors[names[a]!]!.joint;
            // A single frame may be SNAP_SLACK px over: a frame is a coarse sample of a fast, smooth move.
            const limit = base * (fastAt(scene, tl, from, side, joint) ?? fastAt(scene, tl, t, side, joint) ? 5 : 1) + (frames === 1 ? SNAP_SLACK : 0);
            const beat = Math.min(specs.length - 1, Math.floor(from / BEAT_MS));
            found.note("snap", `${label}#${beat} ${specs[beat]!.action} ${side}`, moved - limit,
              () => `${names[a]} moved ${moved.toFixed(0)}px (limit ${limit.toFixed(0)}) at ${(t - beat * BEAT_MS).toFixed(0)}`);
          });
        });
      }
    }
  }
}

/** The snap faults of `specs` on every pair and floor, for tests that play one long bout. */
export function snapAudit(size: typeof PHONE, specs: readonly SegmentSpec[], terrains: readonly Terrain[] = ["sand", "shallows", "ocean"],
  pairs: readonly (readonly [Species, Species])[] = selectPairs(PAIRS)): string[] {
  const found = collector();
  for (const terrain of terrains) for (const [a, b] of pairs) {
    const scene = layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
    snaps(found, scene, buildTimeline(scene, specs, 4), specs, `${a} v ${b} ${terrain}`);
  }
  return found.list().snap;
}

export function audit(size: typeof PHONE, terrain: Terrain, sequences: Record<string, SegmentSpec[]> = SEQUENCES,
  pairs: readonly (readonly [Species, Species])[] = selectPairs(PAIRS), step = LOOK_STEP): Faults {
  const found = collector();
  for (const [a, b] of pairs) {
    const scene = layoutScene(size, { species: a, mass: mass(a) }, { species: b, mass: mass(b) }, terrain);
    for (const [name, specs] of Object.entries(sequences)) auditBout(found, scene, specs, `${a} v ${b} ${name}`, step);
    for (const bout of narrated(terrain, [[a, b]])) auditBout(found, scene, bout.specs, `${a} v ${b} narrated ${bout.mode}`, step);
  }
  return found.list();
}

export function describeAcceptance(size: typeof PHONE, terrain: Terrain) {
  describe(`acceptance: ${terrain}, ${size.width} wide, every pair`, () => {
    let faults: Faults;
    beforeAll(() => { faults = audit(size, terrain); }, 300_000);
    const first = (list: string[]) => [list.length, ...list.slice(0, 12)];
    it("keeps every standing foot on the ground", () => expect(first(faults.ground)).toEqual([0]));
    it("never overlaps bodies past the limit, away from the blow", () => expect(first(faults.overlap)).toEqual([0]));
    it("keeps every face in view, but as a blow lands on it or in a roll or fall", () => expect(first(faults.face)).toEqual([0]));
    it("lands every blow on its target, within 6 px", () => expect(first(faults.touch)).toEqual([0]));
    it("keeps a dodged lunge's ink clear of the dodger, at the closest approach", () => expect(first(faults.clear)).toEqual([0]));
    it("holds every grip within 6 px", () => expect(first(faults.grip)).toEqual([0]));
    it("keeps every fighter's ink inside the stage on all four edges and out from under the caption", () => expect(first(faults.frame)).toEqual([0]));
    it("never snaps outside authored strikes, throws and rolls", () => expect(first(faults.snap)).toEqual([0]));
    if (size.width < 500) it(`gives every attack at least ${MIN_ATTACK_TRAVEL} px of travel`, () => expect(first(faults.travel)).toEqual([0]));
  });
}
