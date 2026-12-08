import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminSession";
import { isMemberBlocked } from "@/lib/memberBlocks";
import { getUserSession } from "@/lib/userSession";
import { getWarcraftProfileId } from "@/lib/warcraftInvitations";
import { loadWarcraftQuestProgress } from "@/lib/warcraftQuestProgress";
import { getWarcraftHub, visibleWarcraftPlayers, warcraftAltGroupId, warcraftGroups } from "@/lib/wowForever";

const cachedProgress = unstable_cache(loadWarcraftQuestProgress, ["wow-forever-quest-progress-v3"], { revalidate: 900 });
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const [admin, user] = await Promise.all([getAdminSession(), getUserSession()]);
  if (!user.email && !admin.isAdmin) return NextResponse.json({ error: "Sign in to view quest details." }, { status: 401, headers });
  const { searchParams } = new URL(request.url);
  const groups = warcraftGroups(getWarcraftHub());
  const group = groups.find(item => item.id === searchParams.get("group"));
  const character = group && visibleWarcraftPlayers(group.players).find(player => player.name === searchParams.get("player"));
  const mainGroup = groups.find(item => item.id === "group-a");
  const profileId = getWarcraftProfileId(user.email);
  // The main party's roster also shows visible named characters from its alts group.
  const canSeeRoster = profileId && (group?.members[profileId] ||
    (group?.id === warcraftAltGroupId && mainGroup?.members[profileId]));
  if (!character?.character.trim() || (!admin.isAdmin && (!user.email || isMemberBlocked(user.email) || !canSeeRoster))) {
    return NextResponse.json({ error: "Quest details are unavailable for this character." }, { status: 404, headers });
  }
  try {
    const { dungeon, ...history } = await cachedProgress(character.character);
    if (searchParams.get("view") === "dungeons") {
      if (!dungeon) return NextResponse.json({ error: "Blizzard’s quest log is unavailable. Try again in a moment." }, { status: 502, headers });
      return NextResponse.json(dungeon, { headers });
    }
    return NextResponse.json(history, { headers });
  } catch (error) {
    console.warn("[wow-forever] Quest progress unavailable", error);
    return NextResponse.json({ error: "Blizzard quest data is unavailable. Try again in a moment." }, { status: 502, headers });
  }
}
