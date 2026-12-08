import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminSession";
import { isMemberBlocked } from "@/lib/memberBlocks";
import { getUserSession } from "@/lib/userSession";
import { loadWarcraftGearChallenges } from "@/lib/warcraftGearChallenges";
import { getWarcraftProfileId } from "@/lib/warcraftInvitations";
import { getWarcraftHub, visibleWarcraftPlayers, warcraftAltGroupId, warcraftGroups } from "@/lib/wowForever";

const cachedChallenges = unstable_cache(loadWarcraftGearChallenges, ["wow-forever-gear-challenges-v5"], { revalidate: 900 });
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const [admin, user] = await Promise.all([getAdminSession(), getUserSession()]);
  if (!user.email && !admin.isAdmin) return NextResponse.json({ error: "Sign in to view gear challenges." }, { status: 401, headers });

  const { searchParams } = new URL(request.url);
  const hub = getWarcraftHub();
  const groups = warcraftGroups(hub);
  const group = groups.find(item => item.id === searchParams.get("group"));
  const player = group && visibleWarcraftPlayers(group.players).find(item => item.name === searchParams.get("player"));
  const mainGroup = groups.find(item => item.id === "group-a");
  const profileId = getWarcraftProfileId(user.email);
  const canSeeRoster = profileId && (group?.members[profileId] ||
    (group?.id === warcraftAltGroupId && mainGroup?.members[profileId]));
  if (!player?.character.trim() || (!admin.isAdmin && (!user.email || isMemberBlocked(user.email) || !canSeeRoster))) {
    return NextResponse.json({ error: "Gear challenges are unavailable for this character." }, { status: 404, headers });
  }

  try {
    const ruleset = hub.faction.split("·")[1]?.trim();
    const result = await cachedChallenges(player.character, ruleset);
    if (searchParams.get("view") === "slots") return NextResponse.json(result, { headers });
    // A WoW page opened before the deployment may still use the previous picker.
    return NextResponse.json({
      ...result,
      equippedItems: [...new Set(result.equippedItems.map(item => item.name))],
      equippedUpgrades: result.equippedItems.flatMap(item => item.upgrade ? [item.upgrade] : []),
    }, { headers });
  } catch (error) {
    console.warn("[wow-forever] Gear challenges unavailable", error);
    return NextResponse.json({ error: "Blizzard gear data is unavailable. Try again in a moment." }, { status: 502, headers });
  }
}
