import { describe, expect, it } from "vitest";
import { dailyChange } from "@/app/(site)/wow-forever/economy/auctionMarketData";
import { dayChanges } from "@/lib/foreverDayChange";

const bulk = (extra = {}) => ({
  house: { key: "us-2-110", grp: 1 },
  f: ["median", "ask", "open24"],
  items: [{ id: 1, o: [0, 130, 100] }, { id: 2, o: [0, 50, null] }, { id: 3, o: [0, 0, 10] }],
  ...extra,
});

describe("dayChanges", () => {
  it("returns percent change from the 24h open to the current lowest price", () => {
    const changes = dayChanges(bulk(), "us-2-110");
    expect(changes?.get(1)).toBeCloseTo(30);
    expect(changes?.has(2)).toBe(false);
    expect(changes?.has(3)).toBe(false);
  });

  it("rejects a response for another house or without the expected fields", () => {
    expect(dayChanges(bulk(), "us-2-113")).toBeUndefined();
    expect(dayChanges(bulk({ f: ["median"] }), "us-2-110")).toBeUndefined();
  });
});

describe("dailyChange", () => {
  const item = { id: "1", name: "x", category: "c", units: 1, prices: [100, 110] };
  it("prefers the archive's lowest-price 24h change, falling back to our own daily closes", () => {
    expect(dailyChange({ ...item, lowChange24: 5 })).toBe(5);
    expect(dailyChange(item)).toBeCloseTo(10);
  });
});

import { priceTiming } from "@/lib/foreverAuctionHistory";

describe("priceTiming", () => {
  const hourET = (t: number) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(t));
  const start = Date.UTC(2026, 10, 1, 5);
  const series = (days: number, price: (t: number, day: number) => number) => {
    const times = Array.from({ length: 24 * days }, (_, i) => start + i * 3_600_000);
    return { times, prices: times.map((t, i) => price(t, Math.floor(i / 24))) };
  };

  it("finds a window that is cheap and a window that is dear on most days", () => {
    const { times, prices } = series(14, t => hourET(t) >= 15 && hourET(t) <= 17 ? 80 : hourET(t) >= 21 && hourET(t) <= 23 ? 120 : 100);
    const timing = priceTiming(times, prices);
    expect(timing?.v).toBe(2);
    expect(timing?.buy?.hour).toBe(15);
    expect(timing?.buy?.hourPct).toBeLessThan(-10);
    expect(timing?.sell?.hour).toBe(21);
    expect(timing?.spanDays).toBe(14);
  });

  it("does not read a rising trend as a daily pattern", () => {
    const { times, prices } = series(14, (_, day) => 100 + day * 6);
    const timing = priceTiming(times, prices);
    expect(timing?.buy).toBeUndefined();
    expect(timing?.sell).toBeUndefined();
  });

  it("does not let one spike day create a pattern", () => {
    const { times, prices } = series(14, (t, day) => day === 9 && hourET(t) >= 3 && hourET(t) <= 6 ? 400 : 100);
    const timing = priceTiming(times, prices);
    expect(timing?.buy).toBeUndefined();
    expect(timing?.sell).toBeUndefined();
  });

  it("reports no pattern for a flat price", () => {
    const { times, prices } = series(14, () => 100);
    expect(priceTiming(times, prices)).toMatchObject({ buy: undefined, sell: undefined });
  });

  it("only names a weekday once there are enough occurrences of it", () => {
    const two = series(14, (t, day) => day % 7 === 3 ? 60 : 100);
    expect(priceTiming(two.times, two.prices)?.buy?.day).toBeUndefined(); // each weekday has just two occurrences
    const five = series(35, (t, day) => day % 7 === 3 ? 60 : 100);
    expect(priceTiming(five.times, five.prices)?.buy?.day).toBeDefined();
  });

  it("needs enough history", () => {
    const { times, prices } = series(5, () => 100);
    expect(priceTiming(times, prices)).toBeUndefined();
  });
});

import { medianChange24 } from "@/lib/foreverMedianChange";

describe("medianChange24", () => {
  const hour = 3_600_000;
  const t0 = Date.UTC(2026, 10, 29, 19, 26);
  const times = Array.from({ length: 25 }, (_, i) => t0 + i * hour);

  it("compares the newest median with the one 24 hours earlier", () => {
    const prices = times.map((_, i) => i === 0 ? 79 : i === 24 ? 86 : 85);
    expect(medianChange24(times, prices)).toBeCloseTo((86 / 79 - 1) * 100);
  });

  it("is not fooled by an unrelated lowest-price figure (Light Leather: +9%, not +43%)", () => {
    const prices = times.map((_, i) => i === 0 ? 79 : 86);
    expect(medianChange24(times, prices)!).toBeLessThan(10);
  });

  it("skips gaps and returns undefined when nothing is close to 24 hours earlier", () => {
    expect(medianChange24(times.slice(10), times.slice(10).map(() => 100))).toBeUndefined();
    expect(medianChange24([], [])).toBeUndefined();
    expect(medianChange24(times, times.map((_, i) => i === 24 ? null : 80))).toBeCloseTo(0);
  });
});
