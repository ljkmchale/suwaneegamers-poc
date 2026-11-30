// One bulk request to the public auction archive gives every item's price 24 hours ago,
// which lets the ticker, item table and "Rising" sort show a change before we have two
// days of our own snapshots.
export type DayChanges = ReadonlyMap<number, number>;

type Bulk = {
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

export async function fetchForeverDayChanges(house: number): Promise<DayChanges | undefined> {
  const key = `us-2-${house}`;
  try {
    // The ~3 MB response exceeds Next's data-cache limit, so cache the parsed result in memory instead.
    const cached = memory.get(key);
    if (cached && cached.until > Date.now()) return cached.changes;
    const response = await fetch(`https://auctionhouse.tk.gg/api/m/${key}`, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return cached?.changes;
    const changes = dayChanges(await response.json() as Bulk, key);
    if (changes) memory.set(key, { until: Date.now() + 15 * 60_000, changes });
    return changes ?? cached?.changes;
  } catch {
    return memory.get(key)?.changes;
  }
}

const memory = new Map<string, { until: number; changes: DayChanges }>();
