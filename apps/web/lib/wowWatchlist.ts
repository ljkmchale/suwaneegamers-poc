import { getDb } from "@/lib/db";

// Per-member auction watchlist, stored server-side so it follows a member across
// phones, computers and browsers (it used to live only in one browser's localStorage).
export const MAX_WATCHED = 500;

/** Keep only well-formed item ids, in order, without duplicates, capped at MAX_WATCHED. */
export function cleanWatchlist(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return;
  const ids = value.filter((id): id is string => typeof id === "string" && /^\d{1,7}$/.test(id) && Number(id) > 0);
  return [...new Set(ids)].slice(0, MAX_WATCHED);
}

let ready = false;
function db() {
  const conn = getDb();
  if (!ready) {
    conn.exec(`CREATE TABLE IF NOT EXISTS wow_watchlists (
      owner TEXT PRIMARY KEY,
      item_ids TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )`);
    ready = true;
  }
  return conn;
}

const ownerKey = (email: string) => email.trim().toLowerCase();

export function readWatchlist(email: string): string[] | undefined {
  const row = db().prepare("SELECT item_ids FROM wow_watchlists WHERE owner = ?").get(ownerKey(email)) as { item_ids: string } | undefined;
  if (!row) return;
  try { return cleanWatchlist(JSON.parse(row.item_ids)) ?? []; } catch { return []; }
}

export function writeWatchlist(email: string, ids: readonly string[]) {
  db().prepare(`INSERT INTO wow_watchlists (owner, item_ids, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(owner) DO UPDATE SET item_ids = excluded.item_ids, updated_at = excluded.updated_at`)
    .run(ownerKey(email), JSON.stringify(ids), Date.now());
}
