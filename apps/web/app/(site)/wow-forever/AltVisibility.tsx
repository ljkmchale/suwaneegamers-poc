"use client";

import { useActionState } from "react";
import type { WarcraftPlayer } from "@/lib/wowForever";
import { setWarcraftAltHidden } from "./actions";
import styles from "./warcraft.module.css";

export function AltVisibility({ player, restore = false }: {
  player: Pick<WarcraftPlayer, "name" | "character">;
  restore?: boolean;
}) {
  const [state, action, pending] = useActionState(setWarcraftAltHidden, {});
  const label = restore ? "Restore" : "Hide alt";

  return <form action={action} className={styles.altVisibility}>
    <input type="hidden" name="player" value={player.name} />
    <input type="hidden" name="character" value={player.character} />
    <input type="hidden" name="hidden" value={String(!restore)} />
    {restore && <span>{player.character}</span>}
    <button type="submit" aria-label={`${label} ${player.character}`} disabled={pending}>
      {pending ? (restore ? "Restoring…" : "Hiding…") : label}
    </button>
    {state.error && <p role="alert">{state.error}</p>}
  </form>;
}
