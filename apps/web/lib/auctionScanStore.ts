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
      -- One row per item per Eastern day (that day's latest listing): all the daily chart reads.
      CREATE TABLE IF NOT EXISTS wow_auction_daily (
        realm TEXT NOT NULL COLLATE NOCASE,
        faction TEXT NOT NULL COLLATE NOCASE,
        day TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        uploaded_by TEXT NOT NULL,
        name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        low INTEGER NOT NULL,
        median INTEGER NOT NULL,
        observed_at INTEGER NOT NULL,
        scan_id INTEGER NOT NULL,
        PRIMARY KEY (realm, faction, day, item_id, uploaded_by)
      );
      CREATE TABLE IF NOT EXISTS wow_auction_daily_scans (scan_id INTEGER PRIMARY KEY);
    `);
    ready = true;
  }
  return conn;
}

/**
 * Folds scans not yet summarized into wow_auction_daily, whoever wrote them.
 * One transaction per scan, so a backlog never holds the write lock for long.
 */
export function rollUpAuctionDays(): number {
  const conn = db();
  const pending = conn.prepare(
    `SELECT id, scanned_at AS scannedAt FROM wow_auction_scans
      WHERE id NOT IN (SELECT scan_id FROM wow_auction_daily_scans) ORDER BY scanned_at, id`,
  ).all() as { id: number; scannedAt: number }[];
  if (!pending.length) return 0;

  const upsert = conn.prepare(
    `INSERT INTO wow_auction_daily (realm, faction, day, item_id, uploaded_by, name, quantity, low, median, observed_at, scan_id)
     SELECT s.realm, s.faction, ?, p.item_id, s.uploaded_by, p.name, p.quantity, p.low, p.median, s.scanned_at, s.id
       FROM wow_auction_scans s JOIN wow_auction_prices p ON p.scan_id = s.id
      WHERE s.id = ?
     ON CONFLICT (realm, faction, day, item_id, uploaded_by) DO UPDATE SET
       name = excluded.name, quantity = excluded.quantity, low = excluded.low, median = excluded.median,
       observed_at = excluded.observed_at, scan_id = excluded.scan_id
     WHERE (excluded.observed_at, excluded.scan_id) > (observed_at, scan_id)`,
  );
  const done = conn.prepare("INSERT OR IGNORE INTO wow_auction_daily_scans (scan_id) VALUES (?)");
  const fold = conn.transaction((scan: { id: number; scannedAt: number }) => {
    upsert.run(easternDay.format(scan.scannedAt * 1000), scan.id);
    done.run(scan.id);
  });
  for (const scan of pending) fold(scan);
  return pending.length;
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
  rollUpAuctionDays();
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

  // Read the daily summary, never the raw hourly rows: there are millions of
  // those, and this synchronous query would freeze the whole server.
  rollUpAuctionDays();
  const rows = db().prepare(
    `SELECT day, observed_at AS scannedAt, item_id AS itemId, name, quantity, low, median
       FROM wow_auction_daily
      WHERE realm = ? AND faction = ? AND day BETWEEN ? AND ?
        AND (? IS NULL OR uploaded_by = ?)
      ORDER BY observed_at ASC, scan_id ASC`,
  ).all(realm, faction, dayKeys[0], dayKeys[days - 1], uploadedBy ?? null, uploadedBy ?? null) as
    { day: string; scannedAt: number; itemId: number; name: string; quantity: number; low: number; median: number }[];

  const items = new Map<number, PriceHistoryItem>();
  for (const row of rows) {
    const index = dayKeys.indexOf(row.day);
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

/** Hourly price rows are kept this long. The chart reads wow_auction_daily, which keeps every day. */
const HOURLY_DAYS = 3;

/**
 * Removes hourly price rows older than HOURLY_DAYS, once their day is in the
 * daily summary. Scan records stay, so a re-upload is still recognized.
 * One scan per statement, so a large purge never holds the write lock for long.
 * Returns the number of rows removed.
 */
export function thinAuctionPrices(nowMs = Date.now()): number {
  rollUpAuctionDays();
  const conn = db();
  const scans = conn.prepare(
    `SELECT id FROM wow_auction_scans
      WHERE scanned_at < ? AND id IN (SELECT scan_id FROM wow_auction_daily_scans)`,
  ).all(Math.floor((nowMs - HOURLY_DAYS * dayMs) / 1000)) as { id: number }[];
  const remove = conn.prepare("DELETE FROM wow_auction_prices WHERE scan_id = ?");
  return scans.reduce((removed, scan) => removed + remove.run(scan.id).changes, 0);
}
