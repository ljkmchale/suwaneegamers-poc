import type { PriceHistory } from "@/lib/auctionScanStore";
import { auctionCategory, type ItemClass } from "./auctionCategories";

export type AuctionItem = {
  id: string;
  name: string;
  category: string;
  units: number;
  lowestBuyout?: number;
  observedAt?: number;
  prices: readonly (number | null)[];
  /** Percent change in the lowest listed price over about 24 hours, from the public archive's bulk feed. */
  lowChange24?: number;
};

export type AuctionMarketData = {
  source: "sample" | "scan";
  days: readonly string[];
  items: readonly AuctionItem[];
};

type AuctionScope = { realm: string; faction: string };

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function auctionDateLabel(day: string) {
  return shortDate.format(new Date(`${day}T00:00:00Z`));
}

export function auctionScope(realm: string, faction: string): AuctionScope | undefined {
  const realmName = realm.trim();
  const factionName = /^(Alliance|Horde)(?:\b|$)/i.exec(faction.trim())?.[1].toLowerCase();
  if (!realmName || /^to be decided$/i.test(realmName) || !factionName) return;
  return { realm: realmName, faction: factionName === "alliance" ? "Alliance" : "Horde" };
}

export function scanMarket(history: PriceHistory, classes?: ReadonlyMap<number, ItemClass>): AuctionMarketData {
  return {
    source: "scan",
    days: history.days,
    items: history.items.map(item => ({
      id: String(item.itemId),
      name: item.name,
      category: auctionCategory(item.itemId, classes?.get(item.itemId)),
      units: item.quantity,
      lowestBuyout: item.low,
      observedAt: item.observedAt,
      prices: item.prices,
    })),
  };
}

export function latestQuote(item: AuctionItem) {
  const index = item.prices.findLastIndex(price => price !== null);
  const price = item.prices[index];
  return price == null ? undefined : { index, price };
}

export function dailyChange(item: AuctionItem) {
  if (item.lowChange24 != null) return item.lowChange24;
  const current = item.prices.at(-1);
  const previous = item.prices.at(-2);
  return current != null && previous != null ? (current / previous - 1) * 100 : null;
}

export function averagePrice(prices: readonly (number | null)[]) {
  const available = prices.filter(price => price !== null);
  return available.length ? Math.round(available.reduce((total, price) => total + price, 0) / available.length) : undefined;
}

export function movingAverage(prices: readonly (number | null)[], days: number) {
  return prices.map((_, index) => {
    if (index + 1 < days) return null;
    const window = prices.slice(index + 1 - days, index + 1);
    if (window.some(price => price === null)) return null;
    return averagePrice(window) ?? null;
  });
}

export function scanAge(scannedAt: number, nowMs: number) {
  const minutes = Math.max(0, Math.floor((nowMs / 1000 - scannedAt) / 60));
  if (minutes === 0) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}
