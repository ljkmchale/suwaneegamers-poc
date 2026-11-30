import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { googleCalendarEmbedUrl } from "@/lib/calendar";
import { AdventureFoldCard } from "@/app/(site)/calendar/AdventureFoldCard";
import CalendarPage from "@/app/(site)/calendar/page";
import { isSignedIn } from "@/lib/userSession";

vi.mock("@/lib/userSession", () => ({
  getUserSession: async () => ({}),
  isSignedIn: vi.fn(() => false),
}));
vi.mock("@/lib/userProfiles", () => ({
  getUserProfileContext: () => ({ profile: { id: "member" }, games: [] }),
}));
vi.mock("@/lib/wowForever", () => ({
  getWarcraftHub: () => ({}),
  warcraftGroups: () => [{ members: { member: "Player" } }],
}));
vi.mock("@/lib/campaigns", () => ({
  getActiveCampaigns: () => [],
  findCampaignForCalendarEvent: () => undefined,
  findPreviousCampaignEvent: () => undefined,
}));
vi.mock("@/lib/campaignTracking", () => ({ getTrackedActiveCampaigns: () => [] }));
vi.mock("@/app/(site)/calendar/RunicBackground", () => ({ RunicBackground: () => null }));
vi.mock("@/lib/calendar", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/calendar")>(),
  fetchRecentCalendarEvents: async () => [],
  fetchUpcomingCalendarEvents: async () => ["Ladies' Poker", "World of Warcraft Forever", "Ren Fest"].map((title, i) => ({
    title, uid: String(i), start: "2026-11-21T18:00:00Z", allDay: false,
  })),
}));

describe("calendar event cards", () => {
  it("renders artwork and working calendar links for non-campaign events", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(await CalendarPage());
    const cards = container.querySelectorAll("article");
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card.querySelector("img")).not.toBeNull();
      expect(card.querySelector("h3 a")?.getAttribute("href")).toBe(googleCalendarEmbedUrl());
      expect(card.querySelector("a")?.getAttribute("href")).toBe(googleCalendarEmbedUrl());
    }
    expect(container.innerHTML).not.toContain("/campaigns/calendar");
    expect(container.querySelector("[data-next-game-start]")).toBeNull();
  });

  it.each([
    ["a-new-adventure", "A New Adventure", "a-new-adventure"],
    ["bloody-endeavor", "Bloody Endeavor II", "bloody-endeavor-ii"],
    ["heroes-of-emberstran", "Heroes of Emberstran", "heroes-of-emberstran"],
    ["might-of-dragons", "Might of Dragons", "might-of-dragons"],
    ["souls-of-destiny", "Souls of Destiny", "souls-of-destiny"],
  ])("attaches a loop only to the matching %s artwork", (campaignId, campaignName, artwork) => {
    const headerImage = `/media/images/campaigns/${artwork}.webp`;
    const container = document.createElement("div");
    const card = (image: string) => (
      <AdventureFoldCard campaignId={campaignId} campaignName={campaignName} headerImage={image} sessionTitle="A session" />
    );

    container.innerHTML = renderToStaticMarkup(card(headerImage));
    expect(container.querySelector(`a[aria-label="Open ${campaignName}"] img`)).not.toBeNull();
    expect(container.querySelector("video[muted][loop][playsinline]:not([src], [controls])")).not.toBeNull();

    container.innerHTML = renderToStaticMarkup(card("/media/images/campaigns/replacement.webp"));
    expect(container.querySelector("video")).toBeNull();
  });

  it("marks only the signed-in member's game for lightning", async () => {
    vi.mocked(isSignedIn).mockReturnValueOnce(true);
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(await CalendarPage());
    const targets = container.querySelectorAll("[data-next-game-start]");
    expect(targets).toHaveLength(1);
    expect(targets[0].querySelector("h3")?.textContent).toContain("World of Warcraft Forever");
  });
});
