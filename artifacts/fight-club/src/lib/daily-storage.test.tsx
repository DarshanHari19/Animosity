import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAILY_STORAGE_KEY, dailyStats, readDaily, recordDailyCall, type DailyData, type DailyRecord } from "./daily-storage";

const rec = (n: number, result: "right" | "wrong" = "right", call: DailyRecord["call"] = "a"): DailyRecord => ({ n, call, result });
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
    ["the wrong version", JSON.stringify({ version: 2, calls: { "2026-12-15": rec(0) } })],
    ["no calls object", JSON.stringify({ version: 1 })],
    ["calls as an array", JSON.stringify({ version: 1, calls: [rec(0)] })],
  ])("reads empty (and does not throw) for %s", (_label, raw) => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, raw);
    expect(readDaily()).toEqual({ version: 1, calls: {} });
  });

  it("drops only the malformed entries and keeps the good ones", () => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ version: 1, calls: {
      "2026-12-15": rec(0),
      "2026-12-16": { n: 1, call: "c", result: "right" },
      "2026-12-17": { n: 2, call: "a", result: "maybe" },
      "2026-12-18": { n: -1, call: "a", result: "right" },
      "2026-12-19": { n: 1.5, call: "a", result: "right" },
      "2026-12-20": { call: "a", result: "right" },
      "yesterday": rec(5),
      "2026-02-30": rec(6),
      "2026-12-22": null,
      "2026-12-23": rec(8, "wrong", "even"),
    } }));
    expect(readDaily()).toEqual(data({ "2026-12-15": rec(0), "2026-12-23": rec(8, "wrong", "even") }));
  });

  it("behaves as empty when storage throws or is unavailable", () => {
    expect(readDaily(throwing)).toEqual({ version: 1, calls: {} });
    expect(readDaily(null)).toEqual({ version: 1, calls: {} });
  });
});

describe("recordDailyCall", () => {
  it("stores the raw record under the local date in the documented shape", () => {
    const next = recordDailyCall("2026-12-18", rec(3, "wrong", "even"));
    expect(next).toEqual(data({ "2026-12-18": rec(3, "wrong", "even") }));
    expect(JSON.parse(window.localStorage.getItem(DAILY_STORAGE_KEY)!)).toEqual({
      version: 1,
      calls: { "2026-12-18": { n: 3, call: "even", result: "wrong" } },
    });
    expect(readDaily()).toEqual(next);
  });

  it("stores raw records only, never a streak or a counter", () => {
    recordDailyCall("2026-12-15", rec(0));
    recordDailyCall("2026-12-16", rec(1));
    const raw = JSON.parse(window.localStorage.getItem(DAILY_STORAGE_KEY)!);
    expect(Object.keys(raw).sort()).toEqual(["calls", "version"]);
    for (const r of Object.values(raw.calls) as object[]) expect(Object.keys(r).sort()).toEqual(["call", "n", "result"]);
  });

  it("records two different pre-epoch dates independently (both are day index 0)", () => {
    recordDailyCall("2026-12-06", rec(0, "right", "a"));
    recordDailyCall("2026-12-07", rec(0, "wrong", "b"));
    expect(readDaily().calls).toEqual({ "2026-12-06": rec(0, "right", "a"), "2026-12-07": rec(0, "wrong", "b") });
  });

  it("locks the first call: a second record for the same date and bout changes nothing", () => {
    recordDailyCall("2026-12-17", rec(2, "right", "a"));
    const again = recordDailyCall("2026-12-17", rec(2, "wrong", "b"));
    expect(again.calls["2026-12-17"]).toEqual(rec(2, "right", "a"));
    expect(readDaily().calls["2026-12-17"]).toEqual(rec(2, "right", "a"));
  });

  it("lets a different bout supersede a stale record for the same date (the epoch moved)", () => {
    recordDailyCall("2026-12-17", rec(9, "right", "a"));
    expect(recordDailyCall("2026-12-17", rec(2, "wrong", "b")).calls["2026-12-17"]).toEqual(rec(2, "wrong", "b"));
  });

  it("does not throw when storage throws, and still returns the record it would have kept", () => {
    expect(() => recordDailyCall("2026-12-15", rec(0), throwing)).not.toThrow();
    expect(recordDailyCall("2026-12-15", rec(0), throwing).calls["2026-12-15"]).toEqual(rec(0));
    expect(() => recordDailyCall("2026-12-15", rec(0), null)).not.toThrow();
  });

  it("recovers from corrupt (unparseable) storage by starting clean", () => {
    window.localStorage.setItem(DAILY_STORAGE_KEY, "{oops");
    expect(recordDailyCall("2026-12-19", rec(4))).toEqual(data({ "2026-12-19": rec(4) }));
  });

  it("never overwrites a blob with another version: it reads as empty and writes are skipped", () => {
    const foreign = JSON.stringify({ version: 2, calls: { "2026-12-15": { whatever: true } }, extra: "keep me" });
    window.localStorage.setItem(DAILY_STORAGE_KEY, foreign);
    expect(readDaily()).toEqual({ version: 1, calls: {} });
    const result = recordDailyCall("2026-12-16", rec(1));
    expect(result.calls["2026-12-16"]).toEqual(rec(1)); // still usable in memory
    expect(window.localStorage.getItem(DAILY_STORAGE_KEY)).toBe(foreign);
  });
});

describe("dailyStats", () => {
  it("is zero with no records", () => {
    expect(dailyStats(data({}), at(2026, 12, 15))).toEqual({ streak: 0, right: 0, playedToday: false });
  });

  it("counts consecutive local days ending today", () => {
    const d = data({ "2026-12-15": rec(0), "2026-12-16": rec(1, "wrong", "b"), "2026-12-17": rec(2) });
    expect(dailyStats(d, at(2026, 12, 17))).toEqual({ streak: 3, right: 2, playedToday: true });
  });

  it("keeps a streak that ended yesterday while today is unplayed", () => {
    const d = data({ "2026-12-15": rec(0), "2026-12-16": rec(1) });
    expect(dailyStats(d, at(2026, 12, 17))).toEqual({ streak: 2, right: 2, playedToday: false });
  });

  it("resets the streak after a missed day but keeps the lifetime right count", () => {
    const d = data({ "2026-12-15": rec(0), "2026-12-16": rec(1), "2026-12-18": rec(3, "wrong", "b") });
    expect(dailyStats(d, at(2026, 12, 18))).toEqual({ streak: 1, right: 2, playedToday: true });
    expect(dailyStats(d, at(2026, 12, 20))).toEqual({ streak: 0, right: 2, playedToday: false });
  });

  it("does not let a skipped day (no record) extend the streak", () => {
    const d = data({ "2026-12-15": rec(0), "2026-12-17": rec(2) });
    expect(dailyStats(d, at(2026, 12, 17)).streak).toBe(1);
  });

  it("counts pre-epoch days, which all share index 0, as separate days", () => {
    const d = data({ "2026-12-05": rec(0), "2026-12-06": rec(0), "2026-12-07": rec(0) });
    expect(dailyStats(d, at(2026, 12, 7)).streak).toBe(3);
  });

  it("crosses month and year boundaries", () => {
    const d = data({ "2026-12-30": rec(0), "2026-12-31": rec(1), "2027-01-01": rec(2), "2027-01-02": rec(3) });
    expect(dailyStats(d, at(2027, 1, 2)).streak).toBe(4);
    const feb = data({ "2028-02-28": rec(0), "2028-02-29": rec(1), "2028-03-01": rec(2) });
    expect(dailyStats(feb, at(2028, 3, 1)).streak).toBe(3);
  });

  it("is not thrown off by DST changes", () => {
    const prev = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const d = data({ "2027-03-13": rec(0), "2027-03-14": rec(1), "2027-03-15": rec(2), "2027-11-06": rec(3), "2027-11-07": rec(4), "2027-11-08": rec(5) });
      expect(dailyStats(d, at(2027, 3, 15)).streak).toBe(3);
      expect(dailyStats(d, at(2027, 11, 8, 0)).streak).toBe(3);
    } finally {
      if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev;
    }
  });

  it("ignores records dated in the future for the streak", () => {
    expect(dailyStats(data({ "2026-12-24": rec(9) }), at(2026, 12, 20))).toMatchObject({ streak: 0, playedToday: false });
  });
});
