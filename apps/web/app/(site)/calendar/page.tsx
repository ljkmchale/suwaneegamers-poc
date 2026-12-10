import type { Metadata } from "next";
import { calendarArtwork } from "@/lib/calendarArtwork";
import {
  type CalendarEvent,
  fetchRecentCalendarEvents,
  fetchUpcomingCalendarEvents,
  googleCalendarEmbedUrl,
  GOOGLE_CALENDAR_TIMEZONE,
} from "@/lib/calendar";
import {
  getActiveCampaigns,
  findCampaignForCalendarEvent,
  findPreviousCampaignEvent,
  type PortalCampaign,
} from "@/lib/campaigns";
import { getTrackedActiveCampaigns } from "@/lib/campaignTracking";
import { findNewerPlayerSession, parseCampaignSessionTitle, readSessionFreshness, type LatestPlayerSession } from "@/lib/latestCampaignSession";
import { getUserSession, isSignedIn } from "@/lib/userSession";
import { getUserProfileContext } from "@/lib/userProfiles";
import { getWarcraftHub, warcraftGroups } from "@/lib/wowForever";
import { AdventureFoldCard } from "./AdventureFoldCard";
import { HomepageLogo } from "./HomepageLogo";
import { RunicBackground } from "./RunicBackground";
import christmas from "./homeChristmas.module.css";

export const metadata: Metadata = {
  title: "Events",
  description:
    "Suwanee Gamers Calendar for upcoming DND sessions and table events.",
};

// Revalidate every 5 minutes to stay current with the Google Calendar feed.
export const revalidate = 300;

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: GOOGLE_CALENDAR_TIMEZONE,
});

const timeFormatter = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: GOOGLE_CALENDAR_TIMEZONE,
});

const calendarDayFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: GOOGLE_CALENDAR_TIMEZONE,
});

// For plain YYYY-MM-DD session dates (no time component, already local).
const localDateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});

function eventTimeLabel(event: CalendarEvent): string {
  if (event.allDay) return "All day";

  const start = new Date(event.start);
  const end = event.end ? new Date(event.end) : null;

  return end
    ? `${timeFormatter.format(start)}-${timeFormatter.format(end)}`
    : timeFormatter.format(start);
}

function calendarDayKey(date: Date): string {
  return calendarDayFormatter.format(date);
}

function isEventToday(event: CalendarEvent, today = new Date()): boolean {
  return calendarDayKey(new Date(event.start)) === calendarDayKey(today);
}

function formatSessionDate(value: string): string {
  const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    return localDateFormatter.format(
      new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    );
  }
  return dateFormatter.format(new Date(value));
}

interface LatestAdventure {
  key: string;
  campaignId: string;
  campaignName: string;
  headerImage?: string;
  headerImagePosition?: string;
  sessionNumber?: number;
  sessionTitle: string;
  sessionDate?: string;
  sortDate: number;
  summary?: string;
  audioUrl?: string;
  latestPlayerSession?: LatestPlayerSession;
}

interface CombinedAdventureCard {
  key: string;
  event?: CalendarEvent;
  campaign?: PortalCampaign;
  adventure?: LatestAdventure;
}

function sessionSortDate(value: string): number {
  const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    return new Date(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3])
    ).getTime();
  }
  return new Date(value).getTime();
}

function visibleCampaigns(campaigns: PortalCampaign[]) {
  return campaigns.filter((campaign) => campaign.official !== false);
}

async function latestAdventures(
  campaigns: PortalCampaign[],
  pastEvents: CalendarEvent[],
): Promise<LatestAdventure[]> {
  const report = await readSessionFreshness();
  const adventures = await Promise.all(visibleCampaigns(campaigns).map(async (campaign): Promise<LatestAdventure | undefined> => {
    const notes = campaign.sessionSummaries ?? [];
    const latestPlayerSession = await findNewerPlayerSession(campaign, report);
    const previousEvent = findPreviousCampaignEvent(campaign, pastEvents);
    const note = latestPlayerSession || previousEvent ? notes[0] : notes.find((item) => item.sessionDate);
    if (!note && !latestPlayerSession) return;

    // The calendar's most recent event can belong to the newer player notes.
    const date = note?.sessionDate ?? (latestPlayerSession ? undefined : previousEvent?.start);
    const { number, text } = parseCampaignSessionTitle(note?.title ?? "");
    const sortSource = latestPlayerSession ? previousEvent?.start ?? date : date;
    return {
      key: `${campaign.id}-${latestPlayerSession?.title ?? note?.title}`,
      campaignId: campaign.id,
      campaignName: campaign.name,
      headerImage: campaign.headerImage,
      headerImagePosition: campaign.headerImagePosition,
      sessionNumber: number,
      sessionTitle: text,
      sessionDate: date,
      sortDate: sortSource ? sessionSortDate(sortSource) : Number.NEGATIVE_INFINITY,
      summary: note?.summary,
      audioUrl: note?.audioLinks?.[0]?.url,
      latestPlayerSession,
    };
  }));

  return adventures.filter((adventure) => adventure !== undefined);
}

export default async function CalendarPage() {
  const session = await getUserSession();
  const viewer = isSignedIn(session) ? getUserProfileContext(session) : undefined;
  const viewerGames = new Set(viewer?.games);
  const playsWarcraft = viewer
    ? warcraftGroups(getWarcraftHub()).some((group) => Object.hasOwn(group.members, viewer.profile.id))
    : false;
  const now = Date.now();
  let events: CalendarEvent[] = [];
  let pastEvents: CalendarEvent[] = [];
  let feedError = false;
  const campaigns = await getTrackedActiveCampaigns(getActiveCampaigns());

  try {
    events = await fetchUpcomingCalendarEvents(50);
  } catch {
    feedError = true;
  }

  try {
    pastEvents = await fetchRecentCalendarEvents();
  } catch {
    // Latest adventures still render from stored session dates.
  }

  const activeCampaigns = visibleCampaigns(campaigns);
  const adventures = await latestAdventures(activeCampaigns, pastEvents);
  const adventuresByCampaign = new Map(
    adventures.map((adventure) => [adventure.campaignId, adventure]),
  );
  const upcomingByCampaign = new Map<string, CalendarEvent>();
  const unmatchedEvents: CalendarEvent[] = [];

  for (const event of events) {
    const campaign = findCampaignForCalendarEvent(event, activeCampaigns);
    if (campaign) {
      const selected = upcomingByCampaign.get(campaign.id);
      if (!selected || (Date.parse(selected.start) < now && Date.parse(event.start) >= now)) {
        upcomingByCampaign.set(campaign.id, event);
      }
    } else {
      unmatchedEvents.push(event);
    }
  }

  const combinedCards: CombinedAdventureCard[] = activeCampaigns.flatMap((campaign) => {
    const event = upcomingByCampaign.get(campaign.id);
    const adventure = adventuresByCampaign.get(campaign.id);
    if (!event && !adventure) return [];

    return [{
      key: `campaign-${campaign.id}`,
      event,
      campaign,
      adventure,
    }];
  });

  for (const event of unmatchedEvents) {
    combinedCards.push({ key: `event-${event.uid}`, event });
  }

  combinedCards.sort((a, b) => {
    const aNext = a.event ? new Date(a.event.start).getTime() : Number.POSITIVE_INFINITY;
    const bNext = b.event ? new Date(b.event.start).getTime() : Number.POSITIVE_INFINITY;
    if (aNext !== bNext) return aNext - bNext;

    const aPrior = a.adventure?.sortDate ?? Number.NEGATIVE_INFINITY;
    const bPrior = b.adventure?.sortDate ?? Number.NEGATIVE_INFINITY;
    if (aPrior !== bPrior) return bPrior - aPrior;

    return (a.campaign?.name ?? a.event?.title ?? "").localeCompare(
      b.campaign?.name ?? b.event?.title ?? "",
    );
  });

  return (
    <div className="relative min-h-screen" data-home-dragon-scene>
      <RunicBackground />

      <div className="relative z-10 mx-auto max-w-[100rem] px-6 py-20">
        <header className="relative mb-14 flex flex-col items-center text-center">
          <HomepageLogo
            src="/media/images/suwaneegamers-logo-v18-4800p.webp"
            alt="Suwanee Gamers"
            width={220}
            height={220}
            className="mb-6 drop-shadow-[0_0_32px_rgba(139,92,246,0.35)]"
            priority
          />
          <h1 className={`font-cinzel mb-4 text-5xl uppercase tracking-widest ${christmas.title}`}>
            <span
              aria-hidden="true"
              className={christmas.titleGarland}
              style={{ backgroundImage: "url('/media/images/home-dragon-cinematic/christmas-title-garland-v4.webp')" }}
            />
            <span className={`shimmer-text ${christmas.titleText}`}>Suwanee Gamers</span>
          </h1>
          <p
            className="max-w-2xl text-base italic leading-relaxed"
            style={{
              color: "var(--color-text-secondary)",
              textShadow: "0 2px 12px rgba(0,0,0,0.6)",
            }}
          >
            &ldquo;Many campaigns. Five Dungeon Masters. One living world. Welcome to Myrdae in the era of The Awakening — where the old gods have gone silent and the world holds its breath while welcoming the new gods.&rdquo;
          </p>
        </header>

        <div>
          <section>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:grid sm:grid-cols-[13rem_1fr_auto] sm:items-end sm:gap-3">
              <div>
                <p
                  className="font-cinzel text-xs uppercase tracking-[0.35em]"
                  style={{ color: "var(--color-accent-arcane)" }}
                >
                  Live Schedule
                </p>
                <h2
                  className="font-cinzel mt-1 text-2xl"
                  style={{ color: "var(--color-accent-gold)" }}
                >
                  Adventures
                </h2>
              </div>

              {/* Reserved for the next special event; keep the desktop header spacing. */}
              <div aria-hidden="true" className="hidden sm:block" />

              <a
                href={googleCalendarEmbedUrl()}
                target="_blank"
                rel="noopener noreferrer"
                title="Open the full Google Calendar"
                aria-label="Open the full Google Calendar"
                className="flex h-10 w-10 shrink-0 items-center justify-center self-start rounded-md border transition-colors hover:opacity-80"
                style={{
                  borderColor: "rgba(245,158,11,.34)",
                  background: "rgba(245,158,11,.08)",
                  color: "var(--color-accent-gold)",
                }}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
              </a>
            </div>

            {feedError && (
              <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                The public event feed could not be read. Use the calendar icon to open the full Google Calendar.
              </p>
            )}

            {!feedError && combinedCards.length === 0 && (
              <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                No adventures are currently available.
              </p>
            )}

            <div className="grid gap-4">
              {combinedCards.map(({ key, event, campaign, adventure }) => (
                <AdventureFoldCard
                  key={key}
                  campaignId={campaign?.id ?? adventure?.campaignId ?? "calendar"}
                  campaignName={campaign?.name ?? adventure?.campaignName ?? event?.title ?? "Adventure"}
                  href={campaign || adventure ? undefined : googleCalendarEmbedUrl()}
                  headerImage={campaign?.headerImage ?? adventure?.headerImage ?? calendarArtwork(event?.title ?? "")?.image}
                  headerImagePosition={campaign?.headerImagePosition ?? adventure?.headerImagePosition ?? calendarArtwork(event?.title ?? "")?.position}
                  headerImageFit={!campaign && !adventure ? calendarArtwork(event?.title ?? "")?.fit : undefined}
                  nextDateLabel={event ? dateFormatter.format(new Date(event.start)) : undefined}
                  nextStart={event && (campaign
                    ? viewerGames.has(campaign.name)
                    : playsWarcraft && /\b(?:world of warcraft|wow) forever\b/i.test(event.title))
                    ? event.start
                    : undefined}
                  nextTimeLabel={event ? eventTimeLabel(event) : undefined}
                  isToday={event ? isEventToday(event) : false}
                  dateLabel={adventure?.sessionDate ? formatSessionDate(adventure.sessionDate) : undefined}
                  sessionNumber={adventure?.sessionNumber}
                  sessionTitle={adventure?.sessionTitle ?? "No prior session recorded"}
                  latestPlayerSession={adventure?.latestPlayerSession}
                  summary={adventure?.summary}
                  audioUrl={adventure?.audioUrl}
                />
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
