import { auctionPriceHistory, latestAuctionScan } from "@/lib/auctionScanStore";
import { fetchForeverBulk } from "@/lib/foreverDayChange";
import { blizzardAuctionSource, blizzardForeverMarket, refreshBlizzardAuctions } from "@/lib/blizzardAuctionMarket";
import warcraftStyles from "../warcraft.module.css";
import { AuctionMarket } from "./AuctionMarket";
import { auctionScope, scanAge, scanMarket } from "./auctionMarketData";
import styles from "./economy.module.css";
import { sampleCandleSeries, sampleMarket } from "./sampleMarket";

async function loadMarket(realm: string, faction: string) {
  const scope = auctionScope(realm, faction);
  const blizzard = blizzardForeverMarket(realm, faction);
  if (blizzard) await refreshBlizzardAuctions(blizzard);
  const source = blizzard ? blizzardAuctionSource : undefined;
  const latest = scope && latestAuctionScan(scope.realm, scope.faction, source);
  const now = Date.now();
  // One bulk archive read supplies each item's class (for its category) and its lowest-price change.
  const bulk = latest && blizzard ? await fetchForeverBulk(blizzard.house, latest.scannedAt * 1000) : undefined;
  const scanned = latest && scope ? scanMarket(auctionPriceHistory(scope.realm, scope.faction, 30, now, source), bulk?.classes) : undefined;
  const market = scanned
    ? bulk ? { ...scanned, items: scanned.items.map(item => ({ ...item, lowChange24: bulk.changes.get(Number(item.id)) })) } : scanned
    : sampleMarket;
  const age = latest ? scanAge(latest.scannedAt, now) : undefined;
  return { latest, market, age, blizzard };
}

export function EconomyLoading() {
  return <section id="economy" className={warcraftStyles.section} aria-labelledby="economy-heading">
    <h2 id="economy-heading">Auction House Economy</h2>
    <p role="status">Loading market prices…</p>
  </section>;
}

export async function EconomySection({ realm, faction, profileId }: { realm: string; faction: string; profileId?: string }) {
  const { latest, market, age, blizzard } = await loadMarket(realm, faction);
  const playerId = profileId ?? "admin";

  return <section id="economy" className={`${warcraftStyles.section} ${styles.embedded}`} aria-labelledby="economy-heading">
    <header className={styles.embeddedHeader}>
      <h2 id="economy-heading">Auction House Economy</h2>
      {!latest ? <span className={styles.preview}>Sample market data</span> : !blizzard && <p className={styles.scanFreshness}>
        {`Last scanned${latest.scannedBy ? ` by ${latest.scannedBy},` : ""}`}{" "}
        <time dateTime={new Date(latest.scannedAt * 1000).toISOString()}>{age}</time>
      </p>}
    </header>
    <AuctionMarket key={playerId} storageKey={`wow-forever-economy-v1:${playerId}`} watchlistEndpoint="/api/wow-forever/watchlist" changesEndpoint={blizzard && latest ? "/api/wow-forever/auction-changes" : undefined}
      market={market} sampleCandles={market.source === "sample" ? sampleCandleSeries : undefined}
      historyEndpoint={blizzard && latest ? "/api/wow-forever/auction-history" : undefined} />
  </section>;
}
