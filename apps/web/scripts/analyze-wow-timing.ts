// Daily buy/sell timing analysis for every item any member is watching.
//
// Reads the union of all saved watchlists, pulls each item's 30-day hourly history from the public
// auction archive, and saves its cheapest/dearest weekday and window to wow_item_timing. The item
// page shows the saved result. Scheduler job id: "wow-timing".
//
// Run manually:  cd apps/web && npx tsx scripts/analyze-wow-timing.ts
import { blizzardForeverMarket } from "@/lib/blizzardAuctionMarket";
import { fetchForeverAuctionHistory } from "@/lib/foreverAuctionHistory";
import { getWarcraftHub } from "@/lib/wowForever";
import { saveItemTiming, watchedItemIds } from "@/lib/wowItemTiming";

const PAUSE_MS = 400; // be polite to the public archive

async function main() {
  const hub = getWarcraftHub();
  const market = blizzardForeverMarket(hub.realm, hub.faction);
  if (!market) { console.log("No Blizzard Forever market configured; nothing to analyse."); return; }
  const ids = watchedItemIds();
  console.log(`[${new Date().toISOString()}] Analysing ${ids.length} watched item(s) for ${market.faction} house ${market.house}`);

  let patterns = 0, steady = 0, failed = 0;
  for (const id of ids) {
    try {
      const history = await fetchForeverAuctionHistory(market.house, id);
      if (!history) { failed++; continue; }
      saveItemTiming(market.house, id, history.timing);
      if (history.timing && (history.timing.buy || history.timing.sell)) patterns++; else steady++;
    } catch (error) {
      failed++;
      console.warn(`Item ${id}:`, error instanceof Error ? error.message : error);
    }
    await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
  }
  console.log(`Done: ${patterns} with a reliable pattern, ${steady} with none or too little history, ${failed} failed.`);
  if (ids.length && failed === ids.length) process.exitCode = 1;
}

main().catch(error => { console.error(error); process.exit(1); });
