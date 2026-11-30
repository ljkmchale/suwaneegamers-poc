import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CampaignDetailPage from "@/app/(site)/campaigns/[id]/page";
import { findCampaign } from "@/lib/campaigns";
import type { PortalCampaign } from "@/lib/campaigns";

vi.mock("@/lib/campaigns", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/campaigns")>(),
  findCampaign: vi.fn(),
  getActiveCampaigns: () => [],
}));
vi.mock("@/lib/campaignTracking", () => ({ findTrackedCampaign: async () => undefined }));
vi.mock("@/lib/userSession", () => ({
  getUserSession: async () => ({}),
  isSignedIn: () => false,
}));
vi.mock("@/lib/pageLayouts", () => ({
  getPageLayout: () => [{
    kind: "block",
    id: "campaign-header",
    type: "campaign-hero",
    props: { title: "Saved title" },
  }],
}));
vi.mock("@/lib/campaignRoster", () => ({ getCampaignRoster: () => [] }));

describe("campaign page banner artwork", () => {
  it.each([
    ["a-new-adventure", "A New Adventure", "center", "a-new-adventure", true],
    ["bloody-endeavor", "Bloody Endeavor II", "center", "bloody-endeavor-ii", true],
    ["heroes-of-emberstran", "Heroes of Emberstran", "center", "heroes-of-emberstran", true],
    ["might-of-dragons", "Might of Dragons", "center", "might-of-dragons", true],
    ["souls-of-destiny", "Souls of Destiny", "center 40%", "souls-of-destiny", true],
    ["souls-of-destiny", "Souls of Destiny", "center", "replacement", false],
  ] as const)("renders the %s hero (%s, crop %s, artwork %s, animated %s)", async (id, name, position, artwork, animated) => {
    const headerImage = `/media/images/campaigns/${artwork}.webp`;
    const campaign: PortalCampaign = {
      id,
      name,
      schedule: "Tuesdays",
      dm: "Dungeon Master",
      description: "Campaign fixture",
      headerImage,
      headerImagePosition: position,
    };
    vi.mocked(findCampaign).mockReturnValueOnce(campaign);

    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(await CampaignDetailPage({ params: Promise.resolve({ id }) }));
    const banner = container.querySelector<HTMLElement>("[data-block-type=campaign-hero] section");
    expect(banner?.querySelector("h1")?.textContent).toBe(name);
    expect(banner?.style.backgroundImage).toContain(headerImage);
    const video = banner?.querySelector("video");
    if (animated) {
      expect(video?.matches("video[muted][loop][playsinline]:not([src], [controls])")).toBe(true);
      expect(video?.style.objectPosition).toBe(position);
    } else {
      expect(video).toBeNull();
    }
  });
});
