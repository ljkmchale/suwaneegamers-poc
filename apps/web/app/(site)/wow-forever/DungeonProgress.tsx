"use client";

import Image from "next/image";
import { Map } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { warcraftDungeons, warcraftTerritoryByLocation } from "@/lib/warcraftDungeons";
import { warcraftDungeonMap } from "@/lib/warcraftDungeonMaps";
import { warcraftDungeonQuests } from "@/lib/warcraftDungeonQuests";
import { groupWarcraftActivitiesByZone } from "@/lib/warcraftZones";
import { updateWarcraftDungeon, type CharacterSaveState } from "./actions";
import { WarcraftActivityHeader } from "./WarcraftActivityHeader";
import styles from "./warcraft.module.css";

function DungeonCheck({ groupId, player, character, dungeonId, dungeonName, completed }: { groupId: string; player: string; character: string; dungeonId: string; dungeonName: string; completed: boolean }) {
  const [state, action, pending] = useActionState<CharacterSaveState, FormData>(updateWarcraftDungeon, {});
  return <form action={action}>
    <input type="hidden" name="groupId" value={groupId} />
    <input type="hidden" name="player" value={player} />
    <input type="hidden" name="character" value={character} />
    <input type="hidden" name="dungeonId" value={dungeonId} />
    <input type="hidden" name="completed" value={String(!completed)} />
    <button type="submit" aria-label={`${completed ? "Undo clear for" : "Mark cleared for"} ${character || player} in ${dungeonName}`} disabled={pending} className={styles.dungeonCheck}>
      {pending ? "Saving…" : completed ? "Undo clear" : "Mark cleared"}
    </button>
    {state.error && <p role="alert">{state.error}</p>}
    <span className={styles.dungeonStatus} role="status">{state.success}</span>
  </form>;
}

function LocationPreview({ location }: { location: keyof typeof warcraftTerritoryByLocation }) {
  const [open, setOpen] = useState(false);
  const previewId = useId();
  const territory = warcraftTerritoryByLocation[location];
  const territoryLabel = territory === "Contested" ? "Contested · PvP" : `${territory} territory`;
  const slug = location === "Riverglades" ? "riverglades-map" : location.toLowerCase().replaceAll("'", "").replaceAll(" ", "-");
  return <div
    className={styles.dungeonLocationPreview}
    onPointerEnter={event => { if (event.pointerType === "mouse") setOpen(true); }}
    onPointerLeave={event => { if (event.pointerType === "mouse") setOpen(false); }}
  >
    <button
      type="button"
      className={styles.dungeonLocation}
      aria-label={`View ${location} map. ${territoryLabel}`}
      aria-expanded={open}
      aria-controls={previewId}
      onClick={() => setOpen(value => !value)}
      onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setOpen(true); }}
      onBlur={() => setOpen(false)}
      onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}
    >
      <span className={styles.dungeonLocationName}>{location}</span>
      <span className={styles.dungeonTerritory} data-territory={territory}>{territoryLabel}</span>
    </button>
    <div id={previewId} className={styles.dungeonLocationPopup} hidden={!open}>
      {open && <Image
        src={`/media/images/wow-forever/location-previews/${slug}.webp`}
        alt={`In-game map showing ${location}`}
        width={1120}
        height={800}
        sizes="(max-width: 639px) 85vw, 480px"
      />}
    </div>
  </div>;
}

export type DungeonCharacter = { groupId: string; player: string; character: string; completed: string[]; canEdit: boolean };
export type DungeonPlayer = { name: string; characters: DungeonCharacter[] };

type Dungeon = (typeof warcraftDungeons)[number];
const activityZones = groupWarcraftActivitiesByZone(warcraftDungeons, dungeon => dungeon.location);

function characterKey(character: DungeonCharacter) {
  return JSON.stringify([character.groupId, character.player, character.character]);
}

function DungeonIdentity({ character, owner, isAlt }: { character: DungeonCharacter; owner: string; isAlt: boolean }) {
  return <span className={styles.dungeonIdentity}>
    <strong>{character.character || "Character to be decided"}</strong>
    <small>{owner}{isAlt ? " · Alt" : ""}</small>
  </span>;
}

export function DungeonProgress({ players }: { players: DungeonPlayer[] }) {
  const characters = players.flatMap(player => player.characters.map((character, index) => ({ character, owner: player.name, isAlt: index > 0 })));
  const editable = characters.filter(({ character }) => character.canEdit);
  const renderDungeon = (dungeon: Dungeon) => {
    const cleared = characters.filter(({ character }) => character.completed.includes(dungeon.id));
    const unrecorded = characters.filter(({ character }) => !character.completed.includes(dungeon.id));
    const playersCleared = players.filter(player => player.characters.some(character => character.completed.includes(dungeon.id))).length;
    const headingId = `dungeon-${dungeon.id}`;
    const map = warcraftDungeonMap(dungeon.id);
    const quests = warcraftDungeonQuests[dungeon.id];
    return <article key={dungeon.id} className={styles.activityCard} aria-labelledby={headingId} data-territory={warcraftTerritoryByLocation[dungeon.location]}>
      <WarcraftActivityHeader
        headingId={headingId}
        title={dungeon.name}
        image={`/media/images/wow-forever/dungeons/${dungeon.id}.webp`}
        artOverlay={<a
          className={styles.dungeonMapLink}
          href={map.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`View dungeon map for ${dungeon.name} (opens in a new tab)`}
        >
          <span className={styles.dungeonMapFloor}>
            <Image src={map.image} alt="" width={1002} height={668} unoptimized referrerPolicy="no-referrer" />
          </span>
          <span className={styles.dungeonMapLabel}><Map size={14} aria-hidden="true" /> View map</span>
        </a>}
      >
        <span className={styles.activityCardLevel}>Level <strong>{dungeon.level}</strong></span>
        <LocationPreview location={dungeon.location} />
        {dungeon.status && <span className={styles.activityCardBadge}>{dungeon.status}</span>}
      </WarcraftActivityHeader>
      {characters.length > 0 && <div className={styles.dungeonResults}>
        <div className={styles.dungeonClears} data-has-clears={cleared.length > 0}>
          <h5 className={styles.activitySubhead}><span className={styles.dungeonStatusSeal} aria-hidden="true">✓</span><span>Cleared</span><span className={styles.dungeonTally}>{playersCleared} of {players.length} players</span></h5>
          {cleared.length
            ? <ul aria-label="Cleared characters">{cleared.map(entry => <li key={characterKey(entry.character)}><DungeonIdentity {...entry} /></li>)}</ul>
            : <p>No clears recorded yet.</p>}
        </div>
        <details className={styles.dungeonUnrecorded}>
          <summary className={styles.activitySubhead}>
            <span>{unrecorded.length} {unrecorded.length === 1 ? "character" : "characters"} without a recorded clear</span>
          </summary>
          {unrecorded.length
            ? <ul aria-label="Characters without a recorded clear">{unrecorded.map(entry => <li key={characterKey(entry.character)}><DungeonIdentity {...entry} /></li>)}</ul>
            : <p>Every listed character has cleared this dungeon.</p>}
        </details>
      </div>}
      <details className={styles.dungeonQuests}>
        <summary className={styles.activitySubhead}>Dungeon quests <span className={styles.dungeonQuestCount}>{quests.length}</span></summary>
        <ul aria-label={`Quests for ${dungeon.name}`}>
          {quests.map(([id, name, faction, pickup]) => <li key={id}>
            <div className={styles.dungeonQuestTitle}>
              <a href={`https://foreverchanges.pro/quest/${id}`} target="_blank" rel="noopener noreferrer">{name}</a>
              {faction && <span data-faction={faction}>{faction}</span>}
            </div>
            {pickup && <small>Pickup · {pickup}</small>}
          </li>)}
        </ul>
      </details>
      {editable.length > 0 && <details className={styles.dungeonEdit}>
        <summary className={styles.activitySubhead}>Update clears</summary>
        <ul aria-label="Editable characters">
          {editable.map(entry => <li key={characterKey(entry.character)}>
            <DungeonIdentity {...entry} />
            <DungeonCheck {...entry.character} dungeonId={dungeon.id} dungeonName={dungeon.name} completed={entry.character.completed.includes(dungeon.id)} />
          </li>)}
        </ul>
      </details>}
    </article>;
  };

  return <div className={styles.activityJournal}>
    {activityZones.map(([zone, dungeons]) => <section key={zone} className={styles.activityZone} aria-label={zone}>
      <h3 className={styles.activityZoneHeading}>{zone}</h3>
      {dungeons.map(renderDungeon)}
    </section>)}
  </div>;
}
