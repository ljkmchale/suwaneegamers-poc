// Not marked "server-only": also imported by the standalone scripts/refresh-wow-auctions.ts job
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import { contentDir } from "@/lib/contentFiles";
import { latestAuctionScan, saveAuctionScan } from "@/lib/auctionScanStore";
import { summarizeForeverAuctions } from "@/lib/foreverAuctionFeed";

export const blizzardAuctionSource = "source:blizzard-forever";

type Market = { realm: string; faction: string; house: number };
type BattleNet = { id: string; secret: string };
type ItemSearch = { results?: { data: { id: number; name?: string | { en_US?: string } } }[] };
type AuctionListing = Parameters<typeof summarizeForeverAuctions>[0][number];
type Auctions = { id?: number; name?: string; auctions?: AuctionListing[] };

const retryMs = 10 * 60_000;
const snapshotFreshMs = 55 * 60_000;
const itemCacheMs = 24 * 60 * 60_000;
const refreshes = new Map<number, { lastAttempt: number; pending?: Promise<void> }>();
const catalog = new Map<number, { until: number; names: Map<number, string> }>();

export function blizzardForeverMarket(realm: string, factionLabel: string): Market | undefined {
  const match = /^(Alliance|Horde)\s*[·|/]\s*PvP$/i.exec(factionLabel.trim());
  if (!match || !realm.trim() || /^to be decided$/i.test(realm.trim())) return;
  const alliance = match[1].toLowerCase() === "alliance";
  return { realm: realm.trim(), faction: alliance ? "Alliance" : "Horde", house: alliance ? 110 : 113 };
}

function credentials(): BattleNet | undefined {
  let id = process.env.BLIZZARD_CLIENT_ID;
  let secret = process.env.BLIZZARD_CLIENT_SECRET;
  if (!id || !secret) {
    try {
      // The app runs under apps/web; the developer credentials live in the workspace root.
      const envPath = join(/*turbopackIgnore: true*/ dirname(contentDir()), ".env.local");
      const file = parseEnv(readFileSync(/*turbopackIgnore: true*/ envPath, "utf8"));
      id ??= file.BLIZZARD_CLIENT_ID;
      secret ??= file.BLIZZARD_CLIENT_SECRET;
    } catch {
      return;
    }
  }
  if (id && secret) return { id, secret };
}

async function getToken(auth: BattleNet): Promise<string> {
  const response = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${auth.id}:${auth.secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Battle.net token request returned ${response.status}`);
  const payload = await response.json() as { access_token?: string };
  if (!payload.access_token) throw new Error("Battle.net token response was empty");
  return payload.access_token;
}

function getGameData(token: string, path: string, namespace: string, query?: Record<string, string>) {
  const url = new URL(`https://us.api.blizzard.com/data/wow/${path}`);
  url.search = new URLSearchParams({ namespace, locale: "en_US", ...query }).toString();
  return fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
}

async function itemNames(token: string, itemIds: readonly number[]) {
  const groups = [...new Set(itemIds.map(id => Math.floor(id / 1000) * 1000))];
  const pending = groups.filter(start => (catalog.get(start)?.until ?? 0) <= Date.now());
  for (let offset = 0; offset < pending.length; offset += 8) {
    await Promise.allSettled(pending.slice(offset, offset + 8).map(async start => {
      const names = new Map<number, string>();
      const query = { id: `[${start},${start + 999}]`, _pageSize: "1000" };
      const relevant = itemIds.filter(id => id >= start && id < start + 1000);
      for (const namespace of ["static-forever-us", "static-classic1x-us"]) {
        const response = await getGameData(token, "search/item", namespace, query);
        if (!response.ok) continue;
        const { results } = await response.json() as ItemSearch;
        for (const { data } of results ?? []) {
          const name = typeof data.name === "string" ? data.name : data.name?.en_US;
          if (name && !names.has(data.id)) names.set(data.id, name);
        }
        if (relevant.every(id => names.has(id))) break;
      }
      if (names.size) catalog.set(start, { until: Date.now() + itemCacheMs, names });
    }));
  }
  return new Map(itemIds.map(id => [id, catalog.get(Math.floor(id / 1000) * 1000)?.names.get(id)]));
}

async function importSnapshot(market: Market, auth: BattleNet) {
  const token = await getToken(auth);
  const resource = `ruleset/1/auctions/${market.house}`;
  const load = (path: string) => getGameData(token, path, "dynamic-forever-us");
  const responses = await Promise.all([load(resource), load(`${resource}/commodities`)]);
  if (responses.some(response => !response.ok)) {
    throw new Error(`Forever auction requests returned ${responses.map(response => response.status).join("/")}`);
  }
  const snapshotTime = Math.min(...responses.map(response => Date.parse(response.headers.get("last-modified") ?? "")));
  if (!Number.isFinite(snapshotTime) || snapshotTime > Date.now() + 60_000) {
    throw new Error("Forever auction responses did not include a valid snapshot time");
  }
  const scannedAt = Math.floor(snapshotTime / 1000);
  const existing = latestAuctionScan(market.realm, market.faction, blizzardAuctionSource);
  if (existing && existing.scannedAt >= scannedAt) return;

  const [house, commodities] = await Promise.all(responses.map(response => response.json() as Promise<Auctions>));
  if (house.id !== market.house || house.name !== `${market.faction} Auction House`
    || !Array.isArray(house.auctions) || !Array.isArray(commodities.auctions)) {
    throw new Error("Forever auction response did not match the requested market");
  }
  const items = summarizeForeverAuctions(house.auctions, commodities.auctions);
  if (!items.length) throw new Error("Forever auction response contained no priced items");
  const names = await itemNames(token, items.map(item => item.itemId));
  saveAuctionScan({
    ...market,
    scannedAt,
    scannedBy: "Blizzard API",
    items: items.map(item => ({ ...item, name: names.get(item.itemId) ?? `Item ${item.itemId}` })),
  }, blizzardAuctionSource);
}

export async function refreshBlizzardAuctions(market: Market) {
  const state = refreshes.get(market.house);
  if (state?.pending) return state.pending;
  if (state && Date.now() - state.lastAttempt < retryMs) return;
  const latest = latestAuctionScan(market.realm, market.faction, blizzardAuctionSource);
  if (latest && Date.now() - latest.scannedAt * 1000 < snapshotFreshMs) return;
  const auth = credentials();
  if (!auth) return;
  const pending = importSnapshot(market, auth).catch(error => {
    console.warn("[wow-auctions]", error instanceof Error ? error.message : "Refresh failed");
  }).finally(() => {
    refreshes.set(market.house, { lastAttempt: Date.now() });
  });
  refreshes.set(market.house, { lastAttempt: Date.now(), pending });
  return pending;
}
