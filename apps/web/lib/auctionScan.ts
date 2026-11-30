// Pure logic for Auction House scan uploads: no fs, no database, safe to unit-test.
// A scan is one player's snapshot of the in-game Auction House. Prices are copper per unit.
// The SGAuctionScan companion addon (tools/wow-addon/SGAuctionScan) writes this shape into
// WTF/.../SavedVariables/SGAuctionScan.lua as a Lua table; the same shape is accepted as JSON.

export const MAX_SCAN_BYTES = 5 * 1024 * 1024;
export const MAX_SCAN_ITEMS = 6000;
const MAX_COPPER = 2_000_000_000;
const MAX_FUTURE_SKEW_SECONDS = 60 * 60;
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type ScanItem = { itemId: number; name: string; quantity: number; low: number; median: number };
export type AuctionScan = { realm: string; faction: string; scannedAt: number; scannedBy: string; items: ScanItem[] };
export type ScanResult = { ok: true; scan: AuctionScan; skipped: number } | { ok: false; error: string };

// ---- Lua table literal parser (the subset SavedVariables files use) ----

type LuaValue = string | number | boolean | null | LuaTable;
type LuaTable = { [key: string]: LuaValue };

class LuaReader {
  private i = 0;
  constructor(private readonly s: string) {}

  private ws() {
    for (;;) {
      while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
      if (this.s.startsWith("--", this.i)) {
        const long = /^--\[(=*)\[/.exec(this.s.slice(this.i, this.i + 40));
        if (long) {
          const end = this.s.indexOf(`]${long[1]}]`, this.i);
          this.i = end < 0 ? this.s.length : end + long[1].length + 2;
        } else {
          while (this.i < this.s.length && this.s[this.i] !== "\n") this.i++;
        }
      } else return;
    }
  }

  /** Parses `Name = { ... }` assignments, returning each top-level variable. */
  assignments(): Record<string, LuaValue> {
    const out: Record<string, LuaValue> = {};
    for (;;) {
      this.ws();
      if (this.i >= this.s.length) return out;
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i, this.i + 80));
      if (!m) throw new Error(`Unexpected character at ${this.i}`);
      this.i += m[0].length;
      this.ws();
      if (this.s[this.i] !== "=") throw new Error(`Expected "=" after ${m[0]}`);
      this.i++;
      out[m[0]] = this.value(0);
    }
  }

  private value(depth: number): LuaValue {
    if (depth > 12) throw new Error("Table nesting too deep");
    this.ws();
    const c = this.s[this.i];
    if (c === "{") return this.table(depth);
    if (c === '"' || c === "'") return this.string();
    const rest = this.s.slice(this.i, this.i + 64);
    const num = /^-?(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)/.exec(rest);
    if (num) { this.i += num[0].length; return Number(num[0]); }
    const word = /^(true|false|nil)\b/.exec(rest);
    if (word) { this.i += word[0].length; return word[1] === "nil" ? null : word[1] === "true"; }
    throw new Error(`Unexpected value at ${this.i}`);
  }

  private string(): string {
    const quote = this.s[this.i++];
    let out = "";
    while (this.i < this.s.length && this.s[this.i] !== quote) {
      let ch = this.s[this.i++];
      if (ch === "\\") {
        const e = this.s[this.i++];
        const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "'": "'" };
        ch = map[e] ?? e;
      }
      out += ch;
    }
    if (this.s[this.i] !== quote) throw new Error("Unterminated string");
    this.i++;
    return out;
  }

  private table(depth: number): LuaTable {
    this.i++; // {
    const table: LuaTable = {};
    let position = 1;
    for (;;) {
      this.ws();
      const c = this.s[this.i];
      if (c === undefined) throw new Error("Unterminated table");
      if (c === "}") { this.i++; return table; }
      if (c === "," || c === ";") { this.i++; continue; }
      if (c === "[") {
        this.i++;
        const key = this.value(depth + 1);
        this.ws();
        if (this.s[this.i] !== "]") throw new Error("Expected ]");
        this.i++; this.ws();
        if (this.s[this.i] !== "=") throw new Error("Expected =");
        this.i++;
        table[String(key)] = this.value(depth + 1);
        continue;
      }
      const named = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/.exec(this.s.slice(this.i, this.i + 80));
      if (named) {
        this.i += named[0].length;
        table[named[1]] = this.value(depth + 1);
        continue;
      }
      table[String(position++)] = this.value(depth + 1);
    }
  }
}

export function parseLuaVariables(text: string): Record<string, LuaValue> {
  return new LuaReader(text).assignments();
}

// ---- Normalization ----

const isTable = (v: unknown): v is LuaTable => typeof v === "object" && v !== null;
const cleanText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max) : "");
const copper = (v: unknown) => {
  const n = typeof v === "number" ? Math.round(v) : NaN;
  return Number.isFinite(n) && n > 0 && n <= MAX_COPPER ? n : undefined;
};

function normalizeScan(raw: unknown, nowSeconds: number): ScanResult {
  if (!isTable(raw)) return { ok: false, error: "The file does not contain an Auction House scan." };
  const realm = cleanText(raw.realm, 60);
  if (!realm) return { ok: false, error: "The scan has no realm name." };
  const faction = cleanText(raw.faction, 20) || "Unknown";
  const scannedAt = typeof raw.scannedAt === "number" ? Math.floor(raw.scannedAt) : NaN;
  if (!Number.isFinite(scannedAt)) return { ok: false, error: "The scan has no scan time." };
  if (scannedAt > nowSeconds + MAX_FUTURE_SKEW_SECONDS) return { ok: false, error: "The scan time is in the future. Check the computer clock." };
  if (scannedAt < nowSeconds - MAX_AGE_SECONDS) return { ok: false, error: "The scan is more than 30 days old." };
  if (!isTable(raw.items)) return { ok: false, error: "The scan has no items." };

  const entries = Object.entries(raw.items);
  if (entries.length > MAX_SCAN_ITEMS) return { ok: false, error: `The scan has more than ${MAX_SCAN_ITEMS} items.` };

  const items: ScanItem[] = [];
  let skipped = 0;
  for (const [key, value] of entries) {
    const itemId = Number(key);
    const low = isTable(value) ? copper(value.low) : undefined;
    if (!Number.isInteger(itemId) || itemId <= 0 || itemId > 10_000_000 || !isTable(value) || !low) { skipped++; continue; }
    const median = copper(value.median) ?? low;
    const quantity = typeof value.qty === "number" && value.qty >= 0 ? Math.min(Math.round(value.qty), 10_000_000) : 0;
    items.push({ itemId, name: cleanText(value.name, 80) || `Item ${itemId}`, quantity, low, median: Math.max(median, low) });
  }
  if (items.length === 0) return { ok: false, error: "The scan has no priced items." };
  return { ok: true, skipped, scan: { realm, faction, scannedAt, scannedBy: cleanText(raw.scannedBy, 40), items } };
}

/** Accepts the addon's SavedVariables Lua text or the same shape as JSON. */
export function parseAuctionScan(text: string, nowSeconds = Math.floor(Date.now() / 1000)): ScanResult {
  const body = text.replace(/^﻿/, "").trim();
  if (!body) return { ok: false, error: "The file is empty." };
  try {
    if (body.startsWith("{")) return normalizeScan(JSON.parse(body), nowSeconds);
    const vars = parseLuaVariables(body);
    const root = vars.SGAuctionScanDB ?? Object.values(vars).find(isTable);
    return normalizeScan(root, nowSeconds);
  } catch {
    return { ok: false, error: "That file could not be read. Upload SGAuctionScan.lua from the SavedVariables folder." };
  }
}
