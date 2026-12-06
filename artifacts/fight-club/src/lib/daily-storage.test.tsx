import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAILY_STORAGE_KEY, dailyStats, readDaily, recordDailyCall, type DailyData, type DailyRecord } from "./daily-storage";

const rec = (date: string, result: "right" | "wrong" = "right", call: DailyRecord["call"] = "a"): DailyRecord => ({ call, result, date });
const data = (calls: Record<string, DailyRecord>): DailyData => ({ version: 1, calls });
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

beforeEach(() => window.localStorage.clear());
afterEach(() => window.localStorage.clear());

/** A Storage whose every access throws, like Safari private mode or a blocked-cookies profile. */
const throwing: Storage = {
  get length(): number { throw new Error("denied"); },
  clear() { throw new Error("denied"); },
  getItem() { throw new Error("denied"); },
  key() { throw new Error("denied"); },
  removeItem() { throw new Error("denied"); },
  setItem() { throw new Error("denied"); },
};

describe("readDaily", () => {
  it("reads empty when nothing is stored", () => {
    expect(readDaily()).toEqual({ version: 1, calls: {} });
  });

  it.each([
    ["not JSON", "{oops"],
    ["null", "null"],
    ["an array", "[]"],
    ["a string", '"hi"'],
    ["the wrong version", JSON.stringify({ version: 2, calls: { "0": rec("2026-12-15") } })],
    ["no calls object", JSON.stringify({ version: 1 })],
    ["calls as an array", JSON.stringify({ version: 1, calls: [rec("2026-12-15")] })],
  ])("reads empty (and does not throw) for %s", (_label, raw) => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, raw);
    expect(readDaily()).toEqual({ version: 1, calls: {} });
  });

  it("drops only the malformed entries and keeps the good ones", () => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ version: 1, calls: {
      "0": rec("2026-12-15"),
      "1": { call: "c", result: "right", date: "2026-12-16" },
      "2": { call: "a", result: "maybe", date: "2026-12-17" },
      "3": { call: "a", result: "right", date: "yesterday" },
      "4": { call: "a", result: "right", date: "2026-02-30" },
      "x": rec("2026-12-19"),
      "5": null,
      "6": rec("2026-12-21", "wrong", "even"),
    } }));
    expect(readDaily()).toEqual(data({ "0": rec("2026-12-15"), "6": rec("2026-12-21", "wrong", "even") }));
  });

  it("behaves as empty when storage throws", () => {
    expect(readDaily(throwing)).toEqual({ version: 1, calls: {} });
  });

  it("behaves as empty when storage is unavailable", () => {
    expect(readDaily(null)).toEqual({ version: 1, calls: {} });
  });
});

describe("recordDailyCall", () => {
  it("stores the raw record under the day index in the documented shape", () => {
    const next = recordDailyCall(3, rec("2026-12-18", "wrong", "even"));
    expect(next).toEqual(data({ "3": rec("2026-12-18", "wrong", "even") }));
    expect(JSON.parse(window.localStorage.getItem(DAILY_STORAGE_KEY)!)).toEqual({
      version: 1,
      calls: { "3": { call: "even", result: "wrong", date: "2026-12-18" } },
    });
    expect(readDaily()).toEqual(next);
  });

  it("stores raw records only, never a streak or a counter", () => {
    recordDailyCall(0, rec("2026-12-15"));
    recordDailyCall(1, rec("2026-12-16"));
    const raw = JSON.parse(window.localStorage.getItem(DAILY_STORAGE_KEY)!);
    expect(Object.keys(raw).sort()).toEqual(["calls", "version"]);
    for (const r of Object.values(raw.calls) as object[]) expect(Object.keys(r).sort()).toEqual(["call", "date", "result"]);
  });

  it("locks the first call: a second record for the same day changes nothing", () => {
    recordDailyCall(2, rec("2026-12-17", "right", "a"));
    const again = recordDailyCall(2, rec("2026-12-17", "wrong", "b"));
    expect(again.calls["2"]).toEqual(rec("2026-12-17", "right", "a"));
    expect(readDaily().calls["2"]).toEqual(rec("2026-12-17", "right", "a"));
  });

  it("keeps other days' records", () => {
    recordDailyCall(0, rec("2026-12-15"));
    recordDailyCall(1, rec("2026-12-16", "wrong", "b"));
    expect(Object.keys(readDaily().calls)).toEqual(["0", "1"]);
  });

  it("does not throw when storage throws, and still returns the record it would have kept", () => {
    expect(() => recordDailyCall(0, rec("2026-12-15"), throwing)).not.toThrow();
    expect(recordDailyCall(0, rec("2026-12-15"), throwing).calls["0"]).toEqual(rec("2026-12-15"));
    expect(() => recordDailyCall(0, rec("2026-12-15"), null)).not.toThrow();
  });

  it("recovers from corrupt storage by starting clean", () => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, "{oops");
    expect(recordDailyCall(4, rec("2026-12-19"))).toEqual(data({ "4": rec("2026-12-19") }));
  });
});

describe("dailyStats", () => {
  it("is zero with no records", () => {
    expect(dailyStats(data({}), at(2026, 12, 15))).toEqual({ streak: 0, right: 0, playedToday: false });
  });

  it("counts consecutive local days ending today", () => {
    const d = data({ "0": rec("2026-12-15"), "1": rec("2026-12-16", "wrong", "b"), "2": rec("2026-12-17") });
    expect(dailyStats(d, at(2026, 12, 17))).toEqual({ streak: 3, right: 2, playedToday: true });
  });

  it("keeps a streak that ended yesterday while today is unplayed", () => {
    const d = data({ "0": rec("2026-12-15"), "1": rec("2026-12-16") });
    expect(dailyStats(d, at(2026, 12, 17))).toEqual({ streak: 2, right: 2, playedToday: false });
  });

  it("resets the streak after a missed day but keeps the lifetime right count", () => {
    const d = data({ "0": rec("2026-12-15"), "1": rec("2026-12-16"), "3": rec("2026-12-18", "wrong", "b") });
    expect(dailyStats(d, at(2026, 12, 18))).toEqual({ streak: 1, right: 2, playedToday: true });
    expect(dailyStats(d, at(2026, 12, 20))).toEqual({ streak: 0, right: 2, playedToday: false });
  });

  it("does not let a skipped day (no record) extend the streak", () => {
    const d = data({ "0": rec("2026-12-15"), "2": rec("2026-12-17") });
    expect(dailyStats(d, at(2026, 12, 17)).streak).toBe(1);
  });

  it("counts a date once even if two records share it", () => {
    const d = data({ "0": rec("2026-12-15"), "7": rec("2026-12-15") });
    expect(dailyStats(d, at(2026, 12, 15)).streak).toBe(1);
  });

  it("crosses month and year boundaries", () => {
    const d = data({ "0": rec("2026-12-30"), "1": rec("2026-12-31"), "2": rec("2027-01-01"), "3": rec("2027-01-02") });
    expect(dailyStats(d, at(2027, 1, 2)).streak).toBe(4);
    const feb = data({ "0": rec("2028-02-28"), "1": rec("2028-02-29"), "2": rec("2028-03-01") });
    expect(dailyStats(feb, at(2028, 3, 1)).streak).toBe(3);
  });

  it("is not thrown off by DST changes", () => {
    const prev = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const d = data({ "0": rec("2027-03-13"), "1": rec("2027-03-14"), "2": rec("2027-03-15"), "3": rec("2027-11-06"), "4": rec("2027-11-07"), "5": rec("2027-11-08") });
      expect(dailyStats(d, at(2027, 3, 15)).streak).toBe(3);
      expect(dailyStats(d, at(2027, 11, 8, 0)).streak).toBe(3);
    } finally {
      if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev;
    }
  });

  it("ignores records dated in the future", () => {
    const d = data({ "9": rec("2026-12-24") });
    expect(dailyStats(d, at(2026, 12, 20))).toMatchObject({ streak: 0, playedToday: false });
  });
});
