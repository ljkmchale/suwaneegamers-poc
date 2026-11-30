import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";

const mem = new Database(":memory:");
mem.pragma("foreign_keys = ON");
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => mem }));

import { auctionPriceHistory, latestAuctionScan, saveAuctionScan } from "@/lib/auctionScanStore";

const NOON = Date.UTC(2026, 10, 30, 17, 0, 0); // Nov 30 2026, noon Eastern
const at = (daysBack: number, hourOffset = 0) => Math.floor(NOON / 1000) - daysBack * 86400 + hourOffset * 3600;
const scan = (scannedAt: number, median: number) => ({
  realm: "Whitemane", faction: "Alliance", scannedAt, scannedBy: "A",
  items: [{ itemId: 2589, name: "Linen Cloth", quantity: 50, low: median - 5, median }],
});

describe("auction scan store", () => {
  it("ignores a re-upload of the same scan", () => {
    expect(saveAuctionScan(scan(at(0), 100), "a@x.com").duplicate).toBe(false);
    expect(saveAuctionScan(scan(at(0), 100), "a@x.com").duplicate).toBe(true);
    expect(latestAuctionScan("Whitemane")?.itemCount).toBe(1);
  });

  it("builds daily history oldest-first, latest scan of a day wins, gaps stay null", () => {
    saveAuctionScan(scan(at(2), 90), "a@x.com");
    saveAuctionScan(scan(at(0, 1), 120), "a@x.com"); // later the same day as the 100 above
    const history = auctionPriceHistory("Whitemane", "Alliance", 7, NOON);
    expect(history.days).toHaveLength(7);
    expect(history.days[6]).toBe("2026-11-30");
    const linen = history.items[0];
    expect(linen.prices[6]).toBe(120);
    expect(linen.prices[4]).toBe(90);
    expect(linen.prices[5]).toBeNull();
  });

  it("keeps distinct Eastern calendar days across the fall clock change", () => {
    const history = auctionPriceHistory("Whitemane", "Alliance", 3, Date.UTC(2026, 10, 2, 4, 30));
    expect(history.days).toEqual(["2026-10-30", "2026-10-31", "2026-11-01"]);
  });
});
