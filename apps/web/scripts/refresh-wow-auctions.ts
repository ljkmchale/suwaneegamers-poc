// Hourly refresh of the WoW Forever auction snapshot.
//
// Without this the snapshot only refreshes when someone loads the economy
// section (refreshBlizzardAuctions skips anything newer than 55 minutes), so an
// unvisited site's ticker goes stale. Scheduler job id: "wow-auctions".
//
// Run manually:  cd apps/web && npx tsx scripts/refresh-wow-auctions.ts
import { blizzardAuctionSource, blizzardForeverMarket, refreshBlizzardAuctions } from "@/lib/blizzardAuctionMarket";
import { latestAuctionScan, thinAuctionPrices } from "@/lib/auctionScanStore";
import { getWarcraftHub } from "@/lib/wowForever";

async function main() {
  const hub = getWarcraftHub();
  // Every party shares the hub's realm and faction (see EconomySection).
  const market = blizzardForeverMarket(hub.realm, hub.faction);
  const markets = new Map<number, NonNullable<typeof market>>();
  if (market) markets.set(market.house, market);
  if (!markets.size) { console.log("No Blizzard Forever market configured; nothing to refresh."); return; }

  for (const market of markets.values()) {
    await refreshBlizzardAuctions(market);
    const latest = latestAuctionScan(market.realm, market.faction, blizzardAuctionSource);
    const age = latest ? Math.round((Date.now() - latest.scannedAt * 1000) / 60_000) : undefined;
    console.log(`[${new Date().toISOString()}] ${market.realm} ${market.faction}: ${latest ? `latest snapshot ${age} min old` : "no snapshot saved"}`);
    if (age === undefined || age > 90) process.exitCode = 1;
  }

  const removed = thinAuctionPrices();
  if (removed) console.log(`Thinned ${removed} superseded hourly price rows.`);
}

main().catch(error => { console.error(error); process.exit(1); });
