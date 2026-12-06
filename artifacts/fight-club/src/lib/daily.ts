import { DAILY_BOUTS, DAILY_EPOCH, type DailyBout } from "@/content/daily";

/** Device-local calendar date as "YYYY-MM-DD". */
export function localDateString(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Days since 1970-01-01 for a calendar date, from its fields alone, so DST never changes a day's length. */
export function calendarDays(year: number, month0: number, day: number): number {
  return Math.round(Date.UTC(year, month0, day) / 86_400_000);
}

export function parseDateString(s: string): { y: number; m0: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]), m0 = Number(m[2]) - 1, d = Number(m[3]);
  const check = new Date(Date.UTC(y, m0, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m0 && check.getUTCDate() === d ? { y, m0, d } : null;
}

/** Number of local calendar days from the epoch date to `today`; 0 for today's date before the epoch. */
export function dailyIndex(today: Date, epoch: string = DAILY_EPOCH): number {
  const e = parseDateString(epoch);
  if (!e) return 0;
  const days = calendarDays(today.getFullYear(), today.getMonth(), today.getDate()) - calendarDays(e.y, e.m0, e.d);
  return Math.max(0, days);
}

/** The bout for a day number; the list repeats from the start when it runs out. */
export function boutForIndex(n: number): DailyBout {
  const len = DAILY_BOUTS.length;
  const i = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  return DAILY_BOUTS[i % len]!;
}
