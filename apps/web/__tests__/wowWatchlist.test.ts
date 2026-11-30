import { describe, expect, it } from "vitest";
import { cleanWatchlist, MAX_WATCHED } from "@/lib/wowWatchlist";

describe("cleanWatchlist", () => {
  it("keeps valid item ids once each, in order", () => {
    expect(cleanWatchlist(["2319", "25", "2319", "0", "abc", 7, "12345678", "-5"])).toEqual(["2319", "25"]);
  });
  it("rejects non-arrays and caps the length", () => {
    expect(cleanWatchlist("2319")).toBeUndefined();
    expect(cleanWatchlist(Array.from({ length: MAX_WATCHED + 50 }, (_, i) => String(i + 1)))).toHaveLength(MAX_WATCHED);
  });
});
