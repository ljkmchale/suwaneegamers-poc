import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminSession";
import { getUserSession } from "@/lib/userSession";
import { isWarcraftInvitee } from "@/lib/warcraftInvitations";
import { cleanWatchlist, readWatchlist, writeWatchlist } from "@/lib/wowWatchlist";

async function member() {
  const [admin, user] = await Promise.all([getAdminSession(), getUserSession()]);
  if (!user.email) return { error: NextResponse.json({ error: "Sign in to save a watchlist." }, { status: 401 }) };
  if (admin.isAdmin !== true && !isWarcraftInvitee(user.email)) {
    return { error: NextResponse.json({ error: "Only WoW Forever players can use this." }, { status: 403 }) };
  }
  return { email: user.email };
}

export async function GET() {
  const who = await member();
  if (!who.email) return who.error;
  // null means this member has never saved one, so the browser may offer its local list.
  return NextResponse.json({ ids: readWatchlist(who.email) ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: Request) {
  const who = await member();
  if (!who.email) return who.error;
  const body = await request.json().catch(() => undefined) as { ids?: unknown } | undefined;
  const ids = cleanWatchlist(body?.ids);
  if (!ids) return NextResponse.json({ error: "Send a list of item ids." }, { status: 400 });
  writeWatchlist(who.email, ids);
  return NextResponse.json({ ids });
}
