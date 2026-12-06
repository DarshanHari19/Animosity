import { DAILY_BOUTS, DAILY_EPOCH, type DailyBout } from "@/content/daily";
import { dailySharePageName } from "@/lib/site-metadata";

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

const trimBase = (base: string) => base.replace(/\/$/, "");

/** `/daily/<n>` under the app's base path. */
export function dailyPath(n: number, base: string): string {
  return `${trimBase(base)}/daily/${n}`;
}

/** Whether a pathname is a daily route, and the day it names: a number, or null when `/daily` or invalid. */
export function parseDailyPath(pathname: string, base: string): { n: number | null } | null {
  const b = trimBase(base);
  if (!pathname.startsWith(b)) return null;
  const m = /^\/daily(?:\/([^/]*))?\/?$/.exec(pathname.slice(b.length));
  if (!m) return null;
  const seg = m[1] ?? "";
  const n = /^\d+$/.test(seg) && Number.isSafeInteger(Number(seg)) ? Number(seg) : null;
  return { n };
}

/**
 * The spoiler-free link for a daily: a static share page with its own poster that redirects to
 * `/daily/<n>`. The schedule repeats, so the page is the one for `n % length`; `?n=<n>` carries the
 * real day, which the page's script uses when it matches that page.
 */
export function dailyShareUrl(n: number, origin: string, base: string): string {
  const day = Number.isSafeInteger(n) ? Math.max(0, n) : 0;
  const url = new URL(`${base}share/${dailySharePageName(day % DAILY_BOUTS.length)}`, origin);
  url.searchParams.set("n", String(day));
  return url.href;
}
