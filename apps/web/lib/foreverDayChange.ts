// One bulk request to the public auction archive covers every item. Its "open24" and hourly series are the
// LOWEST listed price (the ask), not the median, so what it supports is the change in the lowest price over
// about 24 hours. That is what the item table's "Lowest / unit" column and the "Rising" sort use. The median
// change (the ticker, the panel and the chart) comes from each item's own history: see foreverMedianChange.ts.
export type DayChanges = ReadonlyMap<number, number>;
export type ItemClasses = ReadonlyMap<number, { cls: string; sub: string }>;
export type ForeverBulk = { changes: DayChanges; classes: ItemClasses };
const RECHECK_MS = 60_000; // never ask the archive more than once a minute

type Bulk = {
  t?: number;
  house?: { key?: string; grp?: number };
  f?: string[];
  items?: { id?: number; cls?: string; sub?: string; o?: (number | null)[] }[];
};

export function dayChanges(data: Bulk, key: string): DayChanges | undefined {
  const ask = data.f?.indexOf("ask") ?? -1;
  const open = data.f?.indexOf("open24") ?? -1;
  if (data.house?.key !== key || data.house.grp !== 1 || ask < 0 || open < 0 || !Array.isArray(data.items)) return;
  const changes = new Map<number, number>();
  for (const item of data.items) {
    const now = item.o?.[ask];
    const before = item.o?.[open];
    if (typeof item.id === "number" && typeof now === "number" && typeof before === "number" && now > 0 && before > 0) {
      changes.set(item.id, (now / before - 1) * 100);
    }
  }
  return changes;
}

/** The game's own item class and subclass for every item, used to sort items into categories. */
export function itemClasses(data: Bulk): ItemClasses {
  const classes = new Map<number, { cls: string; sub: string }>();
  for (const item of data.items ?? []) {
    if (typeof item.id === "number" && typeof item.cls === "string" && item.cls && item.cls !== "Unknown") classes.set(item.id, { cls: item.cls, sub: item.sub ?? "" });
  }
  return classes;
}

/**
 * `needSnapshotAt` is the newest price snapshot we hold (ms). A cached answer older than that is refetched, so the
 * percentage never lags the price shown beside it.
 */
export async function fetchForeverBulk(house: number, needSnapshotAt = 0): Promise<ForeverBulk | undefined> {
  const key = `us-2-${house}`;
  const cached = memory.get(key);
  const now = Date.now();
  // Reuse a cached answer that is at least as new as our snapshot, or one fetched under a minute ago.
  if (cached && (cached.snapshot >= needSnapshotAt || now - cached.fetchedAt < RECHECK_MS)) return cached.bulk;
  try {
    // The ~3 MB response exceeds Next's data-cache limit, so cache the parsed result in memory instead.
    const response = await fetch(`https://auctionhouse.tk.gg/api/m/${key}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return cached?.bulk;
    const data = await response.json() as Bulk;
    const changes = dayChanges(data, key);
    if (!changes) return cached?.bulk;
    const bulk = { changes, classes: itemClasses(data) };
    memory.set(key, { fetchedAt: now, snapshot: typeof data.t === "number" ? data.t : 0, bulk });
    return bulk;
  } catch {
    return cached?.bulk;
  }
}

const memory = new Map<string, { fetchedAt: number; snapshot: number; bulk: ForeverBulk }>();
