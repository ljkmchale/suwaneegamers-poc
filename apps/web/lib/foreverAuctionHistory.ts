export type AuctionCandle = { open: number; high: number; low: number; close: number };
export type AuctionHistory = { candles: Record<string, AuctionCandle>; latestAt: number };

const easternDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

export function observedCandles(times: readonly number[], prices: readonly (number | null)[]): AuctionHistory {
  const candles: Record<string, AuctionCandle> = {};
  let latestAt = 0;
  for (let index = 0; index < times.length; index++) {
    const timestamp = times[index];
    const price = prices[index];
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > 8.64e15
      || timestamp < latestAt || price == null || !Number.isSafeInteger(price) || price <= 0) continue;
    const day = easternDay.format(timestamp);
    const existing = candles[day];
    candles[day] = existing ? {
      open: existing.open,
      high: Math.max(existing.high, price),
      low: Math.min(existing.low, price),
      close: price,
    } : { open: price, high: price, low: price, close: price };
    latestAt = timestamp;
  }
  return { candles, latestAt };
}

export async function fetchForeverAuctionHistory(house: number, itemId: number): Promise<AuctionHistory | undefined> {
  const key = `us-2-${house}`;
  const response = await fetch(`https://auctionhouse.tk.gg/api/m/${key}/item/${itemId}?hours=720`, {
    next: { revalidate: 900 },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return;
  const data = await response.json() as {
    house?: { key?: string; grp?: number };
    item?: { id?: number };
    series?: { t?: number[]; median?: (number | null)[] };
  };
  if (data.house?.key !== key || data.house.grp !== 1 || data.item?.id !== itemId
    || !Array.isArray(data.series?.t) || !Array.isArray(data.series?.median)) return;
  return observedCandles(data.series.t, data.series.median);
}
