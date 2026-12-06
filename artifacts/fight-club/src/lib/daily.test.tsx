import { afterEach, describe, expect, it } from "vitest";
import { DAILY_BOUTS } from "@/content/daily";
import { boutForIndex, dailyIndex, dailyShareUrl, localDateString } from "./daily";

const EPOCH = "2026-12-15";
const originalTZ = process.env.TZ;
afterEach(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

describe("localDateString", () => {
  it("formats the device-local calendar date with zero padding", () => {
    expect(localDateString(new Date(2026, 0, 5, 23, 59, 59))).toBe("2026-01-05");
    expect(localDateString(new Date(2026, 11, 15, 0, 0, 0))).toBe("2026-12-15");
  });
});

describe("dailyIndex", () => {
  it("is 0 on the epoch day, 1 the next", () => {
    expect(dailyIndex(new Date(2026, 11, 15, 12), EPOCH)).toBe(0);
    expect(dailyIndex(new Date(2026, 11, 16, 12), EPOCH)).toBe(1);
  });

  it("flips exactly at local midnight", () => {
    expect(dailyIndex(new Date(2026, 11, 15, 23, 59, 59, 999), EPOCH)).toBe(0);
    expect(dailyIndex(new Date(2026, 11, 16, 0, 0, 0, 0), EPOCH)).toBe(1);
  });

  it("crosses month and year boundaries", () => {
    expect(dailyIndex(new Date(2026, 11, 31, 23, 59), EPOCH)).toBe(16);
    expect(dailyIndex(new Date(2027, 0, 1, 0, 0), EPOCH)).toBe(17);
    expect(dailyIndex(new Date(2027, 1, 1, 9), "2027-01-31")).toBe(1);
    expect(dailyIndex(new Date(2028, 2, 1, 9), "2028-02-28")).toBe(2); // leap year
  });

  it("is 0 for any date before the epoch", () => {
    expect(dailyIndex(new Date(2026, 11, 14, 23, 59), EPOCH)).toBe(0);
    expect(dailyIndex(new Date(2020, 0, 1), EPOCH)).toBe(0);
  });

  it("counts calendar days across DST changes, in zones that spring forward and fall back", () => {
    for (const tz of ["America/New_York", "Europe/London", "Australia/Sydney"]) {
      process.env.TZ = tz;
      // Walk 800 local days and require each to be exactly one more than the last.
      let expected = 0;
      for (let d = 0; d < 800; d++) {
        const noon = new Date(2026, 11, 15 + d, 12);
        const late = new Date(2026, 11, 15 + d, 23, 59, 59);
        const early = new Date(2026, 11, 15 + d, 0, 0, 0);
        expect(dailyIndex(noon, EPOCH), `${tz} day ${d} noon`).toBe(expected);
        expect(dailyIndex(late, EPOCH), `${tz} day ${d} late`).toBe(expected);
        expect(dailyIndex(early, EPOCH), `${tz} day ${d} early`).toBe(expected);
        expected += 1;
      }
    }
  });

  it("handles the New York spring-forward and fall-back days themselves", () => {
    process.env.TZ = "America/New_York";
    expect(dailyIndex(new Date(2027, 2, 14, 3, 0), "2027-03-13")).toBe(1); // 2:00 never exists that day
    expect(dailyIndex(new Date(2027, 2, 15, 0, 0), "2027-03-13")).toBe(2);
    expect(dailyIndex(new Date(2027, 10, 7, 1, 30), "2027-11-06")).toBe(1); // 1:30 happens twice that day
    expect(dailyIndex(new Date(2027, 10, 8, 0, 0), "2027-11-06")).toBe(2);
  });
});

describe("boutForIndex", () => {
  it("returns the entry at the index and wraps when the list runs out", () => {
    const n = DAILY_BOUTS.length;
    expect(boutForIndex(0)).toBe(DAILY_BOUTS[0]);
    expect(boutForIndex(n - 1)).toBe(DAILY_BOUTS[n - 1]);
    expect(boutForIndex(n)).toBe(DAILY_BOUTS[0]);
    expect(boutForIndex(n * 3 + 2)).toBe(DAILY_BOUTS[2]);
  });

  it("treats a negative or fractional index as the first entry's day", () => {
    expect(boutForIndex(-5)).toBe(DAILY_BOUTS[0]);
    expect(boutForIndex(2.7)).toBe(DAILY_BOUTS[2]);
  });
});

describe("dailyShareUrl", () => {
  it("is the spoiler-free daily share page under the base path", () => {
    expect(dailyShareUrl(14, "https://example.test", "/")).toBe("https://example.test/share/daily-14.html?n=14");
    expect(dailyShareUrl(3, "https://example.test", "/arena/")).toBe("https://example.test/arena/share/daily-3.html?n=3");
  });

  it("points a day past the end of the list at the page of the bout that repeats, carrying the real day number", () => {
    const n = DAILY_BOUTS.length;
    expect(dailyShareUrl(n + 2, "https://example.test", "/")).toBe(`https://example.test/share/daily-2.html?n=${n + 2}`);
  });
});
