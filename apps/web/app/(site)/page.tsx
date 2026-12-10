import type { Metadata } from "next";
import CalendarPage from "./calendar/page";

export const metadata: Metadata = {
  title: "Suwanee Gamers",
  description: "Suwanee Gamers Calendar for upcoming DND sessions and table events.",
};

// Revalidate every 5 minutes to stay current with the Google Calendar feed.
export const revalidate = 300;

const christmasDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export default function Homepage() {
  const today = christmasDate.format(new Date());

  if (today < "2026-12-10" || today > "2027-01-01") return <CalendarPage />;

  return (
    <div className="contents" data-home-christmas>
      <CalendarPage />
    </div>
  );
}
