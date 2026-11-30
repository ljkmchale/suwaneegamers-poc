export type AuctionCandle = { open: number; high: number; low: number; close: number };
/** One side (buy or sell) of the timing hint. Only the parts that held up are present. */
export type TimingSide = {
  /** Eastern-time hour (0-23) a three-hour window starts, and how far it usually sits from that day's typical price (%). */
  hour?: number; hourPct?: number;
  /** Weekday name and how far that day usually sits from the surrounding week's level (%). */
  day?: string; dayPct?: number;
};
export type PriceTiming = {
  /** Result format; older saved results without it are recomputed. */
  v: 2;
  /** How many days of prices the analysis actually used. */
  spanDays: number;
  buy?: TimingSide;
  sell?: TimingSide;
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

const easternParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", weekday: "long", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
});
const WINDOW = 3;
const MIN_DAYS = 7;
const MIN_POINTS_PER_DAY = 12;
const HOUR_EFFECT = 3;       // % a window must sit above/below its own day's typical price
const HOUR_CONSISTENCY = 0.7; // ...on at least this share of days
const DAY_EFFECT = 5;        // % a weekday must sit above/below the surrounding week
const DAY_CONSISTENCY = 0.75;
const DAY_MIN_OCCURRENCES = 4;
const DAY_NEIGHBOURS = 3;

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const share = (values: readonly number[], test: (value: number) => boolean) => values.filter(test).length / values.length;

/**
 * When this item tends to be cheapest and dearest, from its own hourly medians (Eastern time).
 *
 * Every hour is compared with its OWN DAY's median, so a rising or falling price, or one spike day, cannot pass
 * for a daily rhythm. A window is only reported when it is cheap (or dear) by a meaningful margin on most days.
 * Weekdays are compared with the surrounding week and need several occurrences, so they appear once there is
 * enough history. Anything that does not hold up is left out rather than guessed.
 */
export function priceTiming(times: readonly number[], prices: readonly (number | null)[]): PriceTiming | undefined {
  type Point = { hour: number; price: number };
  const days = new Map<string, { weekday: string; points: Point[] }>();
  let first = Infinity, last = -Infinity;
  for (let i = 0; i < times.length; i++) {
    const price = prices[i];
    if (!Number.isSafeInteger(times[i]) || times[i] <= 0 || price == null || !Number.isFinite(price) || price <= 0) continue;
    const parts = Object.fromEntries(easternParts.formatToParts(times[i]).map(part => [part.type, part.value]));
    const hour = Number(parts.hour);
    if (!Number.isInteger(hour)) continue;
    const key = `${parts.year}-${parts.month}-${parts.day}`;
    const day = days.get(key) ?? { weekday: parts.weekday, points: [] };
    day.points.push({ hour: hour % 24, price });
    days.set(key, day);
    first = Math.min(first, times[i]);
    last = Math.max(last, times[i]);
  }
  const usable = [...days.entries()].filter(([, day]) => day.points.length >= MIN_POINTS_PER_DAY).sort(([a], [b]) => a.localeCompare(b));
  if (usable.length < MIN_DAYS) return;

  // Hour-of-day: how each three-hour window compares with its own day's median.
  const windowEffects = Array.from({ length: 24 }, () => [] as number[]);
  for (const [, day] of usable) {
    const typical = median(day.points.map(point => point.price));
    const relative = new Map(day.points.map(point => [point.hour, (point.price / typical - 1) * 100]));
    for (let start = 0; start < 24; start++) {
      const inside = Array.from({ length: WINDOW }, (_, offset) => relative.get((start + offset) % 24)).filter((value): value is number => value !== undefined);
      if (inside.length >= WINDOW - 1) windowEffects[start].push(inside.reduce((total, value) => total + value, 0) / inside.length);
    }
  }
  const windows = windowEffects.map((values, start) => ({ start, values, effect: values.length >= MIN_DAYS ? median(values) : NaN })).filter(entry => Number.isFinite(entry.effect));

  // Weekday: each day's level against the surrounding days, so a long trend does not read as a weekday habit.
  const levels = usable.map(([key, day]) => ({ key, weekday: day.weekday, level: median(day.points.map(point => point.price)) }));
  const byWeekday = new Map<string, number[]>();
  levels.forEach((entry, index) => {
    const around = levels.filter((_, other) => other !== index && Math.abs(other - index) <= DAY_NEIGHBOURS).map(other => other.level);
    if (around.length < DAY_NEIGHBOURS) return;
    byWeekday.set(entry.weekday, [...(byWeekday.get(entry.weekday) ?? []), (entry.level / median(around) - 1) * 100]);
  });
  const weekdays = [...byWeekday].filter(([, values]) => values.length >= DAY_MIN_OCCURRENCES).map(([weekday, values]) => ({ weekday, values, effect: median(values) }));

  const side = (kind: "buy" | "sell"): TimingSide | undefined => {
    const sign = kind === "buy" ? -1 : 1;
    const result: TimingSide = {};
    const hour = windows.filter(entry => sign * entry.effect >= HOUR_EFFECT && share(entry.values, value => sign * value > 0) >= HOUR_CONSISTENCY)
      .sort((a, b) => sign * b.effect - sign * a.effect)[0];
    if (hour) { result.hour = hour.start; result.hourPct = hour.effect; }
    const day = weekdays.filter(entry => sign * entry.effect >= DAY_EFFECT && share(entry.values, value => sign * value > 0) >= DAY_CONSISTENCY)
      .sort((a, b) => sign * b.effect - sign * a.effect)[0];
    if (day) { result.day = day.weekday; result.dayPct = day.effect; }
    return result.hour !== undefined || result.day !== undefined ? result : undefined;
  };

  return { v: 2, spanDays: Math.max(1, Math.round((last - first) / 86_400_000)), buy: side("buy"), sell: side("sell") };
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
