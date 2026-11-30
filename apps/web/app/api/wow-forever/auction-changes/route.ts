import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminSession";
import { blizzardForeverMarket } from "@/lib/blizzardAuctionMarket";
import { fetchMedianChanges } from "@/lib/foreverMedianChange";
import { getUserSession } from "@/lib/userSession";
import { isWarcraftInvitee } from "@/lib/warcraftInvitations";
import { getWarcraftHub } from "@/lib/wowForever";

// Median price change over the last 24 hours for a handful of items (the ticker and the selected item).
export async function GET(request: Request) {
  const [admin, user] = await Promise.all([getAdminSession(), getUserSession()]);
  if (admin.isAdmin !== true && !isWarcraftInvitee(user.email)) {
    return NextResponse.json({ error: "Only WoW Forever players can use this." }, { status: 403 });
  }
  const ids = (new URL(request.url).searchParams.get("items") ?? "").split(",")
    .filter(id => /^\d{1,7}$/.test(id) && Number(id) > 0).map(Number);
  if (!ids.length) return NextResponse.json({ error: "Choose auction items." }, { status: 400 });

  const hub = getWarcraftHub();
  const market = blizzardForeverMarket(hub.realm, hub.faction);
  if (!market) return NextResponse.json({ changes: {} });
  return NextResponse.json({ changes: await fetchMedianChanges(market.house, ids) }, { headers: { "Cache-Control": "private, no-store" } });
}
