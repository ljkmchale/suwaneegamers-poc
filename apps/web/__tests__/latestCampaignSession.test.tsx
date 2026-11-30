import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AdventureFoldCard } from "@/app/(site)/calendar/AdventureFoldCard";
import { findNewerPlayerSession } from "@/lib/latestCampaignSession";

const { readFile } = vi.hoisted(() => ({ readFile: vi.fn() }));
vi.mock("node:fs/promises", () => ({ readFile, default: { readFile } }));
vi.mock("@/lib/contentFiles", () => ({ contentDir: () => "." }));

const campaign = {
  id: "heroes-of-emberstran",
  name: "Heroes of Emberstran",
  dm: "",
  description: "",
  schedule: "",
  playerNotesUrl: "https://example.invalid/notes",
  sessionSummaries: [{ title: "Session 38 - An older adventure", summary: "Approved recap." }],
};
const entry = {
  campaign: campaign.name,
  latestNotes: 39,
  latestSummary: 38,
  latestPublished: 39,
  latestSession: {
    title: "Session 39 - A new adventure",
    bodyHash: "a".repeat(64),
    visibility: "players",
    indexedAt: "2026-11-26T15:45:39Z",
  },
};

describe("latest campaign session", () => {
  it("finds the verified chapter and shows its title without a notes link on the calendar", async () => {
    readFile.mockResolvedValueOnce('<section class="session" id="s39">');
    const latest = await findNewerPlayerSession(campaign, [entry]);
    expect(latest?.href).toBe("/campaigns/heroes-of-emberstran/chronicle#s39");
    const html = renderToStaticMarkup(
      <AdventureFoldCard
        campaignId={campaign.id}
        campaignName={campaign.name}
        latestPlayerSession={latest}
        dateLabel="Mon, Nov 23"
        sessionNumber={38}
        sessionTitle="An older adventure"
        summary="Approved recap."
        audioUrl="/media/session-audio/session-38.mp3"
      />,
    );
    expect(html).toContain("Session 39 - A new adventure");
    expect(html).not.toContain("Read session notes");
    expect(html).not.toContain("/campaigns/heroes-of-emberstran/chronicle#s39");
    expect(html).not.toContain("Available recap");
    expect(html).not.toContain("Prior session");
    expect(html).toContain('aria-label="Read the session summary"');
    expect(html).toContain('aria-label="Play Session 38 - An older adventure recording"');
  });

  it("keeps the summary once it catches up and skips unpublished or DM-only candidates", async () => {
    const caughtUp = { ...campaign, sessionSummaries: [{ title: "Session 39", summary: "Approved recap." }] };
    expect(await findNewerPlayerSession(caughtUp, [entry])).toBeUndefined();
    for (const latestSession of [
      { ...entry.latestSession, indexedAt: null },
      { ...entry.latestSession, visibility: "dm" },
    ]) {
      expect(await findNewerPlayerSession(campaign, [{ ...entry, latestSession }])).toBeUndefined();
    }
  });

  it("uses the player notes document when the Living Chronicle has ambiguous anchors", async () => {
    readFile.mockResolvedValueOnce('<section id="s39"><section id="s39-2">');
    const latest = await findNewerPlayerSession(campaign, [{ ...entry, campaignId: campaign.id, campaign: "Old name" }]);
    expect(latest?.href).toBe(campaign.playerNotesUrl);
  });
});
