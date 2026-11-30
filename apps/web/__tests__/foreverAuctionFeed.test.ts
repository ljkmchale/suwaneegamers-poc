import { describe, expect, it } from "vitest";
import { summarizeForeverAuctions } from "@/lib/foreverAuctionFeed";
import { observedCandles } from "@/lib/foreverAuctionHistory";
import { movingAverage } from "@/app/(site)/wow-forever/economy/auctionMarketData";

describe("WoW Forever auction API prices", () => {
  it("combines per-unit and stack listings, excludes bid-only auctions and deduplicates listing IDs", () => {
    const item = { id: 2319 };
    const results = summarizeForeverAuctions([
      { id: 1, item, quantity: 2, buyout: 200 },
      { id: 2, item, quantity: 1, buyout: 999 },
      { id: 3, item, quantity: 50 },
      { id: 4, item: { id: 4234 }, quantity: 4, buyout: 403 },
    ], [
      { id: 2, item, quantity: 2, unit_price: 120 },
      { id: 5, item, quantity: 0, unit_price: 1 },
    ]);
    expect(results).toEqual([
      { itemId: 2319, quantity: 4, low: 100, median: 110 },
      { itemId: 4234, quantity: 4, low: 101, median: 101 },
    ]);
  });

  it("aggregates only observed hourly medians by Eastern date and leaves missing days blank", () => {
    const data = observedCandles([
      Date.UTC(2026, 10, 24, 4), Date.UTC(2026, 10, 24, 4, 30),
      Date.UTC(2026, 10, 24, 6), Date.UTC(2026, 10, 26, 12),
    ], [100, 90, null, 120]);
    expect(data.candles).toEqual({
      "2026-11-23": { open: 100, high: 100, low: 90, close: 90 },
      "2026-11-26": { open: 120, high: 120, low: 120, close: 120 },
    });
    expect(movingAverage([100, 90, null, 120, 140], 2)).toEqual([null, 95, null, null, 130]);
  });
});
