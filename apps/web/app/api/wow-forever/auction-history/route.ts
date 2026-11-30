import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminSession";
import { blizzardForeverMarket } from "@/lib/blizzardAuctionMarket";
import { fetchForeverAuctionHistory } from "@/lib/foreverAuctionHistory";
import { getUserSession } from "@/lib/userSession";
import { isWarcraftInvitee } from "@/lib/warcraftInvitations";
import { getWarcraftHub } from "@/lib/wowForever";
import { readItemTiming, saveItemTiming } from "@/lib/wowItemTiming";

export async function GET(request: Request) {
  const [admin, user] = await Promise.all([getAdminSession(), getUserSession()]);
  if (admin.isAdmin !== true && !isWarcraftInvitee(user.email)) {
    return NextResponse.json({ error: "Only WoW Forever players can use this." }, { status: 403 });
  }

  const item = new URL(request.url).searchParams.get("item");
  if (!item || !/^\d{1,7}$/.test(item) || Number(item) === 0) {
    return NextResponse.json({ error: "Choose an auction item." }, { status: 400 });
  }
  const hub = getWarcraftHub();
  const market = blizzardForeverMarket(hub.realm, hub.faction);
  if (!market) return NextResponse.json({ history: null });
  try {
    const history = await fetchForeverAuctionHistory(market.house, Number(item));
    if (history) {
      // Prefer the daily saved analysis so every member sees the same answer; save it if the job has not reached this item yet.
      const saved = readItemTiming(market.house, Number(item));
      if (saved === undefined) saveItemTiming(market.house, Number(item), history.timing);
      else history.timing = saved ?? undefined;
    }
    return NextResponse.json({ history: history ?? null }, { headers: { "Cache-Control": "private, max-age=900" } });
  } catch {
    return NextResponse.json({ history: null });
  }
}
