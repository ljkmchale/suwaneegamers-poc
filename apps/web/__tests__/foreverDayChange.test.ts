import { describe, expect, it } from "vitest";
import { dailyChange } from "@/app/(site)/wow-forever/economy/auctionMarketData";
import { dayChanges } from "@/lib/foreverDayChange";

const bulk = (extra = {}) => ({
  house: { key: "us-2-110", grp: 1 },
  f: ["ask", "median", "open24"],
  items: [{ id: 1, o: [0, 130, 100] }, { id: 2, o: [0, 50, null] }, { id: 3, o: [0, 0, 10] }],
  ...extra,
});

describe("dayChanges", () => {
  it("returns percent change from the 24h open to the current median", () => {
    const changes = dayChanges(bulk(), "us-2-110");
    expect(changes?.get(1)).toBeCloseTo(30);
    expect(changes?.has(2)).toBe(false);
    expect(changes?.has(3)).toBe(false);
  });

  it("rejects a response for another house or without the expected fields", () => {
    expect(dayChanges(bulk(), "us-2-113")).toBeUndefined();
    expect(dayChanges(bulk({ f: ["ask"] }), "us-2-110")).toBeUndefined();
  });
});

describe("dailyChange", () => {
  const item = { id: "1", name: "x", category: "c", units: 1, prices: [100, 110] };
  it("prefers the archive 24h change, falling back to our own daily closes", () => {
    expect(dailyChange({ ...item, change24: 5 })).toBe(5);
    expect(dailyChange(item)).toBeCloseTo(10);
  });
});

import { priceTiming } from "@/lib/foreverAuctionHistory";

describe("priceTiming", () => {
  // Hourly prices for two weeks: cheap at 15:00-17:00 Eastern, dear at 21:00-23:00 Eastern.
  const start = Date.UTC(2026, 10, 1, 5);
  const times = Array.from({ length: 24 * 14 }, (_, i) => start + i * 3_600_000);
  const hourET = (t: number) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(t));
  const prices = times.map(t => hourET(t) >= 15 && hourET(t) <= 17 ? 80 : hourET(t) >= 21 && hourET(t) <= 23 ? 120 : 100);

  it("finds the cheap and dear windows", () => {
    const timing = priceTiming(times, prices);
    expect(timing?.buyHour).toBe(15);
    expect(timing?.sellHour).toBe(21);
    expect(timing?.buyHourPct).toBeLessThan(-10);
    expect(timing?.weak).toBe(false);
    expect(timing?.spanDays).toBe(14);
  });

  it("flags a flat price as having no clear pattern", () => {
    expect(priceTiming(times, times.map(() => 100))?.weak).toBe(true);
  });

  it("needs enough history", () => {
    expect(priceTiming(times.slice(0, 30), prices.slice(0, 30))).toBeUndefined();
  });
});
