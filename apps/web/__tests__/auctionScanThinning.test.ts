import { describe, expect, it } from "vitest";
import { auctionPriceHistory, saveAuctionScan, thinAuctionPrices } from "@/lib/auctionScanStore";
import { getDb } from "@/lib/db";

const realm = "Thinning Test Realm";
const now = Date.parse("2026-06-30T16:00:00Z");

function scan(iso: string, items: [number, number][]) {
  saveAuctionScan({
    realm, faction: "Alliance", scannedAt: Date.parse(iso) / 1000, scannedBy: "test",
    items: items.map(([itemId, median]) => ({ itemId, name: `Item ${itemId}`, quantity: median, low: median - 1, median })),
  }, "test");
}

const rowCount = () => (getDb().prepare(
  "SELECT COUNT(*) AS n FROM wow_auction_prices p JOIN wow_auction_scans s ON s.id = p.scan_id WHERE s.realm = ?",
).get(realm) as { n: number }).n;

describe("thinAuctionPrices", () => {
  it("drops hourly rows older than 3 days and leaves the chart unchanged", () => {
    // An old day: all its hourly rows go; the daily summary still charts it.
    scan("2026-06-05T14:00:00Z", [[1, 100], [2, 200]]);
    scan("2026-06-05T18:00:00Z", [[1, 110]]);
    // A recent day keeps every hourly pull.
    scan("2026-06-28T14:00:00Z", [[1, 120]]);
    scan("2026-06-28T18:00:00Z", [[1, 130]]);

    const history = auctionPriceHistory(realm, "Alliance", 30, now);
    expect(rowCount()).toBe(5);

    thinAuctionPrices(now);

    expect(rowCount()).toBe(2);
    expect(auctionPriceHistory(realm, "Alliance", 30, now)).toEqual(history);
    expect(thinAuctionPrices(now)).toBe(0);
  });
});
