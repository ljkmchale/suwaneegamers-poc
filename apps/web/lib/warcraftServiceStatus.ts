export type WarcraftMaintenance = {
  date: string;
  sourceUrl: string;
  startsAt?: string;
  endsAt?: string;
};

export type WarcraftArmoryRefresh = {
  checkedAt: string;
  lastVerifiedAt?: string;
  profilesPending: number;
};

export type WarcraftServiceStatus = {
  maintenance?: WarcraftMaintenance;
  armory?: WarcraftArmoryRefresh;
};

export const warcraftRealmStatusUrl = "https://worldofwarcraft.blizzard.com/en-us/forever/us/server-status";
export const blizzardMaintenanceUrl = "https://us.support.blizzard.com/en/help/article/358479";

const easternTime = "America/New_York";
const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone: easternTime, year: "numeric", month: "2-digit", day: "2-digit" });
const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: easternTime, weekday: "short", month: "short", day: "numeric" });
const timeLabel = new Intl.DateTimeFormat("en-US", { timeZone: easternTime, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const stampLabel = new Intl.DateTimeFormat("en-US", { timeZone: easternTime, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

export function warcraftArmoryTime(value?: string) {
  const timestamp = Date.parse(value ?? "");
  return Number.isFinite(timestamp) ? stampLabel.format(timestamp) : undefined;
}

export function warcraftMaintenanceNotice(maintenance?: WarcraftMaintenance, now = new Date()) {
  if (!maintenance || !/^\d{4}-\d{2}-\d{2}$/.test(maintenance.date)) return;
  const date = Date.parse(`${maintenance.date}T12:00:00Z`);
  if (!Number.isFinite(date) || dateKey.format(date) !== maintenance.date) return;
  const source = URL.canParse(maintenance.sourceUrl) ? new URL(maintenance.sourceUrl) : undefined;
  if (!source || source.protocol !== "https:" || !["us.support.blizzard.com", "support.blizzard.com", "us.forums.blizzard.com", "worldofwarcraft.blizzard.com", "news.blizzard.com"].includes(source.host)) return;

  const start = Date.parse(maintenance.startsAt ?? "");
  const end = Date.parse(maintenance.endsAt ?? "");
  if (Number.isFinite(start) && end > start) {
    if (end <= now.getTime()) return;
    const endDate = dateKey.format(start) === dateKey.format(end) ? "" : `${dateLabel.format(end)}, `;
    return {
      text: `${dateLabel.format(start)}, ${timeLabel.format(start)}–${endDate}${timeLabel.format(end)}`,
      sourceUrl: source.href,
    };
  }
  if (maintenance.date < dateKey.format(now)) return;
  return { text: `${dateLabel.format(date)} · Hours unconfirmed`, sourceUrl: source.href };
}
