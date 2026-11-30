// One bulk request to the public auction archive gives every item's price 24 hours ago,
// which lets the ticker, item table and "Rising" sort show a change before we have two
// days of our own snapshots.
export type DayChanges = ReadonlyMap<number, number>;
const RECHECK_MS = 60_000; // never ask the archive more than once a minute

type Bulk = {
  t?: number;
  house?: { key?: string; grp?: number };
  f?: string[];
  items?: { id?: number; o?: (number | null)[] }[];
};

export function dayChanges(data: Bulk, key: string): DayChanges | undefined {
  const median = data.f?.indexOf("median") ?? -1;
  const open = data.f?.indexOf("open24") ?? -1;
  if (data.house?.key !== key || data.house.grp !== 1 || median < 0 || open < 0 || !Array.isArray(data.items)) return;
  const changes = new Map<number, number>();
  for (const item of data.items) {
    const now = item.o?.[median];
    const before = item.o?.[open];
    if (typeof item.id === "number" && typeof now === "number" && typeof before === "number" && now > 0 && before > 0) {
      changes.set(item.id, (now / before - 1) * 100);
    }
  }
  return changes;
}

/**
 * `needSnapshotAt` is the newest price snapshot we hold (ms). A cached answer older than that is refetched, so the
 * percentage never lags the price shown beside it.
 */
export async function fetchForeverDayChanges(house: number, needSnapshotAt = 0): Promise<DayChanges | undefined> {
  const key = `us-2-${house}`;
  const cached = memory.get(key);
  const now = Date.now();
  // Reuse a cached answer that is at least as new as our snapshot, or one fetched under a minute ago.
  if (cached && (cached.snapshot >= needSnapshotAt || now - cached.fetchedAt < RECHECK_MS)) return cached.changes;
  try {
    // The ~3 MB response exceeds Next's data-cache limit, so cache the parsed result in memory instead.
    const response = await fetch(`https://auctionhouse.tk.gg/api/m/${key}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return cached?.changes;
    const data = await response.json() as Bulk;
    const changes = dayChanges(data, key);
    if (changes) memory.set(key, { fetchedAt: now, snapshot: typeof data.t === "number" ? data.t : 0, changes });
    return changes ?? cached?.changes;
  } catch {
    return cached?.changes;
  }
}

const memory = new Map<string, { fetchedAt: number; snapshot: number; changes: DayChanges }>();
