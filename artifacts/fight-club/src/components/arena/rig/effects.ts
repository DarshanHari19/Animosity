/** Arcade impact effects. Everything is a pure function of a seed and an age in ms, so scrubbing replays it. */
import type { Vec } from "./types";

/** mulberry32: a small seeded generator. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Offset = { x: number; y: number };

/** The most a shake moves the stage, sideways and up, in px. */
export const SHAKE_MAX = { x: 4, y: 1.4 };

/** A directional jolt of 2 to 4 px that dies away within 90 to 140 ms. With no direction (`0`: nobody struck) it only jolts up and down. */
export function shakeAt(seed: number, age: number, dir: 1 | -1 | 0): Offset {
  const r = rng(seed);
  const amp = 2 + r() * 2;
  const life = 90 + r() * 50;
  if (age < 0 || age >= life) return { x: 0, y: 0 };
  const mag = amp * (1 - age / life) ** 1.3;
  return { x: dir === 0 ? 0 : dir * mag * Math.cos(age * 0.1), y: mag * 0.35 * Math.sin(age * 0.13) };
}

export type Line = { x1: number; y1: number; x2: number; y2: number; width: number; opacity: number };

/** 4 to 8 speed dashes trailing behind a mover. `box.x` is its rear edge, `box.dir` its heading. */
export function dashLines(seed: number, box: { x: number; top: number; bottom: number; dir: 1 | -1 }, progress: number): Line[] {
  const r = rng(seed);
  const n = 4 + Math.floor(r() * 5);
  const height = box.bottom - box.top;
  return Array.from({ length: n }, (_, i) => {
    const y = box.top + height * ((i + 0.25 + r() * 0.5) / n);
    const x1 = box.x - box.dir * (2 + r() * 8 + progress * 6);
    const length = height * (0.35 + r() * 0.5) * (1 - progress * 0.4);
    return { x1, y1: y, x2: x1 - box.dir * length, y2: y, width: 2 + r() * 2.5, opacity: 1 - progress * 0.55 };
  });
}

/** An angular star around the contact point: alternating long and short spikes. */
export function burstPoints(seed: number, x: number, y: number, radius: number): Vec[] {
  const r = rng(seed);
  const spikes = 8 + Math.floor(r() * 4);
  const turn = r() * Math.PI;
  return Array.from({ length: spikes * 2 }, (_, i) => {
    const angle = turn + (i * Math.PI) / spikes;
    const reach = radius * (i % 2 === 0 ? 0.95 + r() * 0.38 : 0.44 + r() * 0.14);
    return [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach] as Vec;
  });
}

export type Puff = { x: number; y: number; r: number; opacity: number };
export const DUST_LIFE = 420;

/** Chunky dust thrown from each planted foot: it drifts out, rises, falls back and fades. */
export function dustPuffs(seed: number, feet: Vec[], age: number, size: number): Puff[] {
  if (age < 0 || age >= DUST_LIFE) return [];
  const r = rng(seed);
  const u = age / DUST_LIFE;
  return feet.flatMap(([fx, fy]) => Array.from({ length: 3 }, (_, i) => {
    const side = i === 0 ? -1 : i === 1 ? 1 : r() - 0.5;
    const spread = (10 + r() * 16) * size;
    const rise = (6 + r() * 12) * size;
    return {
      x: fx + side * spread * (1 - (1 - u) ** 2),
      y: Math.min(fy + 2, fy - rise * 4 * u * (1 - u * 0.75)),
      r: (3 + r() * 3.5) * size * (0.6 + u * 0.7),
      opacity: 0.85 * (1 - u),
    };
  }));
}
