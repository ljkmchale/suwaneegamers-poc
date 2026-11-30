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
