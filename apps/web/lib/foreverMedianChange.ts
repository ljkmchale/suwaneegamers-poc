// The change in an item's MEDIAN price over the last 24 hours, from the archive's hourly history for that
// item. This is the same median the chart and the panel show, so the ticker, panel and chart agree.
const DAY_MS = 24 * 3_600_000;
const MATCH_TOLERANCE_MS = 2 * 3_600_000;
const CACHE_MS = 5 * 60_000;
const MAX_ITEMS = 40;
const CONCURRENCY = 5;

/** Percent change from the reading about 24 hours before the newest one, or undefined without a close match. */
export function medianChange24(times: readonly number[], prices: readonly (number | null)[]): number | undefined {
  let latest = -1;
  for (let i = times.length - 1; i >= 0; i--) {
    const price = prices[i];
    if (Number.isFinite(times[i]) && price != null && price > 0) { latest = i; break; }
  }
  if (latest < 0) return;
  const target = times[latest] - DAY_MS;
  let best = -1;
  for (let i = 0; i < latest; i++) {
    const price = prices[i];
    if (price == null || !(price > 0) || !Number.isFinite(times[i])) continue;
    const gap = Math.abs(times[i] - target);
    if (gap <= MATCH_TOLERANCE_MS && (best < 0 || gap < Math.abs(times[best] - target))) best = i;
  }
  if (best < 0) return;
  return ((prices[latest] as number) / (prices[best] as number) - 1) * 100;
}

const cache = new Map<string, { until: number; change: number | null }>();

async function fetchOne(house: number, itemId: number): Promise<number | null> {
  const key = `${house}:${itemId}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.change;
  const archiveKey = `us-2-${house}`;
  try {
    const response = await fetch(`https://auctionhouse.tk.gg/api/m/${archiveKey}/item/${itemId}?hours=48`, {
      cache: "no-store", signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return hit?.change ?? null;
    const data = await response.json() as { house?: { key?: string; grp?: number }; item?: { id?: number }; series?: { t?: number[]; median?: (number | null)[] } };
    if (data.house?.key !== archiveKey || data.house.grp !== 1 || data.item?.id !== itemId
      || !Array.isArray(data.series?.t) || !Array.isArray(data.series?.median)) return hit?.change ?? null;
    const change = medianChange24(data.series.t, data.series.median) ?? null;
    cache.set(key, { until: Date.now() + CACHE_MS, change });
    return change;
  } catch {
    return hit?.change ?? null;
  }
}

/** Median 24h change for each requested item id (null when it cannot be worked out). */
export async function fetchMedianChanges(house: number, itemIds: readonly number[]): Promise<Record<string, number | null>> {
  const ids = [...new Set(itemIds)].slice(0, MAX_ITEMS);
  const result: Record<string, number | null> = {};
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, async () => {
    while (next < ids.length) {
      const id = ids[next++];
      result[String(id)] = await fetchOne(house, id);
    }
  }));
  return result;
}
