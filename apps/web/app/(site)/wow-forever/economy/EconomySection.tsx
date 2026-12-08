import type { ReactNode } from "react";
import { auctionPriceHistory, latestAuctionScan } from "@/lib/auctionScanStore";
import { fetchForeverBulk } from "@/lib/foreverDayChange";
import { blizzardAuctionSource, blizzardForeverMarket, refreshBlizzardAuctions } from "@/lib/blizzardAuctionMarket";
import warcraftStyles from "../warcraft.module.css";
import { AuctionMarket } from "./AuctionMarket";
import { auctionScope, scanAge, scanMarket } from "./auctionMarketData";
import styles from "./economy.module.css";
import { sampleCandleSeries, sampleMarket } from "./sampleMarket";

const snapshotTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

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

function EconomyHeader({ children }: { children?: ReactNode }) {
  return <header className={styles.embeddedHeader}>
    <h2 id="economy-heading">Auction House Economy</h2>
    {children}
  </header>;
}

export function EconomyLoading() {
  return <section id="economy" className={`${warcraftStyles.section} ${styles.embedded}`} aria-labelledby="economy-heading">
    <EconomyHeader><p className={styles.scanFreshness} role="status">Loading market prices…</p></EconomyHeader>
  </section>;
}

export async function EconomySection({ realm, faction, profileId }: { realm: string; faction: string; profileId?: string }) {
  const { latest, market, age, blizzard } = await loadMarket(realm, faction);
  const playerId = profileId ?? "admin";

  return <section id="economy" className={`${warcraftStyles.section} ${styles.embedded}`} aria-labelledby="economy-heading">
    <EconomyHeader>
      {!latest ? <span className={styles.preview}>Sample market data</span> : <p className={styles.scanFreshness}>
        {blizzard ? "Prices as of" : `Last scanned${latest.scannedBy ? ` by ${latest.scannedBy},` : ""}`}{" "}
        <time dateTime={new Date(latest.scannedAt * 1000).toISOString()}>{blizzard ? snapshotTime.format(latest.scannedAt * 1000) : age}</time>
      </p>}
    </EconomyHeader>
    <AuctionMarket key={playerId} storageKey={`wow-forever-economy-v1:${playerId}`} watchlistEndpoint="/api/wow-forever/watchlist" changesEndpoint={blizzard && latest ? "/api/wow-forever/auction-changes" : undefined}
      market={market} sampleCandles={market.source === "sample" ? sampleCandleSeries : undefined}
      historyEndpoint={blizzard && latest ? "/api/wow-forever/auction-history" : undefined} />
  </section>;
}
