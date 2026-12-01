import type { RequestHandler } from "express";
import { isIP } from "node:net";
import { FightError } from "./errors";

const MINUTE_MS = 60_000;

/**
 * Shared client identity for every per-client limit. IPv4 is the address itself,
 * IPv4-mapped IPv6 (::ffff:a.b.c.d) is the embedded IPv4, and any other IPv6
 * address collapses to its /64 prefix, because one subscriber controls at least a /64
 * and could otherwise mint unlimited keys. Zone IDs are ignored. Anything that does
 * not parse is returned unchanged.
 */
export function clientKey(ip: string): string {
  const bare = ip.split("%")[0]!;
  const family = isIP(bare);
  if (family === 4) return bare;
  if (family !== 6) return ip;
  let text = bare.toLowerCase();
  const tail = text.lastIndexOf(":") + 1;
  if (text.slice(tail).includes(".")) {
    // Rewrite an embedded dotted IPv4 tail as two hex groups.
    const o = text.slice(tail).split(".").map(Number);
    text = `${text.slice(0, tail)}${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`;
  }
  const [head = "", rest] = text.split("::");
  const front = head ? head.split(":") : [];
  const back = rest === undefined ? [] : rest ? rest.split(":") : [];
  const groups = rest === undefined ? front
    : [...front, ...Array<string>(8 - front.length - back.length).fill("0"), ...back];
  const values = groups.map((group) => parseInt(group, 16));
  if (values.length !== 8 || values.some(Number.isNaN)) return ip;
  if (values.slice(0, 5).every((value) => value === 0) && values[5] === 0xffff) {
    return `${values[6]! >> 8}.${values[6]! & 255}.${values[7]! >> 8}.${values[7]! & 255}`;
  }
  return `${values.slice(0, 4).map((value) => value.toString(16)).join(":")}::/64`;
}

/** Fixed one-minute window per client key (see clientKey); only mounted on POST /fight. */
export function createFightRateLimiter(now: () => number = Date.now): RequestHandler {
  const clients = new Map<string, { count: number; expires: number }>();
  let lastSweep = now();
  return (req, res, next) => {
    const time = now();
    if (time - lastSweep >= MINUTE_MS) {
      for (const [ip, window] of clients) if (window.expires <= time) clients.delete(ip);
      lastSweep = time;
    }
    const ip = clientKey(req.ip ?? req.socket.remoteAddress ?? "unknown");
    let window = clients.get(ip);
    if (!window || window.expires <= time) {
      window = { count: 0, expires: time + MINUTE_MS };
      clients.set(ip, window);
    }
    if (window.count >= 10) {
      res.setHeader("Retry-After", Math.max(1, Math.ceil((window.expires - time) / 1000)));
      res.status(429).json({
        code: "FIGHT_RATE_LIMITED",
        error: "Too many fight requests from this IP. Limit: 10 per minute. Try again after the Retry-After interval.",
      });
      return;
    }
    window.count++;
    next();
  };
}

export function parseNarrationDailyCap(raw: string | undefined): number {
  const value = raw ?? "200";
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new FightError("NARRATION_CAP_CONFIGURATION",
      "NARRATION_DAILY_CAP must be a non-negative safe integer.", 503);
  }
  return Number(value);
}

/** Synchronous admission prevents concurrent requests from overspending slots. */
export function createNarrationDailyCap(
  limit?: number, now: () => number = Date.now,
): () => void {
  let day = "";
  let calls = 0;
  return () => {
    const cap = limit ?? parseNarrationDailyCap(process.env.NARRATION_DAILY_CAP);
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; calls = 0; }
    if (calls >= cap) {
      throw new FightError("NARRATION_DAILY_CAP_REACHED",
        "Daily narration provider-call cap reached. All attempts, including retries, count. Try again after midnight UTC.", 429);
    }
    calls++;
  };
}

// Shared by every production fight, including environmental-favored narration.
export const reserveNarrationCall = createNarrationDailyCap();

/** Maximum distinct client keys tracked per UTC day by the per-client narration budget. */
export const CLIENT_BUDGET_MAX_KEYS = 50_000;

/** Default fresh model narrations per client per UTC day. 0 means no fresh narrations at all (not "disabled"). */
export function parseNarrationClientCap(raw: string | undefined): number {
  const value = raw ?? "20";
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new FightError("NARRATION_CAP_CONFIGURATION",
      "NARRATION_PER_CLIENT_DAILY_CAP must be a non-negative safe integer.", 503);
  }
  return Number(value);
}

/**
 * Per-client budget of fresh model narrations (cache misses that reach the narrator),
 * counted once per narration, not per provider retry. Synchronous admission keeps
 * concurrent requests from overspending. In memory, one process, reset at UTC midnight.
 * When maxKeys distinct clients are tracked, new keys are refused (fail closed) rather
 * than evicting existing ones, so an attacker cannot evict their own counter by flooding
 * keys; known clients keep their remaining budget.
 */
export function createClientNarrationBudget(
  limit?: number, now: () => number = Date.now, maxKeys: number = CLIENT_BUDGET_MAX_KEYS,
): (key: string) => () => void {
  let day = "";
  const used = new Map<string, number>();
  return (key) => {
    const cap = limit ?? parseNarrationClientCap(process.env.NARRATION_PER_CLIENT_DAILY_CAP);
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; used.clear(); }
    const count = used.get(key);
    if (count === undefined ? (cap <= 0 || used.size >= maxKeys) : count >= cap) {
      throw new FightError("NARRATION_CLIENT_CAP_REACHED",
        "Per-client daily narration limit reached. Try again after midnight UTC.", 429);
    }
    used.set(key, (count ?? 0) + 1);
    const reservedDay = day;
    // Refund for a reservation that never reached a model call. Idempotent; a no-op
    // after the UTC day rolled over. Keys that drop to zero leave the map.
    let released = false;
    return () => {
      if (released || reservedDay !== day) return;
      released = true;
      const current = used.get(key) ?? 0;
      if (current <= 1) used.delete(key); else used.set(key, current - 1);
    };
  };
}
