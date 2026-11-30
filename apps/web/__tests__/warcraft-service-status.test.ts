import { describe, expect, it } from "vitest";
import { warcraftMaintenanceNotice } from "@/lib/warcraftServiceStatus";

const announcement = {
  date: "2026-11-17",
  sourceUrl: "https://us.forums.blizzard.com/en/wow/t/wow-forever-hotfixes-november-16-2026/2403040/7",
};

describe("WoW Forever maintenance notices", () => {
  it("expresses a confirmed Pacific window in Eastern time and expires at its end", () => {
    const window = { ...announcement, startsAt: "2026-11-17T07:00:00-08:00", endsAt: "2026-11-17T08:00:00-08:00" };
    expect(warcraftMaintenanceNotice(window, new Date("2026-11-17T15:30:00Z"))?.text).toBe("Tue, Nov 17, 10:00 AM EST–11:00 AM EST");
    expect(warcraftMaintenanceNotice(window, new Date("2026-11-17T16:00:00Z"))).toBeUndefined();
  });

  it("shows a verified date without guessing hours and expires at Eastern midnight", () => {
    expect(warcraftMaintenanceNotice(announcement, new Date("2026-11-18T04:59:59Z"))?.text).toBe("Tue, Nov 17 · Hours unconfirmed");
    expect(warcraftMaintenanceNotice(announcement, new Date("2026-11-18T05:00:00Z"))).toBeUndefined();
    expect(warcraftMaintenanceNotice({ ...announcement, sourceUrl: "https://example.com" })).toBeUndefined();
  });
});
