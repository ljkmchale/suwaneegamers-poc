# Brief: wire live Auction House scans into /wow-forever/economy

Hand this to Codex. Written 2026-11-30.

## Why uploads, not an API

Blizzard's Game Data API has no Auction House data for the WoW Forever realms (the Era-style namespace `dynamic-classic1x-us` returns 404 for every auctions endpoint). Live prices therefore come from players: a companion addon scans the in-game Auction House, and a player uploads the resulting file. The server side is already built and tested. **What is left is the page.**

## What already exists (do not rewrite)

| File | Purpose |
| --- | --- |
| `apps/web/lib/auctionScan.ts` | Pure parser/validator for the addon's `SGAuctionScan.lua` (or the same data as JSON). |
| `apps/web/lib/auctionScanStore.ts` | Server-only. Creates its own tables on first use. Exports `saveAuctionScan`, `latestAuctionScan(realm?)`, `auctionPriceHistory(realm, faction, days, nowMs?)`. |
| `apps/web/app/api/wow-forever/auction-scan/route.ts` | `POST` body = file text (Lua or JSON) → `{ ok, duplicate, realm, faction, scannedAt, items, skipped }` or `{ error }` (400/403/413). `GET ?realm=` → `{ latest: { realm, faction, scannedAt, scannedBy, itemCount } \| null }`. Invitees and admins only. |
| `tools/wow-addon/SGAuctionScan/` | The in-game addon (`/sgscan` at the Auction House). Untested in-game. |
| `apps/web/__tests__/auctionScan.test.ts`, `auctionScanStore.test.ts` | Tests for the above. |

Prices are **copper per unit** everywhere, the same unit `sampleMarket.ts` already uses.

## What to build

1. **Read real history on the server.** In `economy/page.tsx`, call `auctionPriceHistory(realm, faction, 7)` and pass the result to `AuctionMarket` as a prop. The realm and faction come from the hub (`getWarcraftHub()` → `realm`, `faction`). While `realm` is still "To be decided", treat it as having no scans.
2. **Map to the existing item shape.** `AuctionItem` is `{ id, name, category, units, prices: [7 numbers] }`. The store returns `{ itemId, name, quantity, prices: (number | null)[] }` per item.
   - `id` = `String(itemId)`, `units` = `quantity`.
   - **`category` is not in the scan.** Add a small `itemId → category` table (leather, cloth, ore, herbs, …) in a new file, with `"Other"` as the fallback. Do not guess categories from names.
   - **`null` gaps:** a day without a scan has no price. Do not invent one. Either carry the previous price forward and mark that point as estimated, or leave a gap in the chart. Make `currentPrice`/`dailyChange` safe when the latest day is `null` (use the newest non-null price and say how old it is).
3. **Replace sample data.** `AuctionMarket` currently imports `sampleMarket`, `categories`, `sampleCandles`, etc. directly. Make it take items as props. Keep `sampleMarket.ts` only as the labelled fallback when the store has no scans yet.
4. **Honest status line.** Replace the "Prototype · Sample market data" badge with "Scanned by {scannedBy}, {N hours} ago" when real data is shown, and keep the sample badge only for the fallback. Use `latestAuctionScan(realm)` for this.
5. **Upload control.** Add a small client component with a file input (accept `.lua,.json`) that `POST`s the file text to `/api/wow-forever/auction-scan`, then refreshes the page (`router.refresh()`). Show the API's `error` message verbatim; show "already uploaded" when `duplicate` is true. Add one short help line: type `/sgscan` at the Auction House, then `/reload`, then upload `SGAuctionScan.lua` from `WTF/Account/<account>/SavedVariables`.
6. **Watchlist ids.** `AuctionMarket` stores watched ids in localStorage under `wow-forever-economy-v1:*`. Ids change from slugs (`medium-leather`) to item ids, so old saved ids will no longer match. Drop unknown ids quietly (the existing `filter` on load already does this); do not crash.
7. **Candles.** If `sampleCandles` is still derived from invented data, either compute real open/high/low/close from stored scans (needs `low` and `median` per scan, which the tables hold) or hide the candle view when real data is shown. Do not present invented candles as real.

## Constraints

- Follow `CLAUDE.md`, and read `docs/AI_ARCHITECTURE.md` before editing. Note `pnpm arch:preflight` currently fails on two session-audio files pointing at Google Drive links; that is unrelated.
- Keep `lib/pageBlocks.ts`-style rules: no fs in client components; `auctionScanStore.ts` is `server-only`, so only call it from server components or routes.
- Do not edit `lib/db.ts`; the store creates its own tables.
- Add or update tests; run `pnpm lint`, `pnpm typecheck`, and `pnpm test`.
- Production needs `pnpm --filter web build:prod` plus the elevated slot activation. A plain `pnpm build` does not change production.

## Done when

- With a scan uploaded, the page shows real prices and a "scanned N hours ago" line, and the chart reflects uploaded days.
- With no scans, the page shows the sample data, clearly labelled as sample.
- Uploading a bad file shows a plain-language error; uploading the same scan twice does not create duplicates.
- Lint, typecheck and tests pass.
