import type { Call } from "@/lib/arena";
import { localDateString, parseDateString } from "@/lib/daily";

/**
 * Device-only record of daily calls. The stored value is raw records only, so it can later be
 * attached to an account without loss:
 * `{ version: 1, calls: { "<local YYYY-MM-DD>": { n, call, result } } }`.
 * Records are keyed by the local calendar date the call was made, not by the day index, so moving
 * the daily epoch (or the pre-epoch days that all share index 0) can never collide or lock a
 * different bout; `n` says which bout the call was about. The streak and the lifetime right count
 * are derived from the records (`dailyStats`), never stored.
 */
export const DAILY_STORAGE_KEY = "animosity.daily.v1";

export type DailyRecord = { n: number; call: Call; result: "right" | "wrong" };
export type DailyData = { version: 1; calls: Record<string, DailyRecord> };

const empty = (): DailyData => ({ version: 1, calls: {} });

function defaultStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

function validRecord(v: unknown): v is DailyRecord {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r.n === "number" && Number.isInteger(r.n) && r.n >= 0
    && (r.call === "a" || r.call === "b" || r.call === "even")
    && (r.result === "right" || r.result === "wrong");
}

/** Reads the blob; `foreign` marks a parseable blob of another version, which must never be overwritten. */
function inspect(storage: Storage | null): { data: DailyData; foreign: boolean } {
  try {
    const raw = storage?.getItem(DAILY_STORAGE_KEY);
    if (!raw) return { data: empty(), foreign: false };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { data: empty(), foreign: false };
    const p = parsed as { version?: unknown; calls?: unknown };
    if (p.version !== 1) return { data: empty(), foreign: p.version !== undefined };
    if (typeof p.calls !== "object" || p.calls === null || Array.isArray(p.calls)) return { data: empty(), foreign: false };
    const calls: Record<string, DailyRecord> = {};
    for (const [k, v] of Object.entries(p.calls)) {
      if (parseDateString(k) !== null && validRecord(v)) calls[k] = { n: v.n, call: v.call, result: v.result };
    }
    return { data: { version: 1, calls }, foreign: false };
  } catch {
    return { data: empty(), foreign: false };
  }
}

/** Reads the stored records. Missing, corrupt, other-version or unreadable storage reads as empty; this never throws. */
export function readDaily(storage: Storage | null = defaultStorage()): DailyData {
  return inspect(storage).data;
}

/**
 * Records a date's call. The first call for a date and bout is locked and kept; a record for a
 * different bout on that date (the epoch moved) is superseded. Returns the data as it now stands.
 * Storage failures are swallowed, and a blob of another version is never written over.
 */
export function recordDailyCall(date: string, record: DailyRecord, storage: Storage | null = defaultStorage()): DailyData {
  const { data: current, foreign } = inspect(storage);
  const existing = current.calls[date];
  if (existing && existing.n === record.n) return current;
  const next: DailyData = { version: 1, calls: { ...current.calls, [date]: record } };
  if (!foreign) {
    try { storage?.setItem(DAILY_STORAGE_KEY, JSON.stringify(next)); } catch { /* unavailable or full: no record */ }
  }
  return next;
}

/** The previous local calendar date, by calendar arithmetic (DST-safe). */
function previousDate(date: string): string {
  const p = parseDateString(date)!;
  return localDateString(new Date(p.y, p.m0, p.d - 1, 12));
}

/**
 * Streak: consecutive local days with a recorded call, ending today, or ending yesterday while
 * today isn't played yet. Right: lifetime count of calls that were right. Skips leave no record.
 */
export function dailyStats(data: DailyData, today: Date): { streak: number; right: number; playedToday: boolean } {
  const todayStr = localDateString(today);
  const playedToday = todayStr in data.calls;
  let cursor = playedToday ? todayStr : previousDate(todayStr);
  let streak = 0;
  while (cursor in data.calls) {
    streak += 1;
    cursor = previousDate(cursor);
  }
  const right = Object.values(data.calls).filter((r) => r.result === "right").length;
  return { streak, right, playedToday };
}
