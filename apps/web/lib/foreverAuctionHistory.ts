export type AuctionCandle = { open: number; high: number; low: number; close: number };
export type PriceTiming = {
  /** Eastern-time hour (0-23) a cheap/dear three-hour window starts, and its % vs the item's average. */
  buyHour: number; buyHourPct: number; sellHour: number; sellHourPct: number;
  /** Weekday names and their % vs the item's average. */
  buyDay: string; buyDayPct: number; sellDay: string; sellDayPct: number;
  /** How many days of prices the analysis actually used. */
  spanDays: number;
  /** True when the gap between the cheap and dear windows is too small to act on. */
  weak: boolean;
};
export type AuctionHistory = { candles: Record<string, AuctionCandle>; latestAt: number; timing?: PriceTiming };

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

const easternParts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", hour: "numeric", hourCycle: "h23" });
const WINDOW = 3;
const MIN_POINTS = 72;
const MIN_SPAN_MS = 7 * 24 * 3_600_000;

/** When this item tends to be cheapest and dearest, from its own hourly medians (Eastern time). */
export function priceTiming(times: readonly number[], prices: readonly (number | null)[]): PriceTiming | undefined {
  const points: { t: number; p: number }[] = [];
  for (let i = 0; i < times.length; i++) {
    const p = prices[i];
    if (Number.isSafeInteger(times[i]) && times[i] > 0 && p != null && Number.isFinite(p) && p > 0) points.push({ t: times[i], p });
  }
  if (points.length < MIN_POINTS || points[points.length - 1].t - points[0].t < MIN_SPAN_MS) return;

  const mean = points.reduce((total, point) => total + point.p, 0) / points.length;
  const byHour = Array.from({ length: 24 }, () => [] as number[]);
  const byDay = new Map<string, number[]>();
  for (const { t, p } of points) {
    const parts = easternParts.formatToParts(t);
    const day = parts.find(part => part.type === "weekday")?.value;
    const hour = Number(parts.find(part => part.type === "hour")?.value);
    if (!day || !Number.isInteger(hour)) continue;
    const pct = (p / mean - 1) * 100;
    byHour[hour % 24].push(pct);
    byDay.set(day, [...(byDay.get(day) ?? []), pct]);
  }
  const average = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;

  const windows: { hour: number; pct: number }[] = [];
  for (let hour = 0; hour < 24; hour++) {
    const values = Array.from({ length: WINDOW }, (_, offset) => byHour[(hour + offset) % 24]).flat();
    if (values.length >= WINDOW * 3) windows.push({ hour, pct: average(values) });
  }
  const days = [...byDay].filter(([, values]) => values.length >= 3).map(([day, values]) => ({ day, pct: average(values) }));
  if (!windows.length || days.length < 3) return;

  const cheap = windows.reduce((best, entry) => entry.pct < best.pct ? entry : best);
  const dear = windows.reduce((best, entry) => entry.pct > best.pct ? entry : best);
  const cheapDay = days.reduce((best, entry) => entry.pct < best.pct ? entry : best);
  const dearDay = days.reduce((best, entry) => entry.pct > best.pct ? entry : best);
  return {
    buyHour: cheap.hour, buyHourPct: cheap.pct, sellHour: dear.hour, sellHourPct: dear.pct,
    buyDay: cheapDay.day, buyDayPct: cheapDay.pct, sellDay: dearDay.day, sellDayPct: dearDay.pct,
    spanDays: Math.round((points[points.length - 1].t - points[0].t) / 86_400_000),
    weak: dear.pct - cheap.pct < 4,
  };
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
  return { ...observedCandles(data.series.t, data.series.median), timing: priceTiming(data.series.t, data.series.median) };
}
