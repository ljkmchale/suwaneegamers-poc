import { describe, expect, it } from "vitest";
import { parseAuctionScan, parseLuaVariables } from "@/lib/auctionScan";

const NOW = 1_800_000_000;

const lua = `
-- SGAuctionScan saved variables
SGAuctionScanDB = {
  ["version"] = 1,
  ["realm"] = "Whitemane",
  ["faction"] = "Alliance",
  ["scannedAt"] = ${NOW - 600},
  ["scannedBy"] = "Axoes",
  ["items"] = {
    [2589] = { ["name"] = "Linen Cloth", ["qty"] = 1200, ["low"] = 95, ["median"] = 110, },
    [2318] = { ["name"] = "Light Leather", ["qty"] = 340, ["low"] = 700, },
    [9999] = { ["name"] = "Broken", ["qty"] = 1, },
  },
}
`;

describe("parseLuaVariables", () => {
  it("reads nested tables, comments, escapes and positional entries", () => {
    const vars = parseLuaVariables(`--[[ block ]] A = { 1, 2, x = "a\\"b", [3] = true } -- tail\nB = nil`);
    expect(vars.A).toEqual({ "1": 1, "2": 2, x: 'a"b', "3": true });
    expect(vars.B).toBeNull();
  });
});

describe("parseAuctionScan", () => {
  it("parses addon SavedVariables output and skips unpriced items", () => {
    const result = parseAuctionScan(lua, NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scan.realm).toBe("Whitemane");
    expect(result.skipped).toBe(1);
    expect(result.scan.items.find(i => i.itemId === 2589)).toMatchObject({ low: 95, median: 110, quantity: 1200 });
    // A missing median falls back to the low price.
    expect(result.scan.items.find(i => i.itemId === 2318)?.median).toBe(700);
  });

  it("accepts the same shape as JSON", () => {
    const result = parseAuctionScan(JSON.stringify({ realm: "R", scannedAt: NOW, items: { 1: { low: 5 } } }), NOW);
    expect(result.ok).toBe(true);
  });

  it("rejects bad input with a plain message", () => {
    expect(parseAuctionScan("", NOW)).toMatchObject({ ok: false });
    expect(parseAuctionScan("not a scan {{{", NOW)).toMatchObject({ ok: false });
    expect(parseAuctionScan(JSON.stringify({ realm: "R", scannedAt: NOW + 86400, items: { 1: { low: 5 } } }), NOW)).toMatchObject({ ok: false });
    expect(parseAuctionScan(JSON.stringify({ realm: "R", scannedAt: NOW - 90 * 86400, items: { 1: { low: 5 } } }), NOW)).toMatchObject({ ok: false });
    expect(parseAuctionScan(JSON.stringify({ realm: "R", scannedAt: NOW, items: { 1: { low: -4 } } }), NOW)).toMatchObject({ ok: false });
  });
});
