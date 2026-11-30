import type { WarcraftGroup, WarcraftPlayer } from "./wowForever";

export function warcraftDungeonCharacterKey(character: string) {
  return `character:${character.trim().replace(/\s+/g, " ").toLowerCase()}`;
}

export function completedWarcraftDungeons(group: WarcraftGroup, player: WarcraftPlayer) {
  const key = warcraftDungeonCharacterKey(player.character);
  return Object.entries(group.dungeonCompletions ?? {})
    .filter(([, players]) => players.includes(key) || players.includes(player.name))
    .map(([dungeon]) => dungeon);
}
