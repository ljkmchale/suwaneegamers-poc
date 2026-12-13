import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activeCampaigns,
  findCampaign,
  listedCampaigns,
  sideCampaigns,
  normalizeCampaignTitle,
  findNextCampaignEvent,
  findCampaignForCalendarEvent,
  parseLegacyCampaignSessionSummariesFromHtml,
  type PortalCampaign,
} from "@/lib/campaigns";
import type { CalendarEvent } from "@/lib/calendar";
import {
  fetchSessionSummariesForCampaign,
  parseSessionSummariesDocumentHtml,
  SESSION_SUMMARIES_REVALIDATE_SECONDS,
} from "@/lib/sessionSummaries";
import {
  applyCampaignTrackingToActiveCampaigns,
  parseCampaignTrackingText,
} from "@/lib/campaignTracking";
import { personalizeCampaignDndBeyondLink } from "@/lib/campaignDetailLayouts";
import { getPageLayout } from "@/lib/pageLayouts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Might of Dragons setup", () => {
  it("connects calendar events to its campaign page and documented roster", () => {
    const campaign = findCampaign("might-of-dragons")!;
    expect(campaign.dm).toBe("Sean Poole");
    expect(campaign.party?.map(member => member.name)).toEqual([
      "Annabella", "Daimon", "Glain", "Onog", "Lycrus",
    ]);
    expect(findCampaignForCalendarEvent({ uid: "mod", title: "Might of Dragons",
      start: "2026-10-28T17:30:00-04:00", allDay: false })?.id).toBe(campaign.id);
    expect(getPageLayout("/campaigns").some(item => item.kind === "block"
      && item.type === "campaign-card" && item.props.id === campaign.id)).toBe(true);
    expect(getPageLayout("/previous-campaigns").some(item => item.kind === "block"
      && item.type === "archived-campaign-card" && item.props.id === "mad-mage"
      && item.props.status === "On Hiatus")).toBe(true);
    expect(getPageLayout(`/campaigns/${campaign.id}`).some(item =>
      item.kind === "block" && item.type === "campaign-hero")).toBe(true);
    // Newer sessions sync in above this one, so look it up by number.
    const sessionSeven = campaign.sessionSummaries?.find((session) => session.title.startsWith("Session 7 "));
    expect(sessionSeven?.summary).toBe("The group adventures into the hatchery caves.");
    for (const session of campaign.sessionSummaries ?? []) {
      expect(session.auto).toBeFalsy();
      expect(session.summary).not.toMatch(/Session Date:|In-game Date:|TBD|The End of the Session/);
    }
  });

  it("uses normal title casing for the tracking document's MIght spelling", () => {
    const campaign = findCampaign("might-of-dragons")!;
    expect(applyCampaignTrackingToActiveCampaigns([campaign], [
      { name: "MIght of Dragons", dm: "Sean Poole", status: "Active" },
    ])[0].name).toBe("Might of Dragons");
  });
});

function nestedLinkHref(items: unknown[], label: string): string | undefined {
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as { type?: string; props?: Record<string, unknown> };
    if (record.type === "link" && record.props?.label === label) {
      return typeof record.props.href === "string" ? record.props.href : undefined;
    }
    if (typeof record.props?.items === "string") {
      try {
        const found = nestedLinkHref(JSON.parse(record.props.items), label);
        if (found) return found;
      } catch { /* malformed saved editor content is ignored */ }
    }
  }
  return undefined;
}

describe("personalized campaign D&D Beyond links", () => {
  it("takes a signed-in player to their own sheet", () => {
    const campaign = findCampaign("heroes-of-emberstran")!;
    const items = personalizeCampaignDndBeyondLink(
      getPageLayout("/campaigns/heroes-of-emberstran"),
      campaign,
      "Larry McHale",
    );
    expect(nestedLinkHref(items, "D&D Beyond")).toBe(
      "https://www.dndbeyond.com/characters/143552470",
    );

    const souls = findCampaign("souls-of-destiny")!;
    expect(nestedLinkHref(personalizeCampaignDndBeyondLink(
      getPageLayout("/campaigns/souls-of-destiny"),
      souls,
      "Larry McHale",
    ), "D&D Beyond")).toBe("https://www.dndbeyond.com/characters/155003694");
  });

  it("keeps the campaign link for anonymous or unmapped members", () => {
    const campaign = findCampaign("heroes-of-emberstran")!;
    const original = getPageLayout("/campaigns/heroes-of-emberstran");
    expect(nestedLinkHref(personalizeCampaignDndBeyondLink(original, campaign), "D&D Beyond"))
      .toBe("https://www.dndbeyond.com/campaigns/6506738");
    expect(nestedLinkHref(
      personalizeCampaignDndBeyondLink(original, campaign, "Lesley Poole"),
      "D&D Beyond",
    )).toBe("https://www.dndbeyond.com/campaigns/6506738");
  });
});

// ── Data shape ────────────────────────────────────────────────────────────────

describe("activeCampaigns — data shape", () => {
  it("is a non-empty array", () => {
    expect(activeCampaigns.length).toBeGreaterThan(0);
  });

  it("every campaign has required fields", () => {
    for (const c of activeCampaigns) {
      expect(c.id,          `${c.name} missing id`).toBeTruthy();
      expect(c.name,        `${c.id} missing name`).toBeTruthy();
      expect(c.dm,          `${c.id} missing dm`).toBeTruthy();
      expect(c.schedule,    `${c.id} missing schedule`).toBeTruthy();
    }
  });

  it("campaign IDs are unique", () => {
    const ids = activeCampaigns.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("activeCampaigns resources", () => {
  it("uses real external or root-relative resource URLs", () => {
    for (const campaign of activeCampaigns) {
      for (const resource of campaign.resources ?? []) {
        if (campaign.id === "might-of-dragons" && resource.label === "D&D Beyond" && !resource.url) continue;
        expect(resource.url).toMatch(/^(https:\/\/|\/(?!\/))/);
      }
    }
  });

  it("every resource has a label and a URL unless awaiting the Might of Dragons D&D Beyond link", () => {
    for (const campaign of activeCampaigns) {
      for (const resource of campaign.resources ?? []) {
        expect(resource.label).toBeTruthy();
        if (campaign.id === "might-of-dragons" && resource.label === "D&D Beyond" && !resource.url) continue;
        expect(resource.url).toBeTruthy();
      }
    }
  });
});

describe("activeCampaigns party links", () => {
  it("uses typed Google Docs links for character backgrounds and sheets", () => {
    const validTypes = new Set(["sheet", "background", "other"]);

    for (const campaign of activeCampaigns) {
      for (const member of campaign.party ?? []) {
        for (const link of member.links ?? []) {
          expect(link.label).toBeTruthy();
          expect(validTypes.has(link.type)).toBe(true);
          if (link.type === "sheet") {
            expect(link.url).toMatch(/^https:\/\/www\.dndbeyond\.com\/characters\/\d+\/?$/);
          } else {
            expect(link.url).toMatch(/^https:\/\/docs\.google\.com\/document\/d\//);
          }
        }
      }
    }
  });

  it("labels the campaign character Google Docs as background sheets", () => {
    for (const campaign of activeCampaigns) {
      for (const member of campaign.party ?? []) {
        for (const link of member.links ?? []) {
          if (link.type === "sheet") {
            expect(link.label).toBe("D&D Beyond Character Sheet");
          } else {
            expect(link.label).toBe("Background Sheet");
            expect(link.type).toBe("background");
          }
        }
      }
    }
  });

  it("tracks A New Adventure player names", () => {
    const adventure = activeCampaigns.find((campaign) => campaign.id === "a-new-adventure");

    expect(adventure?.party).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Az'efal", player: "Lesley Poole" }),
        expect.objectContaining({ name: "Cerul", player: "Ty Cooper" }),
        expect.objectContaining({ name: "Fungus", player: "Michael Hewson" }),
        expect.objectContaining({ name: "Kaizo", player: "Mike Brown" }),
        expect.objectContaining({ name: "Relys", player: "Emma Cooper" }),
        expect.objectContaining({ name: "Ridley", player: "Sean Poole" }),
      ]),
    );
  });

  it("tracks Bloody Endeavor player names", () => {
    const endeavor = activeCampaigns.find((campaign) => campaign.id === "bloody-endeavor");

    expect(endeavor?.party).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Albross", player: "Cooper" }),
        expect.objectContaining({ name: "Caelion", player: "Chuck" }),
        expect.objectContaining({ name: "Lucerion", player: "Chip Poole" }),
        expect.objectContaining({ name: "Pagern", player: "Tom Chernetsky" }),
        expect.objectContaining({ name: "Rhody", player: "Joshua John" }),
      ]),
    );
  });

  it("tracks Dungeons III player names", () => {
    const dungeons = activeCampaigns.find((campaign) => campaign.id === "dungeons-iii");

    expect(dungeons?.party).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Æon", player: "Tom Chernetsky" }),
        expect.objectContaining({ name: "Draelith", player: "Chip Poole" }),
        expect.objectContaining({ name: "Meles", player: "Brian" }),
        expect.objectContaining({ name: "Nixie", player: "Chuck" }),
        expect.objectContaining({ name: "Nova", player: "Tiffany Mulvihill" }),
        expect.objectContaining({ name: "Seraphine", player: "Suzanne Chernetsky" }),
      ]),
    );
  });

  it("tracks Heroes of Emberstran player names", () => {
    const heroes = activeCampaigns.find((campaign) => campaign.id === "heroes-of-emberstran");

    expect(heroes?.party).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Ainslie", player: "Sean Poole" }),
        expect.objectContaining({ name: "Aurelius", player: "Larry McHale" }),
        expect.objectContaining({ name: "Hap", player: "Ty Cooper" }),
        expect.objectContaining({ name: "Ky'tha", player: "Lesley Poole" }),
        expect.objectContaining({ name: "Og", player: "Joshua John" }),
        expect.objectContaining({ name: "Zymve", player: "Emma Cooper" }),
      ]),
    );
  });

  it("tracks Souls of Destiny player names", () => {
    const souls = activeCampaigns.find((campaign) => campaign.id === "souls-of-destiny");

    expect(souls?.party).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Escanor", player: "Brian" }),
        expect.objectContaining({ name: "Therric", player: "Chip Poole" }),
        expect.objectContaining({ name: "Zephyra", player: "Jenny McHale" }),
        expect.objectContaining({ name: "Kenton", player: "Larry McHale" }),
        expect.objectContaining({ name: "Esylla", player: "Lesley Poole" }),
        expect.objectContaining({ name: "Lila", player: "Tiffany Mulvihill" }),
      ]),
    );
    expect(souls?.party?.some((member) => member.name === "Lawrence")).toBe(false);
  });

  it("uses the campaign tracking doc names for active sequel campaigns", () => {
    expect(activeCampaigns.find((campaign) => campaign.id === "bloody-endeavor")?.name)
      .toBe("Bloody Endeavor II");
    expect(activeCampaigns.find((campaign) => campaign.id === "dungeons-iii")?.name)
      .toBe("Dungeons III - kNight Watch");
    expect(activeCampaigns.find((campaign) => campaign.id === "the-silent-vanguard")?.name)
      .toBe("The Silent Vanguard");
  });
});

// ── findCampaign ──────────────────────────────────────────────────────────────

describe("findCampaign", () => {
  it("returns the campaign for a known id", () => {
    const c = findCampaign("heroes-of-emberstran");
    expect(c?.name).toBeTruthy();
    expect(c?.id).toBe("heroes-of-emberstran");
  });

  it("returns undefined for an unknown id", () => {
    expect(findCampaign("not-a-real-campaign")).toBeUndefined();
  });
});

// ── listedCampaigns / sideCampaigns ───────────────────────────────────────────

describe("listedCampaigns", () => {
  it("excludes campaigns with official === false", () => {
    const listed = listedCampaigns();
    expect(listed.every((c) => c.official !== false)).toBe(true);
  });

  it("includes campaigns with official === true or official undefined", () => {
    const listed = listedCampaigns();
    expect(listed.length).toBeGreaterThan(0);
  });
});

describe("sideCampaigns", () => {
  it("only returns campaigns where official is explicitly false", () => {
    const side = sideCampaigns();
    expect(side.every((c) => c.official === false)).toBe(true);
  });
});

// ── normalizeCampaignTitle ─────────────────────────────────────────────────────

describe("normalizeCampaignTitle", () => {
  it("lowercases the title", () => {
    expect(normalizeCampaignTitle("Heroes of Emberstran")).toBe("heroes of emberstran");
  });

  it("strips leading 'the '", () => {
    expect(normalizeCampaignTitle("The Silent Vanguard")).toBe("silent vanguard");
    expect(normalizeCampaignTitle("the silent vanguard")).toBe("silent vanguard");
  });

  it("does not strip 'the' mid-title", () => {
    expect(normalizeCampaignTitle("Into the Dark")).toBe("into the dark");
  });

  it("replaces non-alphanumeric sequences with spaces", () => {
    expect(normalizeCampaignTitle("Dungeons III")).toBe("dungeons iii");
    expect(normalizeCampaignTitle("A New Adventure!")).toBe("a new adventure");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeCampaignTitle("  heroes  ")).toBe("heroes");
  });
});

// ── findNextCampaignEvent ──────────────────────────────────────────────────────

function makeEvent(title: string, start: string): CalendarEvent {
  return { uid: title, title, start, allDay: false };
}

describe("findNextCampaignEvent", () => {
  const campaign: PortalCampaign = {
    id: "heroes-of-emberstran",
    name: "Heroes of Emberstran",
    dm: "Larry McHale",
    schedule: "Biweekly",
    description: "",
  };

  it("matches an event by exact normalized title", () => {
    const events = [makeEvent("Heroes of Emberstran", "2026-06-01T18:00:00Z")];
    const found = findNextCampaignEvent(campaign, events);
    expect(found?.title).toBe("Heroes of Emberstran");
  });

  it("returns the earliest matching event when multiple match", () => {
    const events = [
      makeEvent("Heroes of Emberstran", "2026-06-15T18:00:00Z"),
      makeEvent("Heroes of Emberstran", "2026-06-01T18:00:00Z"),
    ];
    const found = findNextCampaignEvent(campaign, events);
    expect(found?.start).toBe("2026-06-01T18:00:00Z");
  });

  it("matches via alias", () => {
    const campaignWithAlias: PortalCampaign = {
      ...campaign,
      aliases: ["HoE"],
    };
    const events = [makeEvent("HoE", "2026-06-01T18:00:00Z")];
    const found = findNextCampaignEvent(campaignWithAlias, events);
    expect(found?.title).toBe("HoE");
  });

  it("returns undefined when no events match", () => {
    const events = [makeEvent("Completely Different Campaign", "2026-06-01T18:00:00Z")];
    expect(findNextCampaignEvent(campaign, events)).toBeUndefined();
  });

  it("returns undefined for an empty event list", () => {
    expect(findNextCampaignEvent(campaign, [])).toBeUndefined();
  });

  it("strips 'the' prefix from event title when matching", () => {
    const silentVanguard: PortalCampaign = {
      ...campaign,
      id: "the-silent-vanguard",
      name: "The Silent Vanguard",
    };
    const events = [makeEvent("The Silent Vanguard", "2026-06-01T18:00:00Z")];
    const found = findNextCampaignEvent(silentVanguard, events);
    expect(found).toBeDefined();
  });
});

// ── parseLegacyCampaignSessionSummariesFromHtml ────────────────────────────────

describe("findCampaignForCalendarEvent", () => {
  const campaigns: PortalCampaign[] = [
    {
      id: "heroes-of-emberstran",
      name: "Heroes of Emberstran",
      dm: "Larry McHale",
      schedule: "Biweekly",
      description: "",

      headerImage: "/media/images/campaigns/heroes-of-emberstran.jpg",
      aliases: ["Emberstran"],
    },
  ];

  it("returns the matching campaign for an event title", () => {
    const found = findCampaignForCalendarEvent(
      makeEvent("Heroes of Emberstran", "2026-06-01T18:00:00Z"),
      campaigns,
    );

    expect(found?.id).toBe("heroes-of-emberstran");
  });

  it("matches aliases inside longer event titles", () => {
    const found = findCampaignForCalendarEvent(
      makeEvent("Emberstran Session Night", "2026-06-01T18:00:00Z"),
      campaigns,
    );

    expect(found?.id).toBe("heroes-of-emberstran");
  });

  it("returns undefined when no campaign matches", () => {
    const found = findCampaignForCalendarEvent(
      makeEvent("Open Board Game Night", "2026-06-01T18:00:00Z"),
      campaigns,
    );

    expect(found).toBeUndefined();
  });
});

describe("parseLegacyCampaignSessionSummariesFromHtml", () => {
  it("keeps Google Drive audio links attached to matching session summaries", () => {
    const summaries = parseLegacyCampaignSessionSummariesFromHtml(`
      <section>
        <p><span>Session Summaries</span></p>
      </section>
      <section>
        <a href="https://drive.google.com/file/d/audio-27/view?usp=sharing">
          <img src="play.png" alt="Session audio" />
        </a>
        <p><span>Session 27 - Don't Threaten Us</span></p>
        <p><span>The caravan was confronted by an elvish wizard.</span></p>
      </section>
      <section>
        <a href="https://docs.google.com/document/d/not-audio/edit">Notes</a>
        <p><span>Session 26 - To Caelora and Beyond</span></p>
        <p><span>The party escorted wagons toward Shademoor.</span></p>
      </section>
    `);

    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      title: "Session 27 - Don't Threaten Us",
      summary: "The caravan was confronted by an elvish wizard.",
      audioLinks: [
        {
          label: "Session Audio",
          url: "https://drive.google.com/file/d/audio-27/view?usp=sharing",
        },
      ],
    });
    expect(summaries[1]?.audioLinks).toBeUndefined();
  });

  it("returns empty array for HTML with no sessions", () => {
    const result = parseLegacyCampaignSessionSummariesFromHtml(`
      <section><p>No sessions here</p></section>
    `);
    expect(result).toEqual([]);
  });

  it("decodes HTML entities in session text", () => {
    const summaries = parseLegacyCampaignSessionSummariesFromHtml(`
      <section>
        <p>Session 1 - Goblin&#39;s Den</p>
        <p>The party entered the goblin&amp;s lair.</p>
      </section>
    `);
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries[0].title).toContain("Goblin");
  });

  it("stops at a legacy stop marker", () => {
    const summaries = parseLegacyCampaignSessionSummariesFromHtml(`
      <section>
        <p>Session 1 - The Beginning</p>
        <p>The party set out.</p>
        <p>Old Notes</p>
        <p>Session 2 - Should Not Appear</p>
        <p>This should be excluded.</p>
      </section>
    `);
    expect(summaries.some((s) => s.title.includes("Should Not Appear"))).toBe(false);
  });

  it("parses sessions using 'Session N - Title' format", () => {
    // isSessionStart matches /^session\s*\d/i
    const summaries = parseLegacyCampaignSessionSummariesFromHtml(`
      <section>
        <p>Session 1 - The First Adventure</p>
        <p>The heroes began their quest into the mountains.</p>
      </section>
    `);
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries[0].title).toContain("Session 1");
  });

  it("ignores non-Drive audio links", () => {
    const summaries = parseLegacyCampaignSessionSummariesFromHtml(`
      <section>
        <a href="https://docs.google.com/document/d/some-doc/edit">Notes</a>
        <p>Session 5 - Side Quest</p>
        <p>The party went exploring.</p>
      </section>
    `);
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries[0].audioLinks).toBeUndefined();
  });
});

describe("parseSessionSummariesDocumentHtml", () => {
  const campaigns: PortalCampaign[] = [
    {
      id: "a-new-adventure",
      name: "A New Adventure",
      dm: "Chip Poole",
      schedule: "Monthly",
      description: "",

    },
    {
      id: "the-silent-vanguard",
      name: "The Silent Vanguard",
      dm: "Sean Poole",
      schedule: "Biweekly",
      description: "",

    },
  ];

  it("parses campaign headings, session summaries, and exported audio links", () => {
    const parsed = parseSessionSummariesDocumentHtml(
      `
        <h1><span>A New Adventure</span></h1>
        <h2><span>Session 28 &ndash; Caelora has Issues!</span></h2>
        <p><span>The party reached Caelora.</span></p>
        <p><a href="https://www.google.com/url?q=https://drive.google.com/file/d/audio-28/view?usp%3Dsharing&amp;sa=D">28 - Caelora has Issues.mp3</a></p>
        <h1><span>The Silent Vanguard</span></h1>
        <h2><span>02 - A Town full of Zombies</span></h2>
        <p><span>The party survived Brinecross.</span></p>
      `,
      campaigns,
    );

    expect(parsed["a-new-adventure"]).toEqual([
      {
        title: "Session 28 - Caelora has Issues!",
        summary: "The party reached Caelora.",
        audioLinks: [
          {
            label: "28 - Caelora has Issues.mp3",
            url: "https://drive.google.com/file/d/audio-28/view?usp=sharing",
          },
        ],
      },
    ]);
    expect(parsed["the-silent-vanguard"]).toEqual([
      {
        title: "02 - A Town full of Zombies",
        summary: "The party survived Brinecross.",
      },
    ]);
  });

  it("refreshes the Session Summaries document cache every 24 hours", () => {
    expect(SESSION_SUMMARIES_REVALIDATE_SECONDS).toBe(86400);
  });

  it("keeps stored recording links when refreshed summaries omit audio anchors", async () => {
    const campaign: PortalCampaign = {
      id: "a-new-adventure",
      name: "A New Adventure",
      dm: "Chip Poole",
      schedule: "Monthly",
      description: "",
      sessionSummaries: [
        {
          title: "Session 28 - Caelora has Issues!",
          summary: "Stored summary",
          audioLinks: [
            {
              label: "Session 28 Recording",
              url: "https://drive.google.com/file/d/audio-28/view?usp=sharing",
            },
          ],
        },
      ],
    };

    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      text: async () => `
        <h1><span>A New Adventure</span></h1>
        <h2><span>Session 28 - Caelora has Issues!</span></h2>
        <p><span>Refreshed summary without a recording link.</span></p>
      `,
    })));

    await expect(fetchSessionSummariesForCampaign(campaign)).resolves.toEqual([
      expect.objectContaining({
        title: "Session 28 - Caelora has Issues!",
        summary: "Refreshed summary without a recording link.",
        audioLinks: campaign.sessionSummaries?.[0]?.audioLinks,
      }),
    ]);
  });
});

describe("Campaign Tracking document", () => {
  it("parses campaign names, statuses, and canonical DM names", () => {
    const entries = parseCampaignTrackingText(`
      Campaign List
      Campaigns
      Name
      Status
      DM

      Dungeons III - kNight Watch
      Active
      Lesely Poole

      Storm King's Thunder
      Complete
      Chris Glynn
    `);

    expect(entries).toEqual([
      { name: "Dungeons III - kNight Watch", status: "Active", dm: "Lesley Poole" },
      { name: "Storm King's Thunder", status: "Completed", dm: "Chris Glynn" },
    ]);
  });

  it("keeps active doc campaigns and removes campaigns no longer active", () => {
    const campaigns: PortalCampaign[] = [
      {
        id: "dungeons-iii",
        name: "Dungeons III",
        aliases: ["Dungeons III - kNight Watch"],
        dm: "Lesley Poole",
        schedule: "Mondays",
        description: "",

      },
      {
        id: "old-campaign",
        name: "Old Campaign",
        dm: "Chip Poole",
        schedule: "Monthly",
        description: "",

      },
    ];

    expect(applyCampaignTrackingToActiveCampaigns(campaigns, [
      { name: "Dungeons III - kNight Watch", status: "Active", dm: "Lesley Poole" },
      { name: "Old Campaign", status: "Completed", dm: "Chip Poole" },
    ])).toEqual([
      expect.objectContaining({
        id: "dungeons-iii",
        name: "Dungeons III - kNight Watch",
      }),
    ]);
  });
});
