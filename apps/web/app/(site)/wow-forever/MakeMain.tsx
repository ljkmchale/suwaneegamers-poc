"use client";

import { useActionState } from "react";
import type { WarcraftPlayer } from "@/lib/wowForever";
import { setWarcraftMainCharacter } from "./actions";
import styles from "./warcraft.module.css";

export function MakeMain({ player, groupId }: { player: Pick<WarcraftPlayer, "name" | "character">; groupId: string }) {
  const [state, action, pending] = useActionState(setWarcraftMainCharacter, {});
  return <form action={action} className={styles.altVisibility}
    onSubmit={event => { if (!window.confirm(`Make ${player.character} your main character? Your current main moves to your alts.`)) event.preventDefault(); }}>
    <input type="hidden" name="groupId" value={groupId} />
    <input type="hidden" name="player" value={player.name} />
    <button type="submit" aria-label={`Make ${player.character} my main`} disabled={pending}>{pending ? "Switching…" : "Make main"}</button>
    {state.error && <p role="alert">{state.error}</p>}
    {state.success && <p role="status">{state.success}</p>}
  </form>;
}
