import type { Call } from "@/lib/arena";
import { localDateString, parseDateString } from "@/lib/daily";

/**
 * Device-only record of daily calls. The stored value is raw records only, so it can later be
 * attached to an account without loss: `{ version: 1, calls: { "<day index>": { call, result, date } } }`.
 * The streak and the lifetime right count are derived from it (`dailyStats`), never stored.
 * `date` is the local calendar date the call was made; it, not the index, drives the streak, so
 * moving the daily epoch never breaks one.
 */
export const DAILY_STORAGE_KEY = "animosity.daily.v1";

export type DailyRecord = { call: Call; result: "right" | "wrong"; date: string };
export type DailyData = { version: 1; calls: Record<string, DailyRecord> };

const empty = (): DailyData => ({ version: 1, calls: {} });

function defaultStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

function validRecord(v: unknown): v is DailyRecord {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return (r.call === "a" || r.call === "b" || r.call === "even")
    && (r.result === "right" || r.result === "wrong")
    && typeof r.date === "string" && parseDateString(r.date) !== null;
}

/** Reads the stored records. Missing, corrupt or unreadable storage reads as empty; this never throws. */
export function readDaily(storage: Storage | null = defaultStorage()): DailyData {
  try {
    const raw = storage?.getItem(DAILY_STORAGE_KEY);
    if (!raw) return empty();
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return empty();
    const p = parsed as { version?: unknown; calls?: unknown };
    if (p.version !== 1 || typeof p.calls !== "object" || p.calls === null || Array.isArray(p.calls)) return empty();
    const calls: Record<string, DailyRecord> = {};
    for (const [k, v] of Object.entries(p.calls)) {
      if (/^\d+$/.test(k) && validRecord(v)) calls[k] = { call: v.call, result: v.result, date: v.date };
    }
    return { version: 1, calls };
  } catch {
    return empty();
  }
}

/**
 * Records a day's call unless that day already has one (the first call is locked). Returns the
 * data as it now stands; a storage failure is swallowed and the app carries on without a record.
 */
export function recordDailyCall(index: number, record: DailyRecord, storage: Storage | null = defaultStorage()): DailyData {
  const current = readDaily(storage);
  const key = String(index);
  if (current.calls[key]) return current;
  const next: DailyData = { version: 1, calls: { ...current.calls, [key]: record } };
  try { storage?.setItem(DAILY_STORAGE_KEY, JSON.stringify(next)); } catch { /* unavailable or full: no record */ }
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
  const dates = new Set(Object.values(data.calls).map((r) => r.date));
  const todayStr = localDateString(today);
  const playedToday = dates.has(todayStr);
  let cursor = playedToday ? todayStr : previousDate(todayStr);
  let streak = 0;
  while (dates.has(cursor)) {
    streak += 1;
    cursor = previousDate(cursor);
  }
  const right = Object.values(data.calls).filter((r) => r.result === "right").length;
  return { streak, right, playedToday };
}
