import "server-only";

import { analyticsVisitorToken, audienceSessions, analyticsPeriod, type AnalyticsAudience } from "@/lib/analyticsFilters";
import { createHash } from "crypto";
import { classifyUserAgent } from "@/lib/botDetection";
import { getDb } from "@/lib/db";
import { pruneExpired } from "@/lib/retention";
import { classifySitePurpose, type UsagePurpose } from "@/lib/usagePurpose";

// The dashboard only ever looks back over a bounded window, so rows past this
// age are dead weight on every /admin/analytics query.
const RETENTION_DAYS = 90;

const SELF_EMAIL = "larry.m.mchale@gmail.com";
const KNOWN_VISITOR_IDENTITIES = new Map<string, { email: string; name: string }>([
  ["a016fca43f790a8dd13b89acc6f02f4f6ea0ff0d75306c4018368143dc83da83", { email: SELF_EMAIL, name: "Larry McHale" }],
  ["13439a50678cee3d6aa656d5ca9e73bb96d8c2271e104016adfb0a2dab22e457", { email: SELF_EMAIL, name: "Internal testing" }],
  ["1b10c42d40ec5e73c5db1b5cd733669b010a2eb3c0bccb8a55cc70ed95bd0674", { email: SELF_EMAIL, name: "Internal testing" }],
  ["5991d2b167bec013cb028f2b2ee1b2126d7c68ec248f71a16c917a234c82e9ed", { email: SELF_EMAIL, name: "Internal testing" }],
  ["9e8b4eafc0e736bde5670250ce03978200d9230d47916715c4672022de8bec09", { email: SELF_EMAIL, name: "Internal testing" }],
]);

export const ANALYTICS_EVENT_TYPES = [
  "page_view",
  "page_engagement",
  "content_view",
  "content_open",
  "media_play",
  "media_progress",
  "media_complete",
  "internal_click",
  "outbound_click",
  "search_query",
  "search_result_click",
  "search_no_results",
  "scroll_depth",
  "page_exit",
  "page_load",
  "client_error",
  "heartbeat",
] as const;

export type AnalyticsEventType = (typeof ANALYTICS_EVENT_TYPES)[number];

export interface UsageEventInput {
  eventType: AnalyticsEventType;
  path: string;
  contentType?: string;
  contentId?: string;
  contentLabel?: string;
  durationSeconds?: number;
}

export interface AnalyticsDashboardData {
  days: number;
  summary: {
    pageViews: number;
    uniqueVisitors: number;
    visits: number;
    engagedMinutes: number;
    mediaPlays: number;
    clicks: number;
    actionClicks: number;
    searches: number;
    exits: number;
    slowLoads: number;
    clientErrors: number;
    activeNow: number;
  };
  daily: Array<{
    date: string;
    pageViews: number;
    visitors: number;
    engagedSeconds: number;
    mediaPlays: number;
  }>;
  topPages: Array<{
    path: string;
    pageViews: number;
    visitors: number;
    engagedSeconds: number;
  }>;
  topContent: Array<{
    label: string;
    type: string;
    views: number;
  }>;
  topMedia: Array<{
    label: string;
    mediaId: string;
    plays: number;
    progress25: number;
    progress50: number;
    progress75: number;
    completions: number;
  }>;
  topClicks: Array<{
    label: string;
    href: string;
    type: string;
    clicks: number;
  }>;
  clickTypes: Array<{
    type: string;
    clicks: number;
  }>;
  searchTerms: Array<{
    query: string;
    searches: number;
    resultClicks: number;
  }>;
  searchGaps: Array<{
    query: string;
    searches: number;
    resultClicks: number;
    noResults: number;
  }>;
  searchResultChoices: Array<{
    query: string;
    href: string;
    clicks: number;
  }>;
  zeroResultSearches: Array<{
    query: string;
    searches: number;
  }>;
  campaignEngagement: Array<{
    campaign: string;
    pageViews: number;
    visitors: number;
    engagedSeconds: number;
    sessionOpens: number;
    mediaPlays: number;
  }>;
  sessionEngagement: Array<{
    label: string;
    opens: number;
    mediaPlays: number;
  }>;
  performanceIssues: Array<{
    path: string;
    events: number;
    averageMs: number;
    worstMs: number;
  }>;
  clientErrors: Array<{
    label: string;
    path: string;
    count: number;
  }>;
  visitorSegments: Array<{
    segment: string;
    visitors: number;
    sessions: number;
    pageViews: number;
    engagedSeconds: number;
  }>;
  pageDepth: Array<{
    path: string;
    pageLabel: string;
    visitors: number;
    maxDepth: number;
    depthEvents: number;
  }>;
  exitPages: Array<{
    path: string;
    exits: number;
    engagedSeconds: number;
  }>;
  journeyPaths: Array<{
    fromPath: string;
    toPath: string;
    transitions: number;
  }>;
  devices: Array<{ label: string; value: number }>;
  /** Cloudflare's cf-ipcountry per session, never the raw IP. "Unknown" covers
   *  sessions recorded before this existed or that didn't arrive via Cloudflare. */
  countries: Array<{ label: string; value: number }>;
  referrers: Array<{ label: string; value: number }>;
  recentVisitors: Array<{
    lastSeenAt: string;
    entryPath: string;
    lastPath: string;
    deviceType: string;
    pageViews: number;
    engagedSeconds: number;
    visitorLabel: string;
    visitorName: string | null;
    visitorEmail: string | null;
    firstTimeVisitor: boolean;
    acquisitionSource: string;
    acquisitionCampaign: string | null;
    country: string;
    /** From the User-Agent at first beacon: Person, Search engine, Link preview or Bot. */
    client: string;
  }>;
  people: Array<{
    visitorKey: string;
    visitorToken: string;
    name: string;
    email: string | null;
    signedIn: boolean;
    sessions: number;
    pageViews: number;
    engagedSeconds: number;
    lastSeenAt: string;
    pagesViewed: number;
    topPage: string;
    firstTimeVisitor: boolean;
    deviceType: string;
    deviceMix: string[];
  }>;
  memberPageActivity: Array<{
    visitorKey: string;
    visitorToken: string;
    name: string;
    email: string | null;
    signedIn: boolean;
    path: string;
    pageLabel: string;
    pageViews: number;
    engagedSeconds: number;
    firstViewedAt: string;
    lastViewedAt: string;
  }>;
  pageAudiences: Array<{
    path: string;
    pageLabel: string;
    pageViews: number;
    people: number;
    visitorNames: string[];
    lastViewedAt: string;
  }>;
  activeVisitors: Array<{
    visitor: string;
    currentPath: string;
    deviceType: string;
    lastSeenAt: string;
    pageViews: number;
    firstTimeVisitor: boolean;
  }>;
  mapActivity: {
    pageViews: number;
    visitors: number;
    engagedSeconds: number;
    topLocations: Array<{ label: string; kind: string; clicks: number }>;
  };
  syncJobs: Array<{
    id: string;
    label: string;
    status: string | null;
    lastStartedAt: string | null;
    lastFinishedAt: string | null;
    nextRunAt: string | null;
    durationMs: number | null;
  }>;
  recentSyncRuns: Array<{
    id: number;
    label: string;
    startedAt: string;
    status: string;
    durationMs: number | null;
    message: string | null;
  }>;
}

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/g, " ").trim().slice(0, maxLength);
  return cleaned || undefined;
}

export function cleanAnalyticsPath(value: unknown): string | undefined {
  const path = cleanText(value, 240);
  if (!path || !path.startsWith("/") || path.startsWith("/admin") || path.startsWith("/api")) {
    return undefined;
  }
  return path.split("?")[0].split("#")[0];
}

export function normalizeUsageEvent(value: unknown): UsageEventInput | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (!ANALYTICS_EVENT_TYPES.includes(candidate.eventType as AnalyticsEventType)) return null;
  const path = cleanAnalyticsPath(candidate.path);
  if (!path) return null;
  const durationMax = candidate.eventType === "page_load" ? 600_000 : 3_600;
  return {
    eventType: candidate.eventType as AnalyticsEventType,
    path,
    contentType: cleanText(candidate.contentType, 40),
    contentId: cleanText(candidate.contentId, 300),
    contentLabel: cleanText(candidate.contentLabel, 160),
    durationSeconds: Math.min(durationMax, Math.max(0, Math.round(Number(candidate.durationSeconds) || 0))),
  };
}

export function anonymizeSessionId(rawId: string): string {
  const secret = process.env.ANALYTICS_HASH_SECRET
    ?? process.env.ADMIN_SESSION_SECRET
    ?? "suwanee-gamers-local-analytics";
  return createHash("sha256").update(`${secret}:${rawId}`).digest("hex");
}

const BOT_KIND_LABELS: Record<string, string> = {
  search_engine: "Search engine",
  link_preview: "Link preview",
  bot: "Bot",
};

function safeReferrerHost(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const hostname = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    return hostname || null;
  } catch {
    return null;
  }
}

// The only site pages a signed-out visitor can actually render (mirrors the
// page entries of PUBLIC_PATHS in proxy.ts). Every other page is members-only:
// the proxy redirects an unauthenticated browser to /signin before the page
// loads, so a beacon reporting a *view* of one of those paths could only have
// come from a signed-in browser.
const PUBLIC_PAGE_PATHS = new Set(["/signin", "/platform", "/terms-of-use", "/privacy-policy"]);

function isGatedPagePath(path: string | undefined): boolean {
  return Boolean(path) && !path!.startsWith("/api/") && !PUBLIC_PAGE_PATHS.has(path!);
}

export function isSuppressedAnalyticsIdentity(identity?: { email?: string }): boolean {
  return identity?.email?.trim().toLowerCase() === SELF_EMAIL;
}

export function recordUsageEvents(input: {
  rawSessionId: string;
  rawVisitorId?: string;
  events: UsageEventInput[];
  referrer?: string;
  acquisition?: {
    landingPath?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
  };
  userAgent?: string;
  identity?: { email?: string; name?: string };
  /** Cloudflare's cf-ipcountry header (ISO 3166-1 alpha-2), never the raw IP. */
  country?: string;
}): void {
  const db = getDb();
  const sessionId = anonymizeSessionId(input.rawSessionId);
  const visitorId = input.rawVisitorId ? anonymizeSessionId(input.rawVisitorId) : sessionId;
  const now = new Date().toISOString();
  const internalIdentity = KNOWN_VISITOR_IDENTITIES.get(visitorId) ?? null;
  const referrerHost = safeReferrerHost(input.referrer);

  // Our own work on the site — known testing/dev browsers (including
  // Larry's own device hash) and anything referred from localhost/127.0.0.1
  // — is never written to analytics at all, not recorded then filtered at
  // query time. Recording and excluding it produced ~6,200 events from four
  // testing identities before this existed.
  if (
    isSuppressedAnalyticsIdentity(input.identity)
    || internalIdentity?.name
    || referrerHost === "localhost"
    || referrerHost === "127.0.0.1"
  ) return;

  const knownIdentity = input.identity || internalIdentity
    ? null
    : db.prepare(`
        SELECT visitor_email, visitor_name
        FROM analytics_sessions
        WHERE visitor_id = ? AND visitor_email IS NOT NULL
        ORDER BY last_seen_at DESC
        LIMIT 1
      `).get(visitorId) as { visitor_email: string; visitor_name: string | null } | undefined;
  const visitorEmail = cleanText(input.identity?.email ?? internalIdentity?.email ?? knownIdentity?.visitor_email, 200) ?? null;
  const visitorName = cleanText(input.identity?.name ?? internalIdentity?.name ?? knownIdentity?.visitor_name, 120) ?? null;

  // A beacon that resolved no identity yet reports views of members-only pages
  // is a contradiction: the proxy would have bounced an unauthenticated browser
  // to /signin before those pages rendered. The identity was lost in transit
  // (e.g. a session cookie that momentarily failed to decrypt during a deploy),
  // not genuinely absent. Recording it anyway would mint a phantom
  // "Unidentified visitor" that no later beacon can backfill if this session id
  // never returns. Drop it instead of polluting the analytics with a ghost.
  if (!visitorEmail && input.events.every((event) => isGatedPagePath(event.path))) {
    return;
  }

  const ua = input.userAgent ?? "";
  const deviceType = /ipad|tablet/i.test(ua)
    ? "tablet"
    : /mobile|iphone|android/i.test(ua)
      ? "mobile"
      : "desktop";
  // A signed-in member is a person whatever their UA says; otherwise keep only
  // the verdict, not the UA itself.
  const botKind = visitorEmail ? null : classifyUserAgent(ua);
  const entryPath = input.events[0]?.path ?? "/";
  const acquisitionPath = cleanText(input.acquisition?.landingPath, 500);
  const utmSource = cleanText(input.acquisition?.utmSource, 100);
  const utmMedium = cleanText(input.acquisition?.utmMedium, 100);
  const utmCampaign = cleanText(input.acquisition?.utmCampaign, 160);
  // A two-letter ISO country code or nothing — never trust this header beyond
  // that shape, since it rides in on a request we don't otherwise validate.
  const country = /^[A-Z]{2}$/.test(input.country ?? "") ? input.country : null;

  const insertSession = db.prepare(`
    INSERT INTO analytics_sessions
      (session_id, first_seen_at, last_seen_at, entry_path, last_path, referrer_host, device_type, visitor_id, visitor_email, visitor_name, acquisition_path, utm_source, utm_medium, utm_campaign, country, bot_kind)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO NOTHING
  `);
  const updateIdentity = db.prepare(`
    UPDATE analytics_sessions
    SET visitor_id = ?,
        visitor_email = COALESCE(?, visitor_email),
        visitor_name = COALESCE(?, visitor_name)
    WHERE session_id = ?
  `);
  const backfillVisitorIdentity = db.prepare(`
    UPDATE analytics_sessions
    SET visitor_email = ?, visitor_name = COALESCE(?, visitor_name)
    WHERE visitor_id = ? AND visitor_email IS NULL
  `);
  const updateSession = db.prepare(`
    UPDATE analytics_sessions
    SET last_seen_at = ?,
        last_path = ?,
        page_views = page_views + ?,
        engaged_seconds = engaged_seconds + ?
    WHERE session_id = ?
  `);
  const insertEvent = db.prepare(`
    INSERT INTO analytics_events
      (session_id, event_type, path, content_type, content_id, content_label, duration_seconds, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPurposeSignal = db.prepare(`
    INSERT OR IGNORE INTO analytics_purpose_signals
      (session_id, source, source_id, purpose, signal_type, confidence, path, created_at)
    VALUES (?, 'site_event', ?, ?, ?, ?, ?, ?)
  `);

  db.transaction(() => {
    insertSession.run(sessionId, now, now, acquisitionPath ?? entryPath, entryPath, referrerHost, deviceType, visitorId, visitorEmail, visitorName, acquisitionPath, utmSource, utmMedium, utmCampaign, country, botKind);
    // Backfill identity on sessions that started before sign-in resolved.
    updateIdentity.run(visitorId, visitorEmail, visitorName, sessionId);
    if (visitorEmail) {
      backfillVisitorIdentity.run(visitorEmail, visitorName, visitorId);
    }
    for (const event of input.events) {
      if (event.eventType !== "heartbeat") {
        const inserted = insertEvent.run(
          sessionId,
          event.eventType,
          event.path,
          event.contentType ?? null,
          event.contentId ?? null,
          event.contentLabel ?? null,
          event.durationSeconds ?? 0,
          now,
        );
        const signal = classifySitePurpose(event);
        if (signal) {
          insertPurposeSignal.run(
            sessionId,
            Number(inserted.lastInsertRowid),
            signal.purpose,
            signal.signalType,
            signal.confidence,
            event.path,
            now,
          );
        }
      }
    }
    updateSession.run(
      now,
      input.events.at(-1)?.path ?? entryPath,
      input.events.filter((event) => event.eventType === "page_view").length,
      input.events
        .filter((event) => event.eventType === "page_engagement")
        .reduce((total, event) => total + (event.durationSeconds ?? 0), 0),
      sessionId,
    );
  })();

  // Outside the transaction: a slow housekeeping delete should not hold the
  // write lock that the ingest above needs. Sessions go first so their events
  // leave via ON DELETE CASCADE; the events pass then catches any stragglers
  // whose session is still active.
  pruneExpired([
    { table: "analytics_sessions", column: "last_seen_at", days: RETENTION_DAYS },
    { table: "analytics_events", column: "created_at", days: RETENTION_DAYS },
    { table: "analytics_purpose_signals", column: "created_at", days: RETENTION_DAYS },
  ]);
}

export interface SignedInMemberActivity {
  /** Display name (falls back to email if a name was never captured). */
  name: string;
  email: string;
  /** ISO timestamp of this member's most recent activity in the window. */
  lastSeenAt: string;
  /** True when the member has been active in the last two minutes. */
  activeNow: boolean;
  sessions: number;
  pageViews: number;
  engagedMinutes: number;
  /** The paths they viewed most, most-visited first (up to five). */
  topPages: string[];
}

export interface SignedInMemberUsage {
  days: number;
  /** How many distinct signed-in members were active in the window. */
  memberCount: number;
  /** Members active in the last two minutes. */
  activeNow: number;
  /** Per-member activity, most-recently-active first. */
  members: SignedInMemberActivity[];
}

/**
 * Who has been USING the site (signed-in members only) and what pages they have
 * been on, over the last `days`. This is the sign-in / usage view — deliberately
 * NOT the security log. Only sessions carrying a resolved Google identity
 * (visitor_email) are included, so anonymous/unidentified visitors are excluded.
 */
export function getSignedInMemberActivity(days: number, limit = 12): SignedInMemberUsage {
  const db = getDb();
  const safeDays = [1, 7, 30, 90].includes(days) ? days : 7;
  const since = new Date(Date.now() - (safeDays - 1) * 86_400_000);
  since.setHours(0, 0, 0, 0);
  const sinceIso = since.toISOString();
  const activeThreshold = new Date(Date.now() - 2 * 60_000).toISOString();

  const rows = db.prepare(`
    SELECT
      s.visitor_email AS email,
      COALESCE(MAX(s.visitor_name), s.visitor_email) AS name,
      COUNT(DISTINCT s.session_id) AS sessions,
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) AS engaged_seconds,
      MAX(e.created_at) AS last_seen_at
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ?
      AND s.visitor_email IS NOT NULL
    GROUP BY s.visitor_email
    ORDER BY last_seen_at DESC
    LIMIT ?
  `).all(sinceIso, limit) as Array<{
    email: string;
    name: string;
    sessions: number;
    page_views: number;
    engaged_seconds: number;
    last_seen_at: string;
  }>;

  const topPagesStmt = db.prepare(`
    SELECT e.path AS path, COUNT(*) AS views
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ?
      AND s.visitor_email = ?
      AND e.event_type = 'page_view'
    GROUP BY e.path
    ORDER BY views DESC, e.path
    LIMIT 5
  `);

  const members: SignedInMemberActivity[] = rows.map((row) => ({
    name: row.name,
    email: row.email,
    lastSeenAt: row.last_seen_at,
    activeNow: row.last_seen_at >= activeThreshold,
    sessions: row.sessions,
    pageViews: row.page_views ?? 0,
    engagedMinutes: Math.round((row.engaged_seconds ?? 0) / 60),
    topPages: (topPagesStmt.all(sinceIso, row.email) as Array<{ path: string }>).map((page) => page.path),
  }));

  return {
    days: safeDays,
    memberCount: members.length,
    activeNow: members.filter((member) => member.activeNow).length,
    members,
  };
}

function acquisitionLabel(row: { utm_source: string | null; utm_medium: string | null; referrer_host: string | null }): string {
  if (row.utm_source) return [row.utm_source, row.utm_medium].filter(Boolean).join(" / ");
  if (!row.referrer_host) return "Unknown / direct";
  if (row.referrer_host === "accounts.google.com") return "Google sign-in (legacy)";
  return row.referrer_host;
}

export interface VisitorGrowthSummary {
  days: number;
  newVisitorCount: number;
  newVisitorNames: string[];
  extraNewVisitorCount: number;
  acquisitionBreakdown: Array<{ source: string; count: number }>;
  topPageAmongNewVisitors: string | null;
}

/**
 * Plain-English "who's new and how did they get here" digest, distilled from
 * the same session/event tables the full dashboard reads. Distinct from
 * `getAnalyticsDashboardData`'s `recentVisitors`/`people` lists, which are
 * capped for table display and not scoped to "joined in this window."
 */
export function getVisitorGrowthSummary(days: number, audience: AnalyticsAudience = "all"): VisitorGrowthSummary {
  const db = getDb();
  const { days: safeDays, sinceIso } = analyticsPeriod(days);

  const newVisitorRows = db.prepare(`
    WITH first_sessions AS (
      SELECT
        COALESCE(visitor_email, visitor_id, session_id) AS visitor_key,
        MIN(first_seen_at) AS joined_at
      FROM analytics_sessions
      GROUP BY visitor_key
    )
    SELECT
      f.visitor_key AS visitor_key,
      f.joined_at AS joined_at,
      COALESCE(s.visitor_name, s.visitor_email) AS name,
      s.utm_source,
      s.utm_medium,
      s.referrer_host
    FROM first_sessions f
    JOIN analytics_sessions s
      ON COALESCE(s.visitor_email, s.visitor_id, s.session_id) = f.visitor_key
      AND s.first_seen_at = f.joined_at
    WHERE s.session_id IN (${audienceSessions(audience)}) AND f.joined_at >= ? AND f.joined_at = (SELECT MIN(joined_at) FROM first_sessions WHERE visitor_key = f.visitor_key)
    GROUP BY f.visitor_key
    ORDER BY f.joined_at
  `).all(sinceIso) as Array<{
    visitor_key: string;
    joined_at: string;
    name: string | null;
    utm_source: string | null;
    utm_medium: string | null;
    referrer_host: string | null;
  }>;

  const newVisitorKeys = newVisitorRows.map((row) => row.visitor_key);
  const names = newVisitorRows
    .map((row) => row.name)
    .filter((name): name is string => Boolean(name));

  const acquisitionCounts = new Map<string, number>();
  for (const row of newVisitorRows) {
    const label = acquisitionLabel(row);
    acquisitionCounts.set(label, (acquisitionCounts.get(label) ?? 0) + 1);
  }
  const acquisitionBreakdown = Array.from(acquisitionCounts, ([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count);

  let topPageAmongNewVisitors: string | null = null;
  if (newVisitorKeys.length > 0) {
    const placeholders = newVisitorKeys.map(() => "?").join(", ");
    const topPageRow = db.prepare(`
      SELECT e.path AS path, COUNT(*) AS views
      FROM analytics_events AS e
      JOIN analytics_sessions AS s ON s.session_id = e.session_id
      WHERE e.event_type = 'page_view'
        AND e.created_at >= ?
        AND COALESCE(s.visitor_email, s.visitor_id, s.session_id) IN (${placeholders})
      GROUP BY e.path
      ORDER BY views DESC
      LIMIT 1
    `).get(sinceIso, ...newVisitorKeys) as { path: string; views: number } | undefined;
    topPageAmongNewVisitors = topPageRow?.path ?? null;
  }

  return {
    days: safeDays,
    newVisitorCount: newVisitorRows.length,
    newVisitorNames: names.slice(0, 5),
    extraNewVisitorCount: Math.max(0, names.length - 5),
    acquisitionBreakdown,
    topPageAmongNewVisitors,
  };
}

export function getUsagePurposeMetrics(days: number, audience: AnalyticsAudience = "all"): Array<{
  purpose: UsagePurpose;
  signals: number;
  visits: number;
  averageConfidence: number;
}> {
  const safeDays = [7, 30, 90].includes(days) ? days : 30;
  const since = new Date(Date.now() - (safeDays - 1) * 86_400_000);
  since.setHours(0, 0, 0, 0);
  return getDb().prepare(`
    SELECT purpose,
      COUNT(*) AS signals,
      COUNT(DISTINCT session_id) AS visits,
      ROUND(AVG(confidence)) AS averageConfidence
    FROM analytics_purpose_signals
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
    GROUP BY purpose
    ORDER BY visits DESC, signals DESC
  `).all(since.toISOString()) as Array<{
    purpose: UsagePurpose;
    signals: number;
    visits: number;
    averageConfidence: number;
  }>;
}

export function getAnalyticsDashboardData(days: number, audience: AnalyticsAudience = "all", fullReports = false): AnalyticsDashboardData {
  const db = getDb();
  const applyKnownIdentity = db.prepare(`
    UPDATE analytics_sessions
    SET visitor_id = COALESCE(visitor_id, ?), visitor_email = ?, visitor_name = ?
    WHERE visitor_id = ? OR (visitor_id IS NULL AND session_id = ?)
  `);
  db.transaction(() => {
    for (const [visitorId, identity] of KNOWN_VISITOR_IDENTITIES) {
      applyKnownIdentity.run(visitorId, identity.email, identity.name, visitorId, visitorId);
    }
  })();
  const { days: safeDays, since, sinceIso } = analyticsPeriod(days);

  const summary = db.prepare(`
    SELECT
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      COUNT(DISTINCT e.session_id) AS visits,
      COUNT(DISTINCT COALESCE(s.visitor_email, s.visitor_id, e.session_id)) AS visitors,
      SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) AS engaged_seconds,
      SUM(CASE WHEN e.event_type = 'media_play' THEN 1 ELSE 0 END) AS media_plays,
      SUM(CASE WHEN e.event_type IN ('internal_click', 'outbound_click', 'search_result_click') THEN 1 ELSE 0 END) AS clicks,
      SUM(CASE WHEN e.event_type IN ('internal_click', 'outbound_click', 'search_result_click') AND COALESCE(e.content_type, '') NOT IN ('nav', 'footer', 'utility') THEN 1 ELSE 0 END) AS action_clicks,
      SUM(CASE WHEN e.event_type IN ('search_query', 'search_no_results') THEN 1 ELSE 0 END) AS searches,
      SUM(CASE WHEN e.event_type = 'page_exit' THEN 1 ELSE 0 END) AS exits,
      SUM(CASE WHEN e.event_type = 'page_load' AND e.duration_seconds >= 3000 THEN 1 ELSE 0 END) AS slow_loads,
      SUM(CASE WHEN e.event_type = 'client_error' THEN 1 ELSE 0 END) AS client_errors
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
  `).get(sinceIso) as {
    page_views: number | null;
    visits: number | null;
    visitors: number | null;
    engaged_seconds: number | null;
    media_plays: number | null;
    clicks: number | null;
    action_clicks: number | null;
    searches: number | null;
    exits: number | null;
    slow_loads: number | null;
    client_errors: number | null;
  };

  const activeThreshold = new Date(Date.now() - 2 * 60_000).toISOString();
  const activeNow = (db.prepare(`
    SELECT COUNT(DISTINCT COALESCE(visitor_email, visitor_id, session_id)) AS count
    FROM analytics_sessions
    WHERE last_seen_at >= ? AND session_id IN (${audienceSessions(audience)})
  `).get(activeThreshold) as { count: number }).count;

  const dailyRows = db.prepare(`
    SELECT
      date(created_at, 'localtime') AS date,
      SUM(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      COUNT(DISTINCT COALESCE(s.visitor_email, s.visitor_id, e.session_id)) AS visitors,
      SUM(CASE WHEN event_type = 'page_engagement' THEN duration_seconds ELSE 0 END) AS engaged_seconds,
      SUM(CASE WHEN event_type = 'media_play' THEN 1 ELSE 0 END) AS media_plays
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
    GROUP BY date(e.created_at, 'localtime')
    ORDER BY date
  `).all(sinceIso) as Array<{
    date: string;
    page_views: number;
    visitors: number;
    engaged_seconds: number;
    media_plays: number;
  }>;
  const dailyMap = new Map(dailyRows.map((row) => [row.date, row]));
  const daily = Array.from({ length: safeDays }, (_, index) => {
    const date = new Date(since);
    date.setDate(date.getDate() + index);
    const key = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    const row = dailyMap.get(key);
    return {
      date: key,
      pageViews: row?.page_views ?? 0,
      visitors: row?.visitors ?? 0,
      engagedSeconds: row?.engaged_seconds ?? 0,
      mediaPlays: row?.media_plays ?? 0,
    };
  });

  const topPages = (db.prepare(`
    SELECT
      e.path,
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      COUNT(DISTINCT COALESCE(s.visitor_email, s.visitor_id, e.session_id)) AS visitors,
      SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) AS engaged_seconds
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
    GROUP BY e.path
    HAVING SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) > 0 OR SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) > 0
    ORDER BY page_views DESC, engaged_seconds DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    path: string;
    page_views: number;
    visitors: number;
    engaged_seconds: number;
  }>).map((row) => ({
    path: row.path,
    pageViews: row.page_views,
    visitors: row.visitors,
    engagedSeconds: row.engaged_seconds,
  }));

  const topContent = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, path) AS label,
      COALESCE(content_type, 'content') AS type,
      COUNT(*) AS views
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type IN ('content_view', 'content_open')
    GROUP BY label, type
    ORDER BY views DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{ label: string; type: string; views: number }>);

  const topMedia = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, 'Untitled media') AS label,
      COALESCE(content_id, '') AS media_id,
      SUM(CASE WHEN event_type = 'media_play' THEN 1 ELSE 0 END) AS plays,
      SUM(CASE WHEN event_type = 'media_progress' AND duration_seconds >= 25 THEN 1 ELSE 0 END) AS progress_25,
      SUM(CASE WHEN event_type = 'media_progress' AND duration_seconds >= 50 THEN 1 ELSE 0 END) AS progress_50,
      SUM(CASE WHEN event_type = 'media_progress' AND duration_seconds >= 75 THEN 1 ELSE 0 END) AS progress_75,
      SUM(CASE WHEN event_type = 'media_complete' THEN 1 ELSE 0 END) AS completions
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type IN ('media_play', 'media_progress', 'media_complete')
    GROUP BY label, media_id
    ORDER BY plays DESC, completions DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    label: string;
    media_id: string;
    plays: number;
    progress_25: number;
    progress_50: number;
    progress_75: number;
    completions: number;
  }>).map((row) => ({
    label: row.label,
    mediaId: row.media_id,
    plays: row.plays,
    progress25: row.progress_25,
    progress50: row.progress_50,
    progress75: row.progress_75,
    completions: row.completions,
  }));

  const topClicks = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, path) AS label,
      COALESCE(content_id, path) AS href,
      COALESCE(NULLIF(content_type, ''), CASE WHEN event_type = 'outbound_click' THEN 'outbound' ELSE 'content' END) AS type,
      COUNT(*) AS clicks
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type IN ('internal_click', 'outbound_click', 'search_result_click')
      AND COALESCE(content_type, '') NOT IN ('nav', 'footer', 'utility')
    GROUP BY label, href, type
    ORDER BY clicks DESC, label
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    label: string;
    href: string;
    type: string;
    clicks: number;
  }>);

  const clickTypes = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_type, ''), CASE WHEN event_type = 'outbound_click' THEN 'outbound' ELSE 'content' END) AS type,
      COUNT(*) AS clicks
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type IN ('internal_click', 'outbound_click', 'search_result_click')
    GROUP BY type
    ORDER BY clicks DESC, type
  `).all(sinceIso) as Array<{ type: string; clicks: number }>);

  const searchTerms = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, 'Unknown search') AS query,
      SUM(CASE WHEN event_type IN ('search_query', 'search_no_results') THEN 1 ELSE 0 END) AS searches,
      SUM(CASE WHEN event_type = 'search_result_click' THEN 1 ELSE 0 END) AS result_clicks
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type IN ('search_query', 'search_no_results', 'search_result_click')
    GROUP BY query
    HAVING searches > 0 OR result_clicks > 0
    ORDER BY searches DESC, result_clicks DESC, query
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    query: string;
    searches: number;
    result_clicks: number;
  }>).map((row) => ({
    query: row.query,
    searches: row.searches,
    resultClicks: row.result_clicks,
  }));

  const zeroResultSearches = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, 'Unknown search') AS query,
      COUNT(*) AS searches
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type = 'search_no_results'
    GROUP BY query
    ORDER BY searches DESC, query
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{ query: string; searches: number }>);

  const searchGaps = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, 'Unknown search') AS query,
      SUM(CASE WHEN event_type IN ('search_query', 'search_no_results') THEN 1 ELSE 0 END) AS searches,
      SUM(CASE WHEN event_type = 'search_result_click' THEN 1 ELSE 0 END) AS result_clicks,
      SUM(CASE WHEN event_type = 'search_no_results' THEN 1 ELSE 0 END) AS no_results
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type IN ('search_query', 'search_no_results', 'search_result_click')
    GROUP BY query
    HAVING no_results > 0 OR result_clicks = 0
    ORDER BY no_results DESC, searches DESC, query
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    query: string;
    searches: number;
    result_clicks: number;
    no_results: number;
  }>).map((row) => ({
    query: row.query,
    searches: row.searches,
    resultClicks: row.result_clicks,
    noResults: row.no_results,
  }));

  const searchResultChoices = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), 'Unknown search') AS query,
      COALESCE(content_id, '') AS href,
      COUNT(*) AS clicks
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type = 'search_result_click'
    GROUP BY query, href
    ORDER BY clicks DESC, query
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{ query: string; href: string; clicks: number }>);

  const pageDepth = (db.prepare(`
    SELECT
      e.path,
      COALESCE(MAX(CASE WHEN e.event_type = 'page_view' THEN NULLIF(e.content_label, '') END), e.path) AS page_label,
      COUNT(DISTINCT COALESCE(s.visitor_email, s.visitor_id, e.session_id)) AS visitors,
      MAX(CASE WHEN e.event_type = 'scroll_depth' THEN e.duration_seconds ELSE 0 END) AS max_depth,
      SUM(CASE WHEN e.event_type = 'scroll_depth' THEN 1 ELSE 0 END) AS depth_events
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
      AND e.event_type IN ('page_view', 'scroll_depth')
    GROUP BY e.path
    HAVING depth_events > 0
    ORDER BY max_depth DESC, visitors DESC, depth_events DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    path: string;
    page_label: string;
    visitors: number;
    max_depth: number;
    depth_events: number;
  }>).map((row) => ({
    path: row.path,
    pageLabel: row.page_label,
    visitors: row.visitors,
    maxDepth: row.max_depth,
    depthEvents: row.depth_events,
  }));

  const exitPages = (db.prepare(`
    SELECT
      e.path,
      COUNT(*) AS exits,
      SUM(e.duration_seconds) AS engaged_seconds
    FROM analytics_events AS e
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
      AND e.event_type = 'page_exit'
    GROUP BY e.path
    ORDER BY exits DESC, engaged_seconds DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    path: string;
    exits: number;
    engaged_seconds: number;
  }>).map((row) => ({
    path: row.path,
    exits: row.exits,
    engagedSeconds: row.engaged_seconds,
  }));

  const journeyPaths = (db.prepare(`
    WITH page_views AS (
      SELECT
        e.session_id,
        e.path,
        e.created_at,
        LEAD(e.path) OVER (PARTITION BY e.session_id ORDER BY e.created_at, e.id) AS next_path
      FROM analytics_events AS e
      WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
        AND e.event_type = 'page_view'
    )
    SELECT path AS from_path, next_path AS to_path, COUNT(*) AS transitions
    FROM page_views
    WHERE next_path IS NOT NULL
      AND next_path != path
    GROUP BY path, next_path
    ORDER BY transitions DESC, from_path, to_path
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    from_path: string;
    to_path: string;
    transitions: number;
  }>).map((row) => ({
    fromPath: row.from_path,
    toPath: row.to_path,
    transitions: row.transitions,
  }));

  const campaignEngagement = (db.prepare(`
    WITH campaign_events AS (
      SELECT
        CASE
          WHEN e.path LIKE '/campaigns/%/chronicle' THEN substr(
            e.path,
            length('/campaigns/') + 1,
            length(e.path) - length('/campaigns/') - length('/chronicle')
          )
          WHEN e.path LIKE '/campaigns/%' THEN substr(e.path, length('/campaigns/') + 1)
          WHEN e.content_type = 'session summary' AND instr(COALESCE(e.content_id, ''), ':') > 0
            THEN substr(e.content_id, 1, instr(e.content_id, ':') - 1)
          WHEN e.content_type = 'session recording' AND instr(COALESCE(e.content_label, ''), ' - ') > 0
            THEN lower(replace(substr(e.content_label, 1, instr(e.content_label, ' - ') - 1), ' ', '-'))
          ELSE NULL
        END AS campaign,
        e.event_type,
        e.duration_seconds,
        COALESCE(s.visitor_email, s.visitor_id, e.session_id) AS visitor_key
      FROM analytics_events AS e
      JOIN analytics_sessions AS s ON s.session_id = e.session_id
      WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
    )
    SELECT
      campaign,
      SUM(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      COUNT(DISTINCT visitor_key) AS visitors,
      SUM(CASE WHEN event_type = 'page_engagement' THEN duration_seconds ELSE 0 END) AS engaged_seconds,
      SUM(CASE WHEN event_type = 'content_open' THEN 1 ELSE 0 END) AS session_opens,
      SUM(CASE WHEN event_type = 'media_play' THEN 1 ELSE 0 END) AS media_plays
    FROM campaign_events
    WHERE campaign IS NOT NULL AND campaign != ''
    GROUP BY campaign
    ORDER BY page_views DESC, engaged_seconds DESC, session_opens DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    campaign: string;
    page_views: number;
    visitors: number;
    engaged_seconds: number;
    session_opens: number;
    media_plays: number;
  }>).map((row) => ({
    campaign: row.campaign,
    pageViews: row.page_views,
    visitors: row.visitors,
    engagedSeconds: row.engaged_seconds,
    sessionOpens: row.session_opens,
    mediaPlays: row.media_plays,
  }));

  const sessionEngagement = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, 'Untitled session') AS label,
      SUM(CASE WHEN event_type = 'content_open' THEN 1 ELSE 0 END) AS opens,
      SUM(CASE WHEN event_type = 'media_play' THEN 1 ELSE 0 END) AS media_plays
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND content_type IN ('session summary', 'session recording')
      AND event_type IN ('content_open', 'media_play')
    GROUP BY label
    ORDER BY opens DESC, media_plays DESC, label
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    label: string;
    opens: number;
    media_plays: number;
  }>).map((row) => ({
    label: row.label,
    opens: row.opens,
    mediaPlays: row.media_plays,
  }));

  const performanceIssues = (db.prepare(`
    SELECT
      path,
      COUNT(*) AS events,
      AVG(duration_seconds) AS average_ms,
      MAX(duration_seconds) AS worst_ms
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type = 'page_load'
      AND duration_seconds >= 3000
    GROUP BY path
    ORDER BY worst_ms DESC, events DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    path: string;
    events: number;
    average_ms: number;
    worst_ms: number;
  }>).map((row) => ({
    path: row.path,
    events: row.events,
    averageMs: Math.round(row.average_ms),
    worstMs: row.worst_ms,
  }));

  const clientErrors = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id, 'Client error') AS label,
      path,
      COUNT(*) AS count
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type = 'client_error'
    GROUP BY label, path
    ORDER BY count DESC, label
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    label: string;
    path: string;
    count: number;
  }>);

  const visitorSegments = (db.prepare(`
    SELECT
      CASE
        WHEN s.visitor_email = 'larry.m.mchale@gmail.com' THEN 'Self / admin'
        WHEN s.visitor_email IS NOT NULL THEN 'Signed-in members'
        ELSE 'Unidentified visitors'
      END AS segment,
      COUNT(DISTINCT COALESCE(s.visitor_email, s.visitor_id, s.session_id)) AS visitors,
      COUNT(DISTINCT s.session_id) AS sessions,
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) AS engaged_seconds
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
    GROUP BY segment
    ORDER BY page_views DESC, engaged_seconds DESC
  `).all(sinceIso) as Array<{
    segment: string;
    visitors: number;
    sessions: number;
    page_views: number;
    engaged_seconds: number;
  }>).map((row) => ({
    segment: row.segment,
    visitors: row.visitors,
    sessions: row.sessions,
    pageViews: row.page_views,
    engagedSeconds: row.engaged_seconds,
  }));

  const devices = (db.prepare(`
    SELECT device_type AS label, COUNT(*) AS value
    FROM analytics_sessions
    WHERE last_seen_at >= ? AND session_id IN (${audienceSessions(audience)})
    GROUP BY device_type
    ORDER BY value DESC
  `).all(sinceIso) as Array<{ label: string; value: number }>);

  // Only recorded for sessions since country capture was added; older rows
  // (and any request that didn't arrive through Cloudflare) show "Unknown".
  const countries = (db.prepare(`
    SELECT COALESCE(country, 'Unknown') AS label, COUNT(*) AS value
    FROM analytics_sessions
    WHERE last_seen_at >= ? AND session_id IN (${audienceSessions(audience)})
    GROUP BY label
    ORDER BY value DESC
  `).all(sinceIso) as Array<{ label: string; value: number }>);

  const sourceRows = db.prepare(`
    SELECT utm_source, utm_medium, referrer_host, COUNT(*) AS value
    FROM analytics_sessions
    WHERE last_seen_at >= ? AND session_id IN (${audienceSessions(audience)})
    GROUP BY utm_source, utm_medium, referrer_host
  `).all(sinceIso) as Array<{ utm_source: string | null; utm_medium: string | null; referrer_host: string | null; value: number }>;
  const sourceCounts = new Map<string, number>();
  for (const row of sourceRows) {
    const label = acquisitionLabel(row);
    sourceCounts.set(label, (sourceCounts.get(label) ?? 0) + row.value);
  }
  const referrers = Array.from(sourceCounts, ([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value).slice(0, fullReports ? undefined : 8);

  const recentVisitors = (db.prepare(`
    SELECT
      s.last_seen_at,
      s.entry_path,
      s.last_path,
      s.device_type,
      s.page_views,
      s.engaged_seconds,
      s.visitor_email,
      s.visitor_name,
      s.referrer_host,
      s.utm_source,
      s.utm_medium,
      s.utm_campaign,
      s.country,
      s.bot_kind,
      CASE WHEN (
        SELECT COUNT(*) FROM analytics_sessions AS lifetime
        WHERE COALESCE(lifetime.visitor_email, lifetime.visitor_id, lifetime.session_id)
          = COALESCE(s.visitor_email, s.visitor_id, s.session_id)
      ) = 1 THEN 1 ELSE 0 END AS first_time_visitor,
      COALESCE(
        s.visitor_name,
        s.visitor_email,
        'Unidentified visitor ' || UPPER(SUBSTR(COALESCE(s.visitor_id, s.session_id), 1, 6))
      ) AS visitor_label
    FROM analytics_sessions AS s
    WHERE s.last_seen_at >= ? AND s.session_id IN (${audienceSessions(audience)})
    ORDER BY s.last_seen_at DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    last_seen_at: string;
    entry_path: string;
    last_path: string;
    device_type: string;
    page_views: number;
    engaged_seconds: number;
    visitor_email: string | null;
    visitor_name: string | null;
    referrer_host: string | null;
    utm_source: string | null;
    utm_medium: string | null;
    utm_campaign: string | null;
    country: string | null;
    bot_kind: string | null;
    visitor_label: string;
    first_time_visitor: number;
  }>).map((row) => ({
    lastSeenAt: row.last_seen_at,
    entryPath: row.entry_path,
    lastPath: row.last_path,
    deviceType: row.device_type,
    pageViews: row.page_views,
    engagedSeconds: row.engaged_seconds,
    visitorLabel: row.visitor_label,
    visitorName: row.visitor_name,
    visitorEmail: row.visitor_email,
    firstTimeVisitor: row.first_time_visitor === 1,
    acquisitionSource: acquisitionLabel(row),
    acquisitionCampaign: row.utm_campaign,
    country: row.country ?? "Unknown",
    client: BOT_KIND_LABELS[row.bot_kind ?? ""] ?? "Person",
  }));

  const people = (db.prepare(`
    WITH lifetime AS (
      SELECT
        COALESCE(visitor_email, visitor_id, session_id) AS visitor_key,
        COUNT(*) AS lifetime_sessions
      FROM analytics_sessions
      GROUP BY COALESCE(visitor_email, visitor_id, session_id)
    )
    SELECT
      COALESCE(s.visitor_email, s.visitor_id, s.session_id) AS visitor_key,
      MAX(s.visitor_email) AS email,
      COALESCE(
        MAX(s.visitor_name),
        MAX(s.visitor_email),
        'Unidentified visitor ' || UPPER(SUBSTR(COALESCE(s.visitor_id, s.session_id), 1, 6))
      ) AS name,
      COUNT(DISTINCT s.session_id) AS sessions,
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) AS engaged_seconds,
      MAX(e.created_at) AS last_seen_at,
      MAX(lifetime.lifetime_sessions) AS lifetime_sessions
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    JOIN lifetime
      ON lifetime.visitor_key = COALESCE(s.visitor_email, s.visitor_id, s.session_id)
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
    GROUP BY COALESCE(s.visitor_email, s.visitor_id, s.session_id)
    ORDER BY last_seen_at DESC
    LIMIT ${fullReports ? -1 : 50}
  `).all(sinceIso) as Array<{
    visitor_key: string;
    email: string | null;
    name: string;
    sessions: number;
    page_views: number;
    engaged_seconds: number;
    last_seen_at: string;
    lifetime_sessions: number;
  }>).map((row) => ({
    visitorKey: row.visitor_key,
    visitorToken: analyticsVisitorToken(row.visitor_key),
    email: row.email,
    name: row.name,
    signedIn: row.email !== null,
    sessions: row.sessions,
    pageViews: row.page_views,
    engagedSeconds: row.engaged_seconds,
    lastSeenAt: row.last_seen_at,
    pagesViewed: 0,
    topPage: "",
    firstTimeVisitor: row.lifetime_sessions === 1,
    deviceType: "",
    deviceMix: [] as string[],
  }));

  const memberPageActivity = (db.prepare(`
    SELECT
      COALESCE(s.visitor_email, s.visitor_id, s.session_id) AS visitor_key,
      MAX(s.visitor_email) AS email,
      COALESCE(
        MAX(s.visitor_name),
        MAX(s.visitor_email),
        'Unidentified visitor ' || UPPER(SUBSTR(COALESCE(s.visitor_id, s.session_id), 1, 6))
      ) AS name,
      e.path,
      COALESCE(MAX(CASE WHEN e.event_type = 'page_view' THEN NULLIF(e.content_label, '') END), e.path) AS page_label,
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) AS engaged_seconds,
      MIN(e.created_at) AS first_viewed_at,
      MAX(e.created_at) AS last_viewed_at
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
      AND e.event_type IN ('page_view', 'page_engagement')
    GROUP BY COALESCE(s.visitor_email, s.visitor_id, s.session_id), e.path
    HAVING SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) > 0 OR SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) > 0
    ORDER BY last_viewed_at DESC
  `).all(sinceIso) as Array<{
    visitor_key: string;
    email: string | null;
    name: string;
    path: string;
    page_label: string;
    page_views: number;
    engaged_seconds: number;
    first_viewed_at: string;
    last_viewed_at: string;
  }>).map((row) => ({
    visitorKey: row.visitor_key,
    visitorToken: analyticsVisitorToken(row.visitor_key),
    name: row.name,
    email: row.email,
    signedIn: row.email !== null,
    path: row.path,
    pageLabel: row.page_label,
    pageViews: row.page_views,
    engagedSeconds: row.engaged_seconds,
    firstViewedAt: row.first_viewed_at,
    lastViewedAt: row.last_viewed_at,
  }));

  const activityByVisitor = new Map<string, typeof memberPageActivity>();
  for (const activity of memberPageActivity) {
    const rows = activityByVisitor.get(activity.visitorKey) ?? [];
    rows.push(activity);
    activityByVisitor.set(activity.visitorKey, rows);
  }
  for (const person of people) {
    const rows = activityByVisitor.get(person.visitorKey) ?? [];
    person.pagesViewed = rows.length;
    person.topPage = [...rows].sort((a, b) => b.pageViews - a.pageViews)[0]?.path ?? "";
  }

  // A visitor can carry the same device across many sessions, so this is not
  // rolled into the `people` GROUP BY above (it would multiply rows). Pulled
  // separately, most-recent session first, and reduced in JS: `deviceType` is
  // what they were last seen on, `deviceMix` is everything seen in the window.
  const deviceRows = (db.prepare(`
    SELECT
      COALESCE(visitor_email, visitor_id, session_id) AS visitor_key,
      device_type,
      last_seen_at
    FROM analytics_sessions
    WHERE last_seen_at >= ? AND session_id IN (${audienceSessions(audience)})
    ORDER BY last_seen_at DESC
  `).all(sinceIso) as Array<{ visitor_key: string; device_type: string; last_seen_at: string }>);
  const deviceMixByVisitor = new Map<string, string[]>();
  for (const row of deviceRows) {
    const mix = deviceMixByVisitor.get(row.visitor_key) ?? [];
    if (!mix.includes(row.device_type)) mix.push(row.device_type);
    deviceMixByVisitor.set(row.visitor_key, mix);
  }
  const latestDeviceByVisitor = new Map<string, string>();
  for (const row of deviceRows) {
    if (!latestDeviceByVisitor.has(row.visitor_key)) latestDeviceByVisitor.set(row.visitor_key, row.device_type);
  }
  for (const person of people) {
    person.deviceType = latestDeviceByVisitor.get(person.visitorKey) ?? "";
    person.deviceMix = deviceMixByVisitor.get(person.visitorKey) ?? [];
  }

  const pageAudiences = (db.prepare(`
    SELECT
      e.path,
      COALESCE(MAX(CASE WHEN e.event_type = 'page_view' THEN NULLIF(e.content_label, '') END), e.path) AS page_label,
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      COUNT(DISTINCT COALESCE(s.visitor_email, s.visitor_id, s.session_id)) AS people,
      JSON_GROUP_ARRAY(DISTINCT COALESCE(
        s.visitor_name,
        s.visitor_email,
        'Unidentified visitor ' || UPPER(SUBSTR(COALESCE(s.visitor_id, s.session_id), 1, 6))
      )) AS visitor_names,
      MAX(e.created_at) AS last_viewed_at
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)})
      AND e.event_type IN ('page_view', 'page_engagement')
    GROUP BY e.path
    HAVING SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) > 0 OR SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) > 0
    ORDER BY people DESC, page_views DESC
    LIMIT ${fullReports ? -1 : 50}
  `).all(sinceIso) as Array<{
    path: string;
    page_label: string;
    page_views: number;
    people: number;
    visitor_names: string | null;
    last_viewed_at: string;
  }>).map((row) => ({
    path: row.path,
    pageLabel: row.page_label,
    pageViews: row.page_views,
    people: row.people,
    visitorNames: row.visitor_names ? JSON.parse(row.visitor_names) as string[] : [],
    lastViewedAt: row.last_viewed_at,
  }));

  const activeVisitors = (db.prepare(`
    WITH lifetime AS (
      SELECT
        COALESCE(visitor_email, visitor_id, session_id) AS visitor_key,
        COUNT(*) AS lifetime_sessions
      FROM analytics_sessions
      GROUP BY COALESCE(visitor_email, visitor_id, session_id)
    )
    SELECT session_id, visitor_id, last_path, device_type, last_seen_at, page_views,
      visitor_name, visitor_email, lifetime_sessions
    FROM (
      SELECT
        s.session_id,
        s.visitor_id,
        s.last_path,
        s.device_type,
        s.last_seen_at,
        s.page_views,
        s.visitor_name,
        s.visitor_email,
        lifetime.lifetime_sessions,
        ROW_NUMBER() OVER (
          PARTITION BY COALESCE(s.visitor_email, s.visitor_id, s.session_id)
          ORDER BY s.last_seen_at DESC
        ) AS visitor_rank
      FROM analytics_sessions AS s
      JOIN lifetime
        ON lifetime.visitor_key = COALESCE(s.visitor_email, s.visitor_id, s.session_id)
      WHERE s.last_seen_at >= ? AND s.session_id IN (${audienceSessions(audience)})
    )
    WHERE visitor_rank = 1
    ORDER BY last_seen_at DESC
    LIMIT ${fullReports ? -1 : 20}
  `).all(activeThreshold) as Array<{
    session_id: string;
    visitor_id: string | null;
    last_path: string;
    device_type: string;
    last_seen_at: string;
    page_views: number;
    visitor_name: string | null;
    visitor_email: string | null;
    lifetime_sessions: number;
  }>).map((row) => ({
    visitor: row.visitor_name
      ?? row.visitor_email
      ?? `Unidentified visitor ${(row.visitor_id ?? row.session_id).slice(0, 6).toUpperCase()}`,
    currentPath: row.last_path,
    deviceType: row.device_type,
    lastSeenAt: row.last_seen_at,
    pageViews: row.page_views,
    firstTimeVisitor: row.lifetime_sessions === 1,
  }));

  const mapPageStats = db.prepare(`
    SELECT
      SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
      COUNT(DISTINCT COALESCE(s.visitor_email, s.visitor_id, e.session_id)) AS visitors,
      SUM(CASE WHEN e.event_type = 'page_engagement' THEN e.duration_seconds ELSE 0 END) AS engaged_seconds
    FROM analytics_events AS e
    JOIN analytics_sessions AS s ON s.session_id = e.session_id
    WHERE e.created_at >= ? AND e.session_id IN (${audienceSessions(audience)}) AND e.path = '/maps-of-myrdae'
  `).get(sinceIso) as { page_views: number | null; visitors: number | null; engaged_seconds: number | null };

  const mapTopLocations = (db.prepare(`
    SELECT
      COALESCE(NULLIF(content_label, ''), content_id) AS label,
      content_type AS kind,
      COUNT(*) AS clicks
    FROM analytics_events
    WHERE created_at >= ? AND session_id IN (${audienceSessions(audience)})
      AND event_type = 'content_view'
      AND content_type IN ('map location', 'map region')
    GROUP BY label, kind
    ORDER BY clicks DESC, label
    LIMIT ${fullReports ? -1 : 15}
  `).all(sinceIso) as Array<{ label: string; kind: string; clicks: number }>);

  const mapActivity = {
    pageViews: mapPageStats.page_views ?? 0,
    visitors: mapPageStats.visitors ?? 0,
    engagedSeconds: mapPageStats.engaged_seconds ?? 0,
    topLocations: mapTopLocations,
  };

  const syncJobs = (db.prepare(`
    SELECT id, label, last_status, last_started_at, last_finished_at, next_run_at, last_duration_ms
    FROM content_sync_jobs
    ORDER BY next_run_at IS NULL, next_run_at, label
  `).all() as Array<{
    id: string;
    label: string;
    last_status: string | null;
    last_started_at: string | null;
    last_finished_at: string | null;
    next_run_at: string | null;
    last_duration_ms: number | null;
  }>).map((row) => ({
    id: row.id,
    label: row.label,
    status: row.last_status,
    lastStartedAt: row.last_started_at,
    lastFinishedAt: row.last_finished_at,
    nextRunAt: row.next_run_at,
    durationMs: row.last_duration_ms,
  }));

  const recentSyncRuns = (db.prepare(`
    SELECT runs.id, jobs.label, runs.started_at, runs.status, runs.duration_ms, runs.message
    FROM content_sync_runs AS runs
    JOIN content_sync_jobs AS jobs ON jobs.id = runs.job_id
    WHERE runs.started_at >= ?
    ORDER BY runs.started_at DESC
    LIMIT ${fullReports ? -1 : 12}
  `).all(sinceIso) as Array<{
    id: number;
    label: string;
    started_at: string;
    status: string;
    duration_ms: number | null;
    message: string | null;
  }>).map((row) => ({
    id: row.id,
    label: row.label,
    startedAt: row.started_at,
    status: row.status,
    durationMs: row.duration_ms,
    message: row.message,
  }));

  return {
    days: safeDays,
    summary: {
      pageViews: summary.page_views ?? 0,
      uniqueVisitors: summary.visitors ?? 0,
      visits: summary.visits ?? 0,
      engagedMinutes: Math.round((summary.engaged_seconds ?? 0) / 60),
      mediaPlays: summary.media_plays ?? 0,
      clicks: summary.clicks ?? 0,
      actionClicks: summary.action_clicks ?? 0,
      searches: summary.searches ?? 0,
      exits: summary.exits ?? 0,
      slowLoads: summary.slow_loads ?? 0,
      clientErrors: summary.client_errors ?? 0,
      activeNow,
    },
    daily,
    topPages,
    topContent,
    topMedia,
    topClicks,
    clickTypes,
    searchTerms,
    searchGaps,
    searchResultChoices,
    zeroResultSearches,
    campaignEngagement,
    sessionEngagement,
    performanceIssues,
    clientErrors,
    visitorSegments,
    pageDepth,
    exitPages,
    journeyPaths,
    devices,
    countries,
    referrers,
    recentVisitors,
    people,
    memberPageActivity,
    pageAudiences,
    activeVisitors,
    mapActivity,
    syncJobs,
    recentSyncRuns,
  };
}
