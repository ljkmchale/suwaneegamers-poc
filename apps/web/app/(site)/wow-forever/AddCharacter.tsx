"use client";

import Link from "next/link";
import { useActionState } from "react";
import { addWarcraftCharacter } from "./actions";
import styles from "./warcraft.module.css";

export function AddCharacter({ ownerName = "" }: { ownerName?: string }) {
  const [state, action, pending] = useActionState(addWarcraftCharacter, {});
  return <form action={action} className={`${styles.form} ${styles.addCharacterForm}`}>
    <label>Character name<input name="character" maxLength={80} required /></label>
    <label>Your name<input name="ownerName" defaultValue={ownerName} maxLength={80} required autoComplete="name" /></label>
    <p className={styles.small}>Character details will be filled in by the daily Blizzard Armory sync when the profile is available.</p>
    {state.error && <p role="alert">{state.error}</p>}
    {state.success && <p role="status">
      {state.success} {state.groupId && <Link href={`/wow-forever?group=${encodeURIComponent(state.groupId)}#party`}>View roster</Link>}
    </p>}
    <button type="submit" disabled={pending}>{pending ? "Adding…" : "Add alt"}</button>
  </form>;
}
