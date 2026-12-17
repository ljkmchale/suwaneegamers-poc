import { describe, expect, it } from "vitest";
import { classifyUserAgent } from "@/lib/botDetection";

const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

describe("classifyUserAgent", () => {
  it("treats ordinary browsers as people", () => {
    expect(classifyUserAgent(CHROME)).toBeNull();
    expect(classifyUserAgent(IPHONE)).toBeNull();
  });

  it("recognizes search engines", () => {
    expect(
      classifyUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
    ).toBe("search_engine");
    expect(
      classifyUserAgent("Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"),
    ).toBe("search_engine");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; DuckDuckBot-Https/1.1)")).toBe("search_engine");
  });

  it("recognizes link-preview unfurlers", () => {
    expect(classifyUserAgent("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)")).toBe(
      "link_preview",
    );
    expect(classifyUserAgent("Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)")).toBe(
      "link_preview",
    );
    expect(classifyUserAgent("Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)")).toBe("link_preview");
  });

  it("flags scripts, headless browsers and scanners", () => {
    expect(classifyUserAgent("curl/8.4.0")).toBe("bot");
    expect(classifyUserAgent("python-requests/2.31.0")).toBe("bot");
    expect(classifyUserAgent(CHROME.replace("Chrome/", "HeadlessChrome/"))).toBe("bot");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)")).toBe("bot");
  });

  it("treats a missing or tiny UA as automated", () => {
    expect(classifyUserAgent(undefined)).toBe("bot");
    expect(classifyUserAgent("")).toBe("bot");
    expect(classifyUserAgent("x")).toBe("bot");
  });
});
