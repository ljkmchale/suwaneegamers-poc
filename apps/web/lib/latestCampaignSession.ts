import { readFile } from "node:fs/promises";
import path from "node:path";
import { brainConfig } from "@/lib/brain/config";
import type { PortalCampaign } from "@/lib/campaigns";
import { contentDir } from "@/lib/contentFiles";

export interface LatestPlayerSession {
  number: number;
  title: string;
  href: string;
}

interface SessionFreshnessEntry {
  campaignId?: string;
  campaign: string;
  latestNotes: number;
  latestSummary: number;
  latestPublished: number;
  latestSession?: {
    title: string;
    bodyHash: string;
    visibility: string;
    indexedAt?: string | null;
  };
}

export function parseCampaignSessionTitle(title: string) {
  const match = title.trim().match(/^(?:session\s+)?(\d+(?:\.\d+)?)(?:\s*[-–—:]\s*|\s+|$)(.*)$/i);
  return match ? { number: Number(match[1]), text: match[2].trim() } : { text: title };
}

export async function readSessionFreshness(): Promise<SessionFreshnessEntry[]> {
  if (!brainConfig.dataDir) return [];
  try {
    const report = JSON.parse(await readFile(path.join(brainConfig.dataDir, "session-freshness.json"), "utf8"));
    return Array.isArray(report?.campaigns) ? report.campaigns : [];
  } catch {
    // The scheduler may not have published a readable report on this host yet.
    return [];
  }
}

export async function findNewerPlayerSession(
  campaign: PortalCampaign,
  report: SessionFreshnessEntry[],
): Promise<LatestPlayerSession | undefined> {
  const entry = report.find((item) => item && (item.campaignId
    ? item.campaignId === campaign.id
    : typeof item.campaign === "string" && item.campaign.trim().toLowerCase() === campaign.name.trim().toLowerCase()));
  const session = entry?.latestSession;
  if (!entry || !session || session.visibility !== "players" || !session.indexedAt ||
      !Number.isFinite(Date.parse(session.indexedAt)) || !/^[a-f0-9]{64}$/.test(session.bodyHash) ||
      typeof session.title !== "string") return;

  const { number } = parseCampaignSessionTitle(session.title);
  const latestSummary = Math.max(
    entry.latestSummary,
    ...((campaign.sessionSummaries ?? []).map((summary) => parseCampaignSessionTitle(summary.title).number ?? 0)),
  );
  if (!number || number !== entry.latestNotes || number !== entry.latestPublished || !(number > latestSummary)) return;

  const chronicle = `/campaigns/${campaign.id}/chronicle`;
  try {
    const html = await readFile(path.join(contentDir(), "chronicles", `${campaign.id}.html`), "utf8");
    const chapterNumbers = new Set([String(number).padStart(2, "0"), String(number)]);
    const anchors = Array.from(html.matchAll(/<section\b[^>]*\bid="(s[\d.-]+)"/g), ([, anchor]) => anchor)
      .filter((anchor) => chapterNumbers.has(anchor.slice(1).split("-")[0]));
    // Duplicate session numbers have distinct anchors. Use the source document
    // when the number alone cannot identify the right chapter.
    if (anchors.length === 1) return { number, title: session.title, href: `${chronicle}#${anchors[0]}` };
  } catch {
    // Living Chronicle and the source index publish on separate schedules.
  }
  if (campaign.playerNotesUrl) return { number, title: session.title, href: campaign.playerNotesUrl };
}
