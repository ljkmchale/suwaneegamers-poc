import type { Metadata } from "next";
import { getCampaignJourneys } from "@/lib/campaignJourneys";
import { getActiveCampaigns } from "@/lib/campaigns";
import { findNewerPlayerSession, parseCampaignSessionTitle, readSessionFreshness, type LatestPlayerSession } from "@/lib/latestCampaignSession";
import { CampaignJourneysClient } from "./CampaignJourneysClient";

export const metadata: Metadata = {
  title: "Myrdae in Motion",
  description:
    "Explore the paths, current locations, and world-changing effects of every active Myrdae campaign.",
};

export const revalidate = 300;

export default async function CampaignJourneysPage() {
  const document = getCampaignJourneys();
  const campaignsById = new Map(getActiveCampaigns().map((campaign) => [campaign.id, campaign]));
  const report = await readSessionFreshness();
  const latestSessions: Record<string, LatestPlayerSession> = {};
  await Promise.all(document.campaigns.map(async (journey) => {
    const campaign = campaignsById.get(journey.id);
    if (!campaign) return;
    const latest = await findNewerPlayerSession(campaign, report);
    const lastMapped = Math.max(0, ...journey.stops.map((stop) => parseCampaignSessionTitle(stop.session).number ?? 0));
    if (latest && latest.number > lastMapped) latestSessions[journey.id] = latest;
  }));

  return (
    <div className="relative min-h-screen pt-5">
      <CampaignJourneysClient document={document} latestSessions={latestSessions} />
    </div>
  );
}
