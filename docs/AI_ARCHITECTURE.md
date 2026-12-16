# AI Architecture Preflight

This is the canonical orientation contract for any AI model or developer changing this repository. Read it and run `pnpm arch:preflight` before editing paths, content, images, audio, video, synchronization, voice, builds, or deployment.

On a CI runner, the preflight validates tracked source and architecture paths but skips the production database, cached session audio, and their runtime media audits because those machine-local artifacts are intentionally excluded from Git. A preflight run on the production machine remains the authoritative check for those runtime assets.

The machine-readable companion is `docs/architecture-contract.json`. If this guide, the contract, and runtime code disagree, stop and trace the runtime code before changing anything; then update the guide and contract in the same change.

## The five paths every change must trace

1. **Render path**: route under `apps/web/app/` -> domain reader under `apps/web/lib/` -> renderer/component.
2. **Data path**: runtime reads SQLite `content_documents` first through `apps/web/lib/contentFiles.ts`, then falls back to `content/`. Update both with `writeContent()` or run `pnpm content:sync-documents` after an intentional file edit.
3. **Automation path**: inspect `scripts/content-scheduler.mjs` and every sync/generator that can rewrite the same field. A manual repair is incomplete if a scheduled job can restore the old value.
4. **Asset path**: browser URL, route handler, and disk path are different layers. Never derive one by guessing from another.
5. **Activation path**: a source edit, a production build, and switching/restarting the active production slot are separate operations.

## Canonical locations and URL contracts

| Domain | Disk/source location | Browser/runtime contract |
| --- | --- | --- |
| Images | `apps/web/media/images/` | `/media/images/...` through `apps/web/app/media/images/[...segments]/route.ts` |
| Session audio | `apps/web/media/session-audio/` | `/media/session-audio/...` through `apps/web/app/media/session-audio/[...segments]/route.ts` |
| Editable JSON | `content/` | SQLite `content_documents` wins at runtime |
| Page layouts | `content/page-layouts/` | Rendered by `apps/web/components/blocks/BlockRenderer.tsx` |
| Main database | `content/suwaneegamers.db` | SQLite via `better-sqlite3` |
| Scheduled rewrites | `scripts/content-scheduler.mjs` | Runs beside production Next.js |
| Myra web client | `apps/web/components/livekit/ScheduleVoiceAssistant.tsx` | Requests `/api/livekit/token` |
| Myra worker | `services/livekit-schedule-agent/src/schedule_agent/agent.py` | LiveKit 7880, Speaches 8000, Parakeet 8767, Claude (subscription via the Claude Agent SDK, `claude_subscription.py`; Anthropic API key as fallback) |
| Myra diagnostics | `apps/web/lib/myraHealth.ts` | `/api/myra/health/*` and `/admin/myra-health` |
| Security enforcement | `apps/web/lib/securityLog.ts`, `apps/web/lib/cloudflareSecurity.ts` | `/admin/security` -> zone-scoped Cloudflare IP Access rules |
| Production build | inactive `.next-prod-a` or `.next-prod-b` | active slot selected by `.next-prod-active.json` |
| Production service | `apps/web/scripts/start-prod.js` | NSSM `SuwaneeGamers`, port 4652 |

Each production slot contains `BUILD_METADATA.json` with a human-readable
version, Next build ID, Git commit/branch, dirty-worktree flag, and UTC build
time. The same metadata is copied into the ready pointer, loaded by
`start-prod.js`, and reported by `GET /api/version`. Treat that endpoint as the
authoritative identity of the bundle actually running in production.

Claude access runs through the owner's Claude subscription when a credential
exists. The voice worker (`claude_subscription.py`) and the website
(`apps/web/lib/claudeSubscription.ts`, used by `lib/brain/ai-client.ts`) drive
the Claude Code CLI through the Claude Agent SDK with every built-in tool
disabled and `ANTHROPIC_API_KEY` removed from the CLI's environment; the
Anthropic API key remains the automatic fallback, then Groq for the brain.
Credentials are `claude auth login` for the user that runs the voice stack, or
`CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) in `.env.local`, which is
required for the NSSM website service because it runs as LocalSystem and cannot
read a user's `~/.claude`. `LLM_AUTH=api` forces the API key everywhere. Voice
metrics record the provider as `claude-code-subscription` (estimated API cost
0). Activate worker changes with `scripts/restart-voice-agent.ps1`; website
changes need a production build and slot activation.

Myra searches Chronicles through `/api/brain/ask`. Voice searches default to
player-safe sources. Larry and Chip are configured in `MYRA_FULL_DM_EMAILS` for
cross-campaign access. Other authenticated DMs receive a short-lived signed
capability limited to campaigns currently assigned to them in
`dungeon_masters` / `campaign_dms`; inactive or unrelated campaigns remain
player-safe.

Myra's recap turn handler uses `services/livekit-schedule-agent/src/schedule_agent/planning.py`
to preserve recap, documented participant lookup, and upcoming-game requests in
one bounded read plan. Campaign aliases resolve from the worker catalog and
approved dispatch recaps; a single profile campaign may supply the default.
Ambiguous campaigns require clarification. Recap/calendar reads use approved
dispatch snapshots unless a verified newer player-safe session is indexed;
newer recap and participant lookup use `/api/brain/ask` with the existing
visibility and signed capability. Model routing overrides bypass this path.
Reads run off the event loop with a 28-second outer timeout and stale-turn
checks. Activate worker-only code with `scripts/restart-voice-agent.ps1`; the
website slot does not need rebuilding for this Python-only change.

The `chronicles-sources` scheduler runs `brain-tools/src/refresh-sources.mjs`.
After pulling notes, `sync-session-pages.mjs` publishes missing dated session
pages from exact source text, with approved SQLite summaries as fallback.
Existing curated pages are preserved. `session-pages.mjs` writes coverage to
`apps/web/brain-data/session-freshness.json`; the indexer stamps a latest session
only when its body hash and player visibility match the successfully saved
index. Index and catalog writes are atomic. Myra reads this manifest to detect
dispatch lag, then uses the authenticated API for the actual answer. A failed
newer lookup must never describe an older dispatch recap as the latest session.
The home calendar, campaign detail, and Campaign Journeys use the stamped
manifest to identify the latest session. Campaign detail and Journeys link to
the numbered Living Chronicle chapter when its anchor is unambiguous, with the
configured player-notes document as fallback. The calendar shows the latest
title. The existing recap and playback controls retain their own session labels.
Journeys keeps existing map stops anchored to the
session summaries that produced them and displays newer notes separately.
A New Adventure is supported in the web/tools campaign catalogs and worker
aliases, with its player-notes document in the scheduled source configuration.
Campaign abbreviations match whole words so ordinary words such as "analysis"
cannot select ANA. Source notes can be newer than the separately authored DB
summaries. Keep the source-managed Library row aligned with configured sources.
Planner reads send `sessionTitle` to `/api/brain/ask`; both query engines select
only that session's indexed page and chunks within the requested campaign and
authorized visibility. The selected-session path skips broad retrieval and
cached generic answers. Unknown, hidden, or mismatched sessions return no
evidence. Voice name correction protects exact campaign phrases before fuzzy
entity repair, so navigation labels cannot rewrite A New Adventure.
The worker retains only adjacent recap context: a short campaign clarification
resumes the pending request, a campaign correction replaces its scope, and a
participant or recap follow-up keeps that scope. An unrelated turn clears it.
This state does not grant access; every lookup retains the existing API checks.

Passive usage-purpose learning is first-party analytics, not model training.
`AnalyticsTracker.tsx` sends the existing interaction stream through
`/api/analytics/events`; `apps/web/lib/usagePurpose.ts` classifies meaningful
page, engagement, action, search, and media signals into durable
`analytics_purpose_signals` rows. Myra voice-question categories write into the
same purpose vocabulary without copying the question text. Future metrics must
aggregate these confidence-tagged signals by distinct visit rather than treating
every low-confidence page view as a separate user intent.

Security events are recorded in `security_events`. High-confidence public
scanner and failed-login bursts can create reversible Cloudflare edge blocks in
`security_blocks`; automatic enforcement only trusts requests carrying both
`CF-Connecting-IP` and `CF-Ray`. Cloudflare writes require the dedicated
`CLOUDFLARE_SECURITY_API_TOKEN` and `CLOUDFLARE_SECURITY_ZONE_ID`; never reuse
the DNS/TURN token. Restrict that token to `Zone > Firewall Services > Edit`
for only `suwaneegamers.net`. Manual Block/Unblock controls live at
`/admin/security`.
Credential/secret-file probes, installer or web-shell paths, and non-read
requests to suspicious paths block immediately. Never block Cloudflare's shared
cross-zone Worker source `2a06:98c0:3600::103`; it is not a visitor identity.

The anonymous country gate in `proxy.ts` allows U.S. traffic; Canada may reach
the root redirect, sign-in page, and Google/Discord authentication routes.
Both OAuth callbacks use `lib/geoAccess.ts` to require the explicitly approved,
provider-verified Canadian email allowlist before creating a session. Other Canadian
accounts remain denied. Existing authenticated members retain worldwide access.
This code-owned exception has no content sync writer and requires a production
build and slot activation.

Member access restrictions are separate from Cloudflare IP blocks. The
`member_blocks` table is enforced by `proxy.ts` on gated member requests
and by both OAuth callbacks. `/api/brain/ask` checks browser sessions against
the same table itself because machine callers bypass the proxy's member gate;
authenticated machine requests retain their separate bearer authorization.
A rejected identity at the sign-in gate receives a short-lived sealed
review token; `/signin` uses it to submit a verified request into
`member_unblock_requests`. Pending requests and the Unblock/Keep blocked
decisions live at `/admin/members`. Internal block reasons are admin-only.

Operating costs live in two places. `content/service-costs.json` (DB-first via
`contentFiles.ts`, edited at `/admin/services`) is the catalog of outside
services with plan prices, renewal dates, and billing/usage links. Actual
charges are rows in the `service_payments` table (`apps/web/lib/servicePayments.ts`,
`/admin/services/payments`), keyed to the catalog by `service_id` with a
`service_name` snapshot so history survives renames. No scheduled job writes
either one.

`/images/...` is obsolete. Files under `apps/web/media/images/` must be referenced as `/media/images/...`. Do not put site media back under `public/` unless the architecture contract is deliberately migrated everywhere.

## Change-impact checklist

Before editing, identify every applicable row:

| Change | Inspect before editing | Verify after editing |
| --- | --- | --- |
| Text/layout | route, renderer, JSON, `content_documents`, sync job | DB/file parity and rendered route |
| Image/media | stored URL, route handler, disk file, generator, optimizer | `pnpm images:audit-local` and exact asset HTTP content type |
| Session audio | `session_summaries.audio_links`, cache file, audio sync, player | `pnpm audio:audit-local` and playable route |
| Campaign content | `campaigns` table, campaign layout, archive layout, header/session/roster jobs | focused campaign/content-integrity tests |
| Voice/Myra | client, token route, LiveKit, worker, Speaches, Claude (subscription CLI, then API key), analytics | token, room/worker, transcription, non-silent TTS, analytics separately |
| Production UI/code | source, inactive production slot, active pointer, NSSM process | distinctive live result on port 4652, not only HTTP 200 |
| Security enforcement | proxy/login source, trusted Cloudflare headers, thresholds, provider rule id, admin recovery | focused security tests, configured-state UI, reversible provider operation |

## Required completion rule

Living Chronicle HTML is read directly from `content/chronicles/<campaign>.html`
by `apps/web/app/(site)/campaigns/[id]/chronicle/route.ts`; it is not a
`content_documents` row. `scripts/sync-chronicle.mjs` rebuilds it from each
campaign's notes and builder. It retries when the source or generated output
is newer than the served file, even if the source export is unchanged.
The served HTML is replaced atomically after a successful build.
HOE and SoD additionally read their own
`session-sequences.json` beside `session-images.json`, through
`scripts/lib/chronicle-story.mjs`. Sequences cycle in the existing hero area
without controls; the original single-image map remains the fallback. Keep
accepted image assets in the canonical media directory. Draft previews in
`artwork-drafts/` are separate from these scheduled and served files.

New-session hero art is drafted by `scripts/chronicle-art.mjs` (queue, gates
and approval) with the pure helpers in `scripts/lib/chronicle-art-notes.mjs`. It
runs as the user-level scheduled task "SuwaneeGamers Chronicle Art"
(`scripts/chronicle-art.cmd`, after the 10:34 Chronicle Sync), **not** as a
`content-scheduler.mjs` job: that scheduler runs as LocalSystem under NSSM and
cannot see the Codex ChatGPT login in `~/.codex`. It drives the Codex desktop
app's newest installed `codex.exe`, including versioned bundle directories
(`CODEX_ART_BIN` overrides selection; `CODEX_ART_MODEL` optionally overrides
the user's configured Codex model, which is otherwise inherited).
The resolver is `scripts/lib/chronicle-art-runner.mjs`; the old unversioned
desktop executable can remain behind after updates and must not take priority.
Failed chapter runs return a nonzero exit code, including exhausted failures
on subsequent daily runs, so Task Scheduler exposes the stalled queue. It runs
with each campaign's skill in `~/.codex/skills/<campaign>-chronicle-scenes`.
A chapter enters the queue when it is newer than the highest key in that
campaign's `session-images.json` and has real notes (400+ words) unchanged for 12h.
Codex proposes up to four distinct moments from those notes, varying the focal
character where the source supports it. The queue checks each candidate's
verbatim evidence and available portrait references before drawing one eligible
scene. The random draw gives better odds to scenes whose casts have appeared less
often in the prior six illustrated chapters of the same campaign, with extra
weight on repetition from the immediately preceding illustration. A single
eligible scene can still be used. Cast history comes from the approved queue
entry matching the current image URL, using its saved cast or legacy brief.
Artwork without a matching cast record contributes no appearances.
Drafts, selected briefs and the ledger live in
`artwork-drafts/chronicle-queue/` (git-ignored, never served); the only writer
of served files is the publish step (`approve`, or automatically after a draft
whose Codex self-review and independent A2A review both passed; `CHRONICLE_ART_AUTO_APPROVE=0` disables that),
which writes the WebP under
`apps/web/media/images/chronicles/<campaign>/`, the chapter's key in
`session-images.json`, then rebuilds and copies `content/chronicles/<campaign>.html`
exactly as `sync-chronicle.mjs` does. A draft whose self-review or independent review failed stays
unpublished for automatic retries. Manual commands remain optional operator tools. Auto-published files are working-tree
changes: they are not committed or pushed by the task.

Independent artwork review runs through `scripts/lib/chronicle-art-review.mjs`
and a separate `scripts/chronicle-art-reviewer.mjs` process. The worker binds only
127.0.0.1 on an ephemeral port with a per-run bearer secret. It exposes an A2A
0.3.0 Agent Card, JSON-RPC `message/send` (blocking) and `tasks/get`; streaming,
push notifications, and continuation are not supported. Tasks expire with the
worker. Local file references are private, campaign-scoped paths, not public URLs.
The worker rereads canonical player notes, verifies the scene brief, and supplies
the actual bitmap, approved portraits, and campaign review rules to a fresh,
read-only Codex session through `scripts/lib/chronicle-art-codex.mjs`. It has no
publish operation and never receives the generator's self-review. Its verdict is
`pass`, `needs-revision`, or `unable-to-verify`, with specific findings. A failed
visual review permits one new generation with those findings and another fresh
review. Review errors, malformed results, and exhausted revisions hold the draft
unpublished for automatic retries; they never fall back to self-review-only auto-publication.
No routine human review is required. Unavailable reviews retry the same bitmap;
visible defects trigger redrafting with review feedback and a simpler documented
composition. Persistent failures back off from one day to at most seven days.
Missing sources or required portraits remain unpublished and are periodically
rechecked, never invented. Retry work is bounded by the existing per-run limit,
old pending chapters remain eligible after newer chapters publish, and pending
drafts never stop processing of other campaigns.
The returned SHA-256 must match the actual draft at automatic publication.
`independent-reviews.json` in each draft directory and the queue ledger preserve
revision findings; the local review page displays the verdict and findings.
`node scripts/chronicle-art.mjs review <campaign> <n>` reviews an existing queued
bitmap without publishing or generating. Manual `approve` remains an explicit
human override. Existing approved artwork is not retroactively changed.
These scripts are read by the existing user-level task on its next invocation;
no website build, service restart, public endpoint, or DB content sync is needed.

The same helper reads optional `session-videos.json` chapter-to-MP4 mappings.
Accepted videos live alongside Chronicle artwork under `/media/images/` (the
dynamic media handler supports `video/mp4`). They loop muted in the hero while
visible, pause offscreen, and retain the original still on playback failure or
when reduced motion is requested. These content-only changes need no app build.

A change is not complete until the writer has checked for other writers. Search the repository and scheduler for the field, URL prefix, filename, or table being changed. Run `pnpm arch:preflight` again after the edit, plus the domain-specific tests. Report any sign-in gate or service permission that prevents rendered verification.

## Campaign artwork motion

`/` renders the same campaign cards as `/calendar` through `AdventureFoldCard.tsx`.
`/campaigns/[id]` supplies the same motion to its `campaign-hero` block at
render time. `lib/campaignArtworkMotion.ts` pairs the A New Adventure,
Bloody Endeavor II, Heroes of Emberstran, Might of Dragons, and Souls of Destiny headers with
`/media/images/campaigns/a-new-adventure-motion-v1.mp4`,
`/media/images/campaigns/bloody-endeavor-ii-motion-v1.mp4`,
`/media/images/campaigns/heroes-of-emberstran-smoke-v3.mp4`,
`/media/images/campaigns/might-of-dragons-motion-v1.mp4`, and
`/media/images/campaigns/souls-of-destiny-motion-v2.mp4`, respectively.
`CampaignArtworkMotion.tsx` plays each silent loop inline while visible
without playback controls. The image media route serves MP4 byte ranges
for inline video clients. The normal campaign header stays available for
reduced motion, data saving, and load failures. The scheduled
campaign header sync owns the original stills. The approved motion assets
are maintained separately and should be reviewed if a source header changes.
Both views preserve the campaign header crop. No layout or campaign data is
written. Activating the code requires a production build and slot switch.

## WoW Forever groups

`/wow-forever` and `/wow-forever/chronicles` resolve the signed-in profile ID
against `groups[].members` in DB-first `wow-forever.json`. Group roster,
Chronicles, and Discord URLs are scoped to that membership; `?group=` can
select only an assigned group (admins can select all). Shared plans and art
remain at the hub level. Legacy documents become Group A with the original
six invited profile IDs and an empty Group B in memory. Admin group forms
persist through `writeContent`, keeping SQLite and JSON aligned. Character
and chapter actions target a group; character edits recheck membership on
the server. The daily WoW Armory automation updates character details and service
status in this document. The seed script preserves it. A player with hidden:
true remains stored with membership intact but is excluded from the displayed
roster and crew count. Group B owners and admins can hide a named alt from its
character editor and restore it from Hidden alts in the roster's Alts panel.
The action rechecks ownership and writes the existing flag through
`saveWarcraftHub()`, preserving membership and character history.
Website code requires a production build and slot activation.

Members assigned to multiple WoW parties receive a party-name switcher on the
hub and reader. Single-party members see no group label or selector. Admins
use the same party names in navigation and can configure optional member-facing
`groups[].partyName`. Chronicle links and back links preserve the selected
party; selection still passes the server-side membership filter.

The hub renders Alts, Auction House Economy, and Dungeons in that order.
`economy/EconomySection.tsx` renders the personal ticker, chart, and catalog
on `/wow-forever#economy`. The hero links directly to the section. The former
`/wow-forever/economy` URL checks party access and redirects to the matching
party's section. Economy reads the shared realm and faction from DB-first hub
content. A faction and ruleset label such as Alliance · PvP is normalized
before looking up scans. The Economy section is
read-only. The existing `/api/wow-forever/auction-scan` accepts
`SGAuctionScan.lua` or equivalent JSON from invitees and admins.
`lib/auctionScanStore.ts` owns
`wow_auction_scans`, `wow_auction_prices` and `wow_auction_daily` (one row per
item per Eastern day, kept permanently; the only table the chart reads). The
hourly `wow-auctions` job deletes hourly price rows older than 3 days
(`thinAuctionPrices`). These records have no JSON mirror.
Re-uploading the same realm, faction, and timestamp is a no-op.
For the North American PvP Alliance and Horde markets, the signed-in Economy
page checks Blizzard's Forever listings and commodities feeds on access
through `lib/blizzardAuctionMarket.ts`. It reads Battle.net credentials from
the runtime environment or the workspace's local environment file. The importer
uses Blizzard's snapshot time, scopes stored snapshots to the feed, keeps the
last successful result on failure, and throttles refresh attempts. The catalog
shows the lowest listed price per unit. The chart plots up to 30 Eastern days
from observed unit-weighted median prices, using the public Auction House open
market archive through `/api/wow-forever/auction-history` for hourly history.
Five- and ten-day moving averages require observations on each day of the
window. Missing prices stay blank. `economy/sampleMarket.ts` provides labelled sample candles until
the first matching scan. The Find items tab contains the catalog and watchlist.
The ticker shows only the signed-in player's watched items with available
prices. `/api/wow-forever/watchlist` syncs the member's watchlist with
`wow_watchlists` through `lib/wowWatchlist.ts`, with profile-scoped browser
storage as a fallback. Production code changes require a site build and slot
activation.

On the hub, the Party Roster, Dungeons, Battlegrounds, Guild Naming and admin
headings use the section banners in `warcraft.module.css`. The roster, dungeon
and battleground backgrounds load versioned WebP files through
`/media/images/wow-forever/`. Dungeons, Battlegrounds and Guild Naming use
their banners as native disclosure summaries. The roster banner's scroll icon
opens the existing add-alt form for eligible members and retains access to
other alts when present. The game-night and realm cards retain their planning layout.
Each lower banner backdrop uses its own versioned `*-header-tear-v1.png` alpha
mask across the viewport. Titles and controls stay aligned with section content.
The section bodies fade into the hub background. Only the artwork layer is
masked, so text, disclosure controls, and the positioned player Alts layer stay
unobstructed.
Foldable section banners use the painted icon atlas on the left and a CSS
chevron that follows the native disclosure state.
Main roster cards and the alts inside each player's layer use the same native
Character details disclosure for character facts and pet information.
Main character names and levels stay visible beside portraits, including the
existing level animations.
Quest details for mains and alts load on demand through
`/api/wow-forever/quest-progress`. The route uses party roster visibility or
admin access and resolves the character from the DB-first roster. It checks the
Forever US profile identity before combining Blizzard's completed quest IDs
with the versioned race- and class-filtered area catalog. Quest history includes
unfinished catalogued quests and completions that lack a confirmed place.
The generator combines pinned quest records, QuestieDB corrections and
client area, category, and quest line tables. Quest details numbers verified
linear steps, shows cross-zone membership, and links related quests at
branches. The dungeon character picker
uses the route's `view=dungeons` mode to compare the curated run quests against
the selected character's active log and completion history. A catalogued
earlier step can be shown when the run quest is missing from the log.
Results have a 15-minute server revalidation interval. See
`lib/warcraftQuestCatalog/README.md` for the generator and source revisions.
Gear Challenge is available beside Quest details for named mains and alts.
Both open in the same viewport-positioned roster popover without resizing
the roster cards.
A player can choose an equipped item and the panel fills in its
recommended replacement and acquisition activity. Both answers can be edited.
The panel shows the completed challenge sentence as they type and uses the
same format for recommendations in other slots. The picker checks equipped
gear for upgrades, starts blank, and clears the draft when closed or when Clear
is selected. Equipped pieces and their upgrades use Blizzard item ID plus
slot, with normalized name plus slot when the ID is unavailable.
Recommendations favor gear near the character's level among
comparable stat upgrades and show both item level and required equip level. The
`/api/wow-forever/gear-challenges` route checks roster visibility and uses
Blizzard's Forever US summary, equipment and active talent group on demand.
The server caches the result for 15 minutes. The recommendations compare
equipped items with a pinned WoWSims Forever extract of dungeon drops and
ordinary vendor gear. See `lib/warcraftGearCatalog/README.md` for source and
refresh details. The extract ships with the app. No content job rewrites it.
Changes require a site build and activation.
The weekly `wow-quest-catalog` content scheduler job compares the upstream
quest and relationship sources, Forever client tables and dungeon pickup sources. Its
review report and candidate are stored in `data/wow-quest-catalog/`. Approved
catalog and curated dungeon note changes still go through a site build and
activation. The scheduler never publishes its candidate.
The Azeroth Adventurers main roster uses the transparent `party-guild-hall-v2.webp`. On
desktop the masthead keeps the upper region's natural aspect ratio, and the
roster body starts at the matching row of the same image. The tear mask
applies along the top of the masthead and the bottom of the body artwork.
The windows and fireplace from `party-guild-hall-v1.webp` show through
feathered side masks behind the desktop pillars.
Narrow screens use the hall artwork in the masthead and retain the roster's
usual content width. The masthead blends the embossed brass and enamel
`poole-family-crest-v2.webp` into the artwork's shield. The scroll disclosure
sits on the desktop flag.
Main and alternate character entries use open layouts within the guild hall.
The main party, Dungeons and Battlegrounds banners include their supporting
text, so the activity descriptions are visible even when the folds are closed.

The Economy masthead shows Blizzard's latest stored snapshot time in Eastern
time for feed-backed prices. On desktop, `economy/economy.module.css` paints the
masthead and workspace from matching regions of the same
`/media/images/wow-forever/auction-house-continuous-frame-v1.webp` illustration.
The desktop masthead keeps the upper region's natural aspect ratio. Both
regions use the same width and meet on the same image row so the timber
supports continue around either market tab. The top and bottom tear masks
apply to the artwork's outer edges, so the timber at the join stays visible.
Below 1024px the masthead and its loading state crop the same transparent
illustration with the `auction-house-header-tear-v1.png` mask, and the chart
uses slim edge trim.

Might of Dragons uses `mod-chronicle-poc/build-chronicle.mjs`, its player-notes
source in `google-doc-sources.json`, and the `might-of-dragons` Chronicle sync
configuration. Repeated session numbers before the appendix retain their source
labels and render under distinct anchors. Its five documented characters have no
inferred player identities.
The campaign page reads the shared Session Summaries Google Doc, like other campaigns.
Raw player notes remain in Chronicles and the Brain Vault rather than being copied into
`session_summaries`. Sparse chapters remain verbatim; artwork is not queued without an approved campaign skill.

The WoW hub schedule reads `fetchUpcomingCalendarEvents()` from `lib/calendar.ts`
(the same public Google Calendar feed and five-minute cache as `/calendar`).
`lib/warcraftSchedule.ts` selects WoW/World of Warcraft event titles, excludes
ended nights, and formats dates in the configured calendar timezone. No scheduler
copies calendar dates into `wow-forever.json`; legacy `schedule` and `nextNight`
fields are not rendered or edited. Feed failure shows an explicit calendar link,
never stale manual plans. Party-specific goals use groups[].objective with the shared objective as fallback; realm and faction remain shared and DB-first. The game-night plans form saves the goal only to its selected group through writeContent.

The WoW hub renders `Professions.tsx` between Economy and Dungeons. It uses
the existing native disclosure and shared section banner styles, starting with
an Alchemy recipes reference that opens in a new tab. This section is code-owned;
no content document or scheduled writer owns it. Changes require a site build
and slot activation.

The daily WoW Armory automation writes `serviceStatus` to DB-first
`wow-forever.json` through `writeContent()`. `maintenance` contains an
official Blizzard source URL, an Eastern calendar date, and ISO timestamps
for the start and end when Blizzard confirms the hours. The WoW page shows
the notice beside Next game night and expires it at the end of the published
window or date. Official server status and maintenance links stay available.
`armory` tracks the latest check, the last complete verification and the
number of pending profiles for internal tracking. A failed lookup keeps the saved character data
and is retried on the next run. A game maintenance notice does not change
Armory verification status.

After saving profile details, the daily Armory automation runs
`pnpm --filter web exec tsx scripts/refresh-warcraft-portraits.ts`. This checks the
official character-specific render for each named character in both parties,
including entries that already have a portrait. It trims empty space from
Blizzard's transparent render and fits the entire character inside the oval
portrait frame. The main roster enlarges the padded Armory image by 12%
inside the existing gold oval. The refresh saves a WebP named by its content hash under
`apps/web/media/images/wow-forever/characters/`, and updates `players[].image`
and applicable legacy mirrors through `writeContent()`. A missing, ambiguous,
or failed render preserves the saved image and is retried on the next run.
Portrait checks are reported separately from profile verification. The dynamic
media route serves new files immediately, and changed image URLs bypass cached
portraits without a build or restart.
The hub layers `/media/images/wow-forever/midnight-blue-texture-v1.webp` over
the midnight-blue base beneath its hero art, torn parchment planning band and
section banners. The existing Chronicles reader retains its
direct route. The torn mask lives at
`/media/images/wow-forever/torn-fiber-mask-v3.svg`. The Alliance emblem is locally stored as
`/media/images/wow-forever/blizzard-alliance-logo.png`, sourced from Blizzard's
`https://worldofwarcraft.blizzard.com/en-us/game/races/` page.

Hub action buttons use a forged gold/enamel CSS treatment with hover-only light
sweep, pressed and focus states, and reduced-motion support. The EffectCraft
visual study is `artwork-drafts/wow-forged-action-study_00000.png`; buttons stay semantic
links/buttons rather than raster images.

The hero title uses Blizzard's transparent `blizzard-forever-logo.png` from the
official Forever page (alt text supplies the accessible h1). Torn seams use a
continuous polygon mask with no displaced alpha islands; hero artwork underlaps
the parchment by 150px.

The v3 tear silhouette follows the Forever reference: broad uneven coastlines
and sparse long fibers rather than a uniform fine zigzag. Its continuous SVG
path has no isolated alpha holes. Extra vertical bleed and safe text padding
keep the deeper tears over adjoining artwork and outside readable content.

The final torn edges use PhotoCraft color-range isolation from the user-provided
Forever reference, saved in `artwork-drafts/torn-reference.pcraft` and exported as
`torn-reference-top.png` / `torn-reference-bottom.png` under the WoW media folder.
CSS combines fixed-height alpha edge strips with an opaque center so fibers keep
their shape regardless of section height. Hero actions share equal grid columns,
minimum height, icon size and spacing; narrow layouts stack equally sized actions.

Theme fonts are vendored under apps/web/app/fonts/ (WOFF2, OFL licenses and fonts.css), imported by app/layout.tsx. Webpack emits them into the selected build slot; Google Fonts is not contacted during builds. Preserve font families, weights, styles, Unicode subsets and fallback metrics when updating. Font changes require a production build and slot activation.

Guild naming is party-scoped in groups[].guild (nominations and one mutable vote per profile ID). GuildVoting.tsx renders totals and forms; actions.ts rechecks signed-in, unblocked party membership and valid candidates before saving through writeContent. No scheduler owns guild votes. These UI changes require build and activation.

Dungeon progress on `/wow-forever` uses `DungeonProgress.tsx` and the catalog in
`lib/warcraftDungeons.ts`. Checks are party-scoped in
`groups[].dungeonCompletions` in DB-first `wow-forever.json`, keyed by dungeon ID
with completed player names. Missing values mean completion is unrecorded.
New checks submitted by the dungeon roster use normalized
`character:<character name>` keys in those arrays. Existing player-name
checks remain readable and convert to character keys when edited. The journal
groups dungeons by zone alphabetically and preserves catalog order within each
zone. Each dungeon shows cleared mains and owned alts, counts each player with a recorded clear
once, and folds the remaining list under a count of characters without a recorded clear.
Update clears shows eligible characters. Alternate checks are
saved in the character's source group, and Group A ownership authorizes edits
to that player's Group B alts. The action verifies the exact submitted
character, source group, ownership and blocked status. Other players' checks
remain read-only for members.
`updateWarcraftDungeon` validates the catalog, visible roster, and current party
membership after session lookup. Players may set or clear only their own checks;
admins may update any visible player. Saves use `writeContent` for DB/file parity.
The dungeon cards load decorative WebP cover art from
`/media/images/wow-forever/dungeons/<dungeon-id>.webp`. The Forever dungeon
screenshots are from Blizzard's official dungeon guide. Classic dungeon art
comes from Blizzard's Encounter Journal assets. The filenames match the catalog
IDs, and no scheduler rewrites the artwork or owns the checks. UI changes
require build and slot activation.

`lib/warcraftDungeonMaps.ts` maps dungeon IDs to the WoW Forever Map atlas
images and interactive viewers. The cover displays the first floor of the
atlas in the existing artwork slot, with the local WebP as its backdrop.
Clicking it opens the full map in a new tab. Dire Maul previews North and links
to the AzerothCompass viewer for all three wings.
The location control in the header still shows the local entrance zone map.

Each dungeon card has a collapsed Dungeon quests list backed by the snapshot in
`lib/warcraftDungeonQuests.ts`. It uses ForeverChanges dungeon quest IDs and
links to the individual records. Keep objectives and pickups associated with
the run in this list. Access attunements and out-of-instance preparation are
outside the list. Faction and pickup details appear where sourced. Quest
content updates ship with the app build.

The Add an alt form at the bottom of `/wow-forever` saves directly to Group B
(Azeroth Explorers) through `saveWarcraftHub()`. Group A and Group B members can
add and edit their own alts. The form requests only character name and owner name; signed-in members are
linked through their existing account. Admins identify a registered Warcraft
owner by an unambiguous member name, without entering an email. New alts
start with pending character details for the existing daily Armory automation. The server checks membership and ownership for self-service
writes. The Group A roster uses the
alternate's profile ID to find its primary player, with the Group B membership
mapping as a fallback for older records. Characters without a visible Group A
owner appear under Other alts. Admins can assign an owner from Group A. Only the
main portraits participate in roster animations.

Group A's `/wow-forever` roster uses `RosterTurns.tsx` to stage kobold
encounters and show pendant highlights for reduced motion. Each picks a random
eligible character from those who have played it the fewest times. Kobold
encounters require a fully visible defender and all required sprites. The first
eligible turn is an encounter. Later turns have a one-in-three chance to start
one and are otherwise idle, with at most two idle turns between encounters. A minute
cooldown starts when a turn finishes and the portrait is restored. A turn
requires either a viewport at least 720px wide and 600px tall or a viewport
at least 1024px wide with a primary input that supports hover and fine pointing.
The height check keeps animation off phones in landscape. It skips hidden tabs, offscreen actors,
and actors whose level effect is playing. Reduced motion lights the pendant
rims in sequence. Full playback loads the selected Group A character's sprite
through the image route only when their turn starts. Five character sheets are
stored alongside the Armory portraits, Xypher uses `xypher-mage-sprites-v1.webp`,
and the druid also loads `druid-bear-form-v2.webp`. All sheets use four walk
poses and four action poses. The bear walks and mauls using its own sheet
between the druid's shapeshifts. During a fight
`koboldEncounter.ts` coordinates two sprites, three exchanges, and a
class-specific finishing move. The kobold collapses using
`kobold-miner-defeat-v1.webp` and stays down before the defender returns.
Every defender faces a second kobold from the opposite side and uses a class
move to regain space or turn the fight. Xypher uses a frost burst and distinct
fire and frost projectiles that travel from the caster to their targets.
The opponent and defender combat sheets load on demand. Other roster turns
and Group A level strikes wait for the encounter to finish. A queued fight
lets active strikes finish and holds off new ones. Reduced-motion
visitors receive pendant highlights only. Encounters position actors relative
to the roster and restore the defender's pendant on completion or cancellation.
No content job owns this effect. Activation requires a site build and slot switch.

Xikar Lionmaine is Larry's main in Group A. His hunter walk-and-shoot sheet
is `characters/xikar-lionmaine-action-v1.webp` and his four combat poses
are `characters/xikar-duel-v1.webp` under the WoW media directory. Both
load through the existing turn controller. Hunter encounters use ranged
arrows, a retreat past the attacker, and finishing shots against both kobolds.
Xypher Wingbrow is stored in Larry's Group B alternates.

A hunter's optional `players[].pet` stores the confirmed active Armory pet's
name, family, level, local image and Blizzard render source URL. The roster
shows the companion below its owner's character facts and links to that
character's Armory in a new tab. Pet metadata is refreshed by the same daily
Armory automation. Missing pet evidence preserves the previously saved pet.

Dungeon location labels open the in-game map from
`/media/images/wow-forever/location-previews/` on hover, focus, or tap. Classic
locations use the in-game world maps. Riverglades uses the in-game UiMapArt
from Forever, sourced from https://undying.app/zones/riverglades.

Territory labels come from the location catalog in `lib/warcraftDungeons.ts` and describe the outdoor dungeon approach.

The WoW Forever dungeon and battleground sections use independent HTML details
controls. They share the alphabetical zone grouping and card header. Battleground
cards show team sizes, objectives, and Alliance battlemasters and load artwork from
`/media/images/wow-forever/battlegrounds/`, with Classic battleground maps and
Blizzard's official Darkspear Islands guide artwork.
