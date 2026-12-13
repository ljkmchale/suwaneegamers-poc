// Not marked "server-only": also imported by the standalone scripts/refresh-wow-auctions.ts job
import { getDb } from "@/lib/db";
import type { AuctionScan } from "@/lib/auctionScan";

// Owns its own tables (created on first use) so the shared schema in lib/db.ts is untouched.
// Prices are copper per unit. Readers should treat these tables as the live source and any
// sample data as a fallback.

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS wow_auction_scans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        realm TEXT NOT NULL,
        faction TEXT NOT NULL,
        scanned_at INTEGER NOT NULL,
        scanned_by TEXT NOT NULL DEFAULT '',
        uploaded_by TEXT NOT NULL DEFAULT '',
        uploaded_at INTEGER NOT NULL,
        item_count INTEGER NOT NULL,
        UNIQUE (realm, faction, scanned_at)
      );
      CREATE TABLE IF NOT EXISTS wow_auction_prices (
        scan_id INTEGER NOT NULL REFERENCES wow_auction_scans(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        low INTEGER NOT NULL,
        median INTEGER NOT NULL,
        PRIMARY KEY (scan_id, item_id)
      );
      CREATE INDEX IF NOT EXISTS idx_wow_auction_scans_realm ON wow_auction_scans (realm, faction, scanned_at);
      CREATE INDEX IF NOT EXISTS idx_wow_auction_prices_item ON wow_auction_prices (item_id, scan_id);
    `);
    ready = true;
  }
  return conn;
}

export type StoredScanSummary = { id: number; realm: string; faction: string; scannedAt: number; scannedBy: string; itemCount: number };

/** Stores a scan. Re-uploading the same scan (same realm, faction and time) is a no-op. */
export function saveAuctionScan(scan: AuctionScan, uploadedBy: string): { id: number; duplicate: boolean } {
  const conn = db();
  const existing = conn.prepare("SELECT id FROM wow_auction_scans WHERE realm = ? AND faction = ? AND scanned_at = ?")
    .get(scan.realm, scan.faction, scan.scannedAt) as { id: number } | undefined;
  if (existing) return { id: existing.id, duplicate: true };

  const insertScan = conn.prepare(
    "INSERT INTO wow_auction_scans (realm, faction, scanned_at, scanned_by, uploaded_by, uploaded_at, item_count) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const insertPrice = conn.prepare(
    "INSERT INTO wow_auction_prices (scan_id, item_id, name, quantity, low, median) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const id = conn.transaction(() => {
    const scanId = Number(insertScan.run(
      scan.realm, scan.faction, scan.scannedAt, scan.scannedBy, uploadedBy, Math.floor(Date.now() / 1000), scan.items.length,
    ).lastInsertRowid);
    for (const item of scan.items) insertPrice.run(scanId, item.itemId, item.name, item.quantity, item.low, item.median);
    return scanId;
  })();
  return { id, duplicate: false };
}

export function latestAuctionScan(realm?: string, faction?: string, uploadedBy?: string): StoredScanSummary | undefined {
  const scope = Object.entries({ realm, faction, uploaded_by: uploadedBy }).filter((entry): entry is [string, string] => !!entry[1]);
  const where = scope.map(([column]) => `${column} = ? COLLATE NOCASE`).join(" AND ");
  const row = db().prepare(
    `SELECT id, realm, faction, scanned_at AS scannedAt, scanned_by AS scannedBy, item_count AS itemCount
       FROM wow_auction_scans ${where ? `WHERE ${where}` : ""} ORDER BY scanned_at DESC, id DESC LIMIT 1`,
  ).get(...scope.map(([, value]) => value)) as StoredScanSummary | undefined;
  return row;
}

export type PriceHistoryItem = { itemId: number; name: string; quantity: number; low: number; observedAt: number; prices: (number | null)[] };
export type PriceHistory = { days: string[]; items: PriceHistoryItem[] };

const easternDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const dayMs = 86_400_000;

/**
 * Daily median price per item for the last `days` days (oldest first, Eastern time).
 * A day uses that day's latest scan; days with no scan hold `null`, never an invented price.
 * `quantity` is the item's stock in the newest scan that listed it.
 */
export function auctionPriceHistory(realm: string, faction: string, days = 7, nowMs = Date.now(), uploadedBy?: string): PriceHistory {
  // Step through date labels in UTC after choosing today's Eastern calendar date.
  // Subtracting 24 hours from an Eastern instant can repeat or skip a date at DST.
  const today = Date.parse(`${easternDay.format(nowMs)}T00:00:00Z`);
  const dayKeys = Array.from({ length: days }, (_, index) => new Date(today - (days - 1 - index) * dayMs).toISOString().slice(0, 10));

  const rows = db().prepare(
    `SELECT s.scanned_at AS scannedAt, p.item_id AS itemId, p.name, p.quantity, p.low, p.median
       FROM wow_auction_scans s JOIN wow_auction_prices p ON p.scan_id = s.id
      WHERE s.realm = ? COLLATE NOCASE AND s.faction = ? COLLATE NOCASE AND s.scanned_at >= ?
        AND (? IS NULL OR s.uploaded_by = ?)
      ORDER BY s.scanned_at ASC, s.id ASC`,
  ).all(realm, faction, Math.floor((nowMs - (days + 1) * dayMs) / 1000), uploadedBy ?? null, uploadedBy ?? null) as
    { scannedAt: number; itemId: number; name: string; quantity: number; low: number; median: number }[];

  const items = new Map<number, PriceHistoryItem>();
  for (const row of rows) {
    const index = dayKeys.indexOf(easternDay.format(row.scannedAt * 1000));
    if (index < 0) continue;
    const item = items.get(row.itemId) ?? { itemId: row.itemId, name: row.name, quantity: 0, low: row.low, observedAt: 0, prices: dayKeys.map(() => null) };
    item.prices[index] = row.median; // rows are oldest-first, so the latest scan of the day wins
    item.name = row.name;
    item.quantity = row.quantity;
    item.low = row.low;
    item.observedAt = row.scannedAt * 1000;
    items.set(row.itemId, item);
  }
  return { days: dayKeys, items: [...items.values()].sort((a, b) => a.name.localeCompare(b.name) || a.itemId - b.itemId) };
}

/** Every hourly pull is kept this long; older days keep only what the daily chart reads. */
const FULL_DETAIL_DAYS = 14;
// Days further back than this were thinned by earlier runs.
const THIN_LOOKBACK_DAYS = 30;

/**
 * Removes price rows that auctionPriceHistory can never show: for a completed
 * Eastern day older than FULL_DETAIL_DAYS, a row is dropped when a later scan of
 * the same day, market and uploader lists the same item. Scan records stay, so a
 * re-upload is still recognized. Returns the number of rows removed.
 */
export function thinAuctionPrices(nowMs = Date.now()): number {
  const conn = db();
  const cutoffDay = easternDay.format(nowMs - FULL_DETAIL_DAYS * dayMs);
  const scans = conn.prepare(
    `SELECT id, realm, faction, uploaded_by AS uploadedBy, scanned_at AS scannedAt
       FROM wow_auction_scans WHERE scanned_at >= ? AND scanned_at < ?
      ORDER BY scanned_at DESC, id DESC`,
  ).all(
    Math.floor((nowMs - (FULL_DETAIL_DAYS + THIN_LOOKBACK_DAYS) * dayMs) / 1000),
    Math.floor((nowMs - FULL_DETAIL_DAYS * dayMs) / 1000) + 86_400,
  ) as { id: number; realm: string; faction: string; uploadedBy: string; scannedAt: number }[];

  const remove = conn.prepare(
    `DELETE FROM wow_auction_prices WHERE scan_id = ? AND item_id IN
       (SELECT item_id FROM wow_auction_prices WHERE scan_id IN (SELECT value FROM json_each(?)))`,
  );
  return conn.transaction(() => {
    const later = new Map<string, number[]>();
    let removed = 0;
    for (const scan of scans) { // newest first
      const day = easternDay.format(scan.scannedAt * 1000);
      if (day >= cutoffDay) continue;
      const key = JSON.stringify([scan.realm.toLowerCase(), scan.faction.toLowerCase(), scan.uploadedBy, day]);
      const newer = later.get(key);
      if (newer) {
        removed += remove.run(scan.id, JSON.stringify(newer)).changes;
        newer.push(scan.id);
      } else {
        later.set(key, [scan.id]);
      }
    }
    return removed;
  })();
}
