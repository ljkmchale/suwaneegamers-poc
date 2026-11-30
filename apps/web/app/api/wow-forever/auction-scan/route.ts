import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminSession";
import { getUserSession } from "@/lib/userSession";
import { isWarcraftInvitee } from "@/lib/warcraftInvitations";
import { MAX_SCAN_BYTES, parseAuctionScan } from "@/lib/auctionScan";
import { latestAuctionScan, saveAuctionScan } from "@/lib/auctionScanStore";

// The site proxy already requires a signed-in member; this narrows it to WoW Forever
// invitees and admins, since the data belongs to that group.
async function viewer() {
  const [admin, user] = await Promise.all([getAdminSession(), getUserSession()]);
  const allowed = admin.isAdmin === true || isWarcraftInvitee(user.email);
  return { allowed, email: user.email ?? "" };
}

const deny = () => NextResponse.json({ error: "Only WoW Forever players can use this." }, { status: 403 });

/** POST the contents of SGAuctionScan.lua (or the same data as JSON). */
export async function POST(request: Request) {
  const { allowed, email } = await viewer();
  if (!allowed) return deny();

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_SCAN_BYTES) return NextResponse.json({ error: "That file is too large." }, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_SCAN_BYTES) return NextResponse.json({ error: "That file is too large." }, { status: 413 });

  const result = parseAuctionScan(text);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  const saved = saveAuctionScan(result.scan, email);
  return NextResponse.json({
    ok: true,
    duplicate: saved.duplicate,
    realm: result.scan.realm,
    faction: result.scan.faction,
    scannedAt: result.scan.scannedAt,
    items: result.scan.items.length,
    skipped: result.skipped,
  });
}

/** When the newest scan was taken, so the page can say how fresh its prices are. */
export async function GET(request: Request) {
  const { allowed } = await viewer();
  if (!allowed) return deny();
  const realm = new URL(request.url).searchParams.get("realm")?.slice(0, 60) || undefined;
  return NextResponse.json({ latest: latestAuctionScan(realm) ?? null });
}
