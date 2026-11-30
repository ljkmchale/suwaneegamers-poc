import { notFound, redirect } from "next/navigation";
import { getAdminSession } from "@/lib/adminSession";
import { getUserSession } from "@/lib/userSession";
import { getWarcraftProfileId, selectWarcraftGroup } from "@/lib/warcraftInvitations";
import { getWarcraftHub, warcraftGroups } from "@/lib/wowForever";

export default async function EconomyPage({ searchParams }: { searchParams: Promise<{ group?: string }> }) {
  const [adminSession, userSession, { group: requested }] = await Promise.all([
    getAdminSession(), getUserSession(), searchParams,
  ]);
  const profileId = getWarcraftProfileId(userSession.email);
  const hub = getWarcraftHub();
  const { group } = selectWarcraftGroup(warcraftGroups(hub), profileId, adminSession.isAdmin === true, requested);
  if (!group) notFound();

  redirect(`/wow-forever?group=${encodeURIComponent(group.id)}#economy`);
}
