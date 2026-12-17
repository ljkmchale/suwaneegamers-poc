import Database from "better-sqlite3";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const db = new Database(":memory:");
const isInvitee = vi.hoisted(() => vi.fn(() => true));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => db }));
vi.mock("@/lib/blizzardAuctionMarket", () => ({
  blizzardAuctionSource: "source:blizzard-forever",
  blizzardForeverMarket: () => undefined,
  refreshBlizzardAuctions: vi.fn(),
}));
vi.mock("@/lib/adminSession", () => ({ getAdminSession: async () => ({ isAdmin: false }) }));
vi.mock("@/lib/userSession", () => ({ getUserSession: async () => ({ email: "hunter@example.test" }) }));
vi.mock("@/lib/warcraftInvitations", () => ({
  getWarcraftProfileId: () => "hunter",
  selectWarcraftGroup: () => ({ group: { id: "group-a" } }),
  isWarcraftInvitee: isInvitee,
}));
vi.mock("@/lib/wowForever", () => ({
  getWarcraftHub: () => ({ realm: "The Barrens", faction: "Alliance · PvP" }),
  warcraftGroups: () => [],
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: vi.fn(),
  redirect: (destination: string) => { throw new Error(destination); },
}));

import EconomyPage from "@/app/(site)/wow-forever/economy/page";
import { EconomySection } from "@/app/(site)/wow-forever/economy/EconomySection";
import { AuctionMarket } from "@/app/(site)/wow-forever/economy/AuctionMarket";
import { sampleCandleSeries, sampleMarket } from "@/app/(site)/wow-forever/economy/sampleMarket";
import { POST } from "@/app/api/wow-forever/auction-scan/route";

const now = Date.UTC(2026, 10, 30, 17);
const hour = 3600;
const endpoint = "http://localhost/api/wow-forever/auction-scan";
const request = (body: string) => new Request(endpoint, { method: "POST", body });
const scan = (hoursAgo: number, faction = "Alliance") => JSON.stringify({
  realm: "The Barrens",
  faction,
  scannedAt: now / 1000 - hoursAgo * hour,
  scannedBy: faction === "Alliance" ? "Xikar" : "Horde tester",
  items: { 2319: { name: "Medium Leather", qty: 18, low: 120, median: 140 } },
});
const section = () => EconomySection({ realm: "The Barrens", faction: "Alliance · PvP", profileId: "hunter" });

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("Auction House Economy with addon scans", () => {
  it("redirects the former standalone page to the selected party's Economy section", async () => {
    await expect(EconomyPage({ searchParams: Promise.resolve({ group: "group-a" }) }))
      .rejects.toThrow("/wow-forever?group=group-a#economy");
  });

  it("switches from sample candles to matching scanned medians, with gaps and dated stale quotes", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now);
    const view = render(await section());
    expect(screen.getByText("Sample market data")).toBeInTheDocument();
    expect(screen.queryByText(/upload scan/i)).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: /daily buyout candles/i })).toBeInTheDocument();
    const chart = screen.getByRole("group", { name: /daily buyout candles/i });
    expect(within(chart).getAllByRole("button")).toHaveLength(30);
    const average = screen.getByRole("button", { name: "5-day avg" });
    expect(average).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(average);
    expect(average).toHaveAttribute("aria-pressed", "false");

    const first = await POST(request(scan(50)));
    expect(await first.json()).toMatchObject({ ok: true, duplicate: false, items: 1 });
    const again = await POST(request(scan(50)));
    expect(await again.json()).toMatchObject({ ok: true, duplicate: true });
    await POST(request(scan(1, "Horde")));
    view.rerender(await section());
    expect(screen.queryByText("Sample market data")).not.toBeInTheDocument();
    expect(screen.queryByText(/upload scan/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Last scanned by Xikar/)).toHaveTextContent("50 hours ago");
    expect(screen.queryByText(/Horde tester/)).not.toBeInTheDocument();
    expect(screen.getByText("Latest scanned median / unit")).toBeInTheDocument();
    expect(within(screen.getByRole("tabpanel", { name: "Price chart" })).getByText("Last seen Nov 28")).toBeInTheDocument();
    const plot = screen.getByRole("group", { name: "Daily scanned median buyout" });
    expect(within(plot).getByRole("button", { name: "Nov 28, 140 copper per unit" })).toBeInTheDocument();
    fireEvent.click(within(plot).getByRole("button", { name: "Nov 29, no price recorded" }));
    expect(screen.getByText("No price recorded")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /daily buyout candles/i })).not.toBeInTheDocument();
  });

  it("blocks an uninvited upload and returns a plain-language parser error to an invitee", async () => {
    isInvitee.mockReturnValueOnce(false);
    expect((await POST(request(""))).status).toBe(403);
    const response = await POST(request("bad file"));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "That file could not be read. Upload SGAuctionScan.lua from the SavedVariables folder.",
    });
  });

  it("shows only the current player's watched quotes and updates when a watch is removed", () => {
    const hunterKey = "wow-forever-economy-v1:hunter";
    const mageKey = "wow-forever-economy-v1:mage";
    localStorage.setItem(hunterKey, JSON.stringify(["medium-leather"]));
    localStorage.setItem(mageKey, JSON.stringify(["copper-ore"]));
    const market = (storageKey: string) => (
      <AuctionMarket key={storageKey} storageKey={storageKey} market={sampleMarket} sampleCandles={sampleCandleSeries} />
    );
    const view = render(market(hunterKey));
    const ticker = () => within(screen.getByRole("region", { name: "Your auction price ticker" }));
    expect(ticker().getByRole("button", { name: /Medium Leather/ })).toBeInTheDocument();
    expect(ticker().queryByRole("button", { name: /Copper Ore|Heavy Leather/ })).not.toBeInTheDocument();

    view.rerender(market(mageKey));
    expect(ticker().getByRole("button", { name: /Copper Ore/ })).toBeInTheDocument();
    expect(ticker().queryByRole("button", { name: /Medium Leather/ })).not.toBeInTheDocument();

    fireEvent.click(ticker().getByRole("button", { name: /Copper Ore/ }));
    fireEvent.click(within(screen.getByRole("tabpanel", { name: "Price chart" })).getByRole("button", { name: "Watch Copper Ore" }));
    expect(ticker().getByText("Watch items to see their prices here.")).toBeInTheDocument();
    expect(localStorage.getItem(hunterKey)).toBe(JSON.stringify(["medium-leather"]));
    fireEvent.click(ticker().getByRole("button", { name: "Find items" }));
    expect(screen.getByRole("tabpanel", { name: "Find items" })).toBeVisible();
  });

  it("opens the chart on the first watched item instead of Medium Leather", () => {
    localStorage.setItem("wow-forever-economy-v1:default", JSON.stringify(["copper-ore"]));
    render(<AuctionMarket storageKey="wow-forever-economy-v1:default" market={sampleMarket} sampleCandles={sampleCandleSeries} />);
    expect(within(screen.getByRole("tabpanel", { name: "Price chart" })).getByRole("heading", { name: "Copper Ore" })).toBeInTheDocument();
  });

  it("clears the search, category and sort when Find items opens the catalog", () => {
    render(<AuctionMarket storageKey="wow-forever-economy-v1:reset" market={sampleMarket} sampleCandles={sampleCandleSeries} />);
    fireEvent.click(screen.getByRole("tab", { name: "Find items" }));
    const panel = within(screen.getByRole("tabpanel", { name: "Find items" }));
    fireEvent.change(panel.getByRole("searchbox", { name: "Search items" }), { target: { value: "zzz-no-such-item" } });
    fireEvent.change(panel.getByRole("combobox", { name: "Sort items" }), { target: { value: "price-high" } });
    expect(panel.getByText("No items match your search and category.")).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole("region", { name: "Your auction price ticker" })).getByRole("button", { name: "Find items" }));
    expect(panel.getByRole("searchbox", { name: "Search items" })).toHaveValue("");
    expect(panel.getByRole("combobox", { name: "Category" })).toHaveValue("");
    expect(panel.getByRole("combobox", { name: "Sort items" })).toHaveValue("catalog");
    expect(panel.queryByText("No items match your search and category.")).not.toBeInTheDocument();
  });
});
