/**
 * Coarse "does this look automated?" classification from a User-Agent.
 *
 * Only the verdict is ever stored — never the raw UA string — so analytics can
 * separate crawlers from people without keeping a browser fingerprint.
 *
 * This is a heuristic on a spoofable header: a bot that claims to be Chrome
 * reads as human here. It catches the honest majority (search engines, link
 * unfurlers, uptime monitors, HTTP libraries, headless browsers).
 */

export type BotKind = "search_engine" | "link_preview" | "bot";

const SEARCH_ENGINE =
  /googlebot|google-inspectiontool|storebot-google|adsbot-google|bingbot|bingpreview|msnbot|duckduckbot|yandex(bot)?|baiduspider|applebot|slurp|sogou|exabot|seznambot|petalbot|ia_archiver/i;

const LINK_PREVIEW =
  /facebookexternalhit|facebot|twitterbot|slackbot|slack-imgproxy|discordbot|telegrambot|whatsapp|linkedinbot|pinterest|skypeuripreview|embedly|redditbot|mastodon|iframely|vkshare|google-read-aloud|googleother/i;

const GENERIC_BOT =
  /bot\b|bot\/|crawl|spider|scrape|scanner|monitor|uptime|pingdom|statuscake|headlesschrome|phantomjs|puppeteer|playwright|selenium|lighthouse|pagespeed|curl\/|wget\/|python-requests|python-urllib|aiohttp|httpx|go-http-client|java\/|okhttp|libwww|node-fetch|axios\/|undici|postmanruntime|http_request|apache-httpclient|scrapy|semrush|ahrefs|mj12|dotbot|censys|zgrab|masscan|nmap|nikto|shodan|netcraft|gptbot|claudebot|claude-web|anthropic-ai|ccbot|perplexity|bytespider|amazonbot|oai-searchbot|chatgpt-user/i;

/** Returns null when the UA looks like an ordinary browser used by a person. */
export function classifyUserAgent(userAgent: string | null | undefined): BotKind | null {
  const ua = (userAgent ?? "").trim();
  // Real browsers always send a substantial UA; none at all is a script.
  if (ua.length < 10) return "bot";
  if (SEARCH_ENGINE.test(ua)) return "search_engine";
  if (LINK_PREVIEW.test(ua)) return "link_preview";
  if (GENERIC_BOT.test(ua)) return "bot";
  return null;
}
