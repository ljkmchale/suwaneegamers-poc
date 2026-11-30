import { getDb } from "@/lib/db";
import type { PriceTiming } from "@/lib/foreverAuctionHistory";

// The daily buy/sell timing analysis, saved per auction house and item so the page can show it
// without redoing the work and the nightly job can cover every item any member is watching.
export const TIMING_FRESH_MS = 36 * 3_600_000;

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS wow_item_timing (
      house INTEGER NOT NULL,
      item_id INTEGER NOT NULL,
      computed_at INTEGER NOT NULL,
      timing_json TEXT,
      PRIMARY KEY (house, item_id)
    )`);
    ready = true;
  }
  return conn;
}

export function saveItemTiming(house: number, itemId: number, timing: PriceTiming | undefined, now = Date.now()) {
  db().prepare(`INSERT INTO wow_item_timing (house, item_id, computed_at, timing_json) VALUES (?, ?, ?, ?)
    ON CONFLICT(house, item_id) DO UPDATE SET computed_at = excluded.computed_at, timing_json = excluded.timing_json`)
    .run(house, itemId, now, timing ? JSON.stringify(timing) : null);
}

/** The saved analysis if it is recent enough: `null` = analysed but no pattern, `undefined` = not saved or stale. */
export function readItemTiming(house: number, itemId: number, now = Date.now()): PriceTiming | null | undefined {
  const row = db().prepare("SELECT computed_at, timing_json FROM wow_item_timing WHERE house = ? AND item_id = ?")
    .get(house, itemId) as { computed_at: number; timing_json: string | null } | undefined;
  if (!row || now - row.computed_at > TIMING_FRESH_MS) return;
  if (!row.timing_json) return null;
  try {
    const timing = JSON.parse(row.timing_json) as PriceTiming;
    // Results saved before spanDays existed are recomputed so the page can state the real period.
    return typeof timing.spanDays === "number" ? timing : undefined;
  } catch { return; }
}

/** Every item id at least one member is watching. */
export function watchedItemIds(): number[] {
  const rows = db().prepare("SELECT item_ids FROM wow_watchlists").all() as { item_ids: string }[];
  const ids = new Set<number>();
  for (const row of rows) {
    try { for (const id of JSON.parse(row.item_ids) as unknown[]) if (typeof id === "string" && /^\d{1,7}$/.test(id)) ids.add(Number(id)); } catch { /* skip a bad row */ }
  }
  return [...ids].sort((a, b) => a - b);
}
