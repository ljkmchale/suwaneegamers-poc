import { readContent, writeContent } from "@/lib/contentFiles";
import type { WarcraftServiceStatus } from "./warcraftServiceStatus";
import { warcraftDungeonCharacterKey } from "./warcraftDungeonProgress";

export type WarcraftPet = { name: string; family: string; level: string; image: string; sourceUrl: string };
export type WarcraftPlayer = { name: string; ownerName?: string; hidden?: boolean; character: string; className: string; race?: string; specialization?: string; professions?: string; professionRanks?: string; faction?: string; gender?: string; level: string; image?: string; armoryUrl?: string; ownerProfileId?: string; rosterOnly?: true; pet?: WarcraftPet };
export type WarcraftNight = { id: string; date: string; title: string; notes: string };
export type WarcraftGuild = { nominations: { id: string; name: string; nominatedBy: string }[]; votes: Record<string, string> };
export type WarcraftGroup = { dungeonCompletions?: Record<string, string[]>; id: string; name: string; partyName?: string; objective?: string; guild?: WarcraftGuild; discordUrl: string; members: Record<string, string>; players: WarcraftPlayer[]; nights: WarcraftNight[] };
export type WarcraftHub = { groups?: WarcraftGroup[]; serviceStatus?: WarcraftServiceStatus; schedule: string; nextNight: string; realm: string; faction: string; objective: string; players: WarcraftPlayer[]; nights: WarcraftNight[] };

export const warcraftAltGroupId = "group-b";

const initial: WarcraftHub = {
  schedule: "About once a week · day and time to be decided",
  nextNight: "First game night to be decided",
  realm: "To be decided", faction: "To be decided",
  objective: "Choose our realm and faction, create our characters, and begin the adventure together.",
  players: [
    { name: "Chip", character: "", className: "Paladin (tentative)", level: "" },
    { name: "Lesley", character: "", className: "Druid (tentative)", level: "" },
    { name: "Sean", character: "", className: "Undecided", level: "" },
    { name: "Larry", character: "", className: "Mage", level: "" },
    { name: "Emma", character: "", className: "Hunter or Rogue", level: "" },
    { name: "Ty", character: "", className: "Undecided", level: "" },
  ],
  nights: [],
};

// Read old combined class strings without requiring a live-data migration.
export function separateWarcraftDetails(player: WarcraftPlayer): WarcraftPlayer {
  const [className, ...details] = player.className.split(" · ");
  const professions = details.filter(value => /Tailoring|Enchanting|Leatherworking|Skinning/.test(value));
  const faction = details.find(value => /^(Alliance|Horde)$/.test(value));
  const gender = details.find(value => /^(Female|Male)$/.test(value));
  const other = details.filter(value => value !== faction && value !== gender && !professions.includes(value));
  return { ...player, className: [className, ...other].join(" · "), professions: player.professions ?? professions.join(" / "), faction: player.faction ?? faction, gender: player.gender ?? gender };
}

// Presentation only: keep hidden players and their memberships in stored data.
export function visibleWarcraftPlayers(players: WarcraftPlayer[]): WarcraftPlayer[] {
  return players.filter(player => !player.hidden);
}

export function warcraftPlayerOwner(group: WarcraftGroup, player: WarcraftPlayer) {
  return player.ownerProfileId ?? Object.keys(group.members).find(id => group.members[id] === player.name);
}

export function ownsWarcraftPlayer(group: WarcraftGroup, player: WarcraftPlayer, profileId?: string, mainGroup?: WarcraftGroup): boolean {
  if (!profileId || warcraftPlayerOwner(group, player) !== profileId) return false;
  return !!group.members[profileId] || (group.id === warcraftAltGroupId && !!mainGroup?.members[profileId]);
}

export function warcraftRoster(group: WarcraftGroup, altGroup?: WarcraftGroup) {
  const visible = visibleWarcraftPlayers(group.players);
  const primaryNames = new Set(visible.filter(player => !player.ownerProfileId).map(player => player.name));
  const alternatesByName = new Map<string, { player: WarcraftPlayer; group: WarcraftGroup }[]>();
  const unassigned: { player: WarcraftPlayer; group: WarcraftGroup }[] = [];
  const addAlternate = (ownerName: string, player: WarcraftPlayer, source: WarcraftGroup) => {
    const alternates = alternatesByName.get(ownerName) ?? [];
    alternates.push({ player, group: source });
    alternatesByName.set(ownerName, alternates);
  };
  const primary = visible.filter(player => {
    const ownerName = player.ownerProfileId ? group.members[player.ownerProfileId] : undefined;
    if (!ownerName || !primaryNames.has(ownerName)) return true;
    addAlternate(ownerName, player, group);
    return false;
  });
  if (group.id === "group-a" && altGroup?.id === warcraftAltGroupId) {
    for (const player of visibleWarcraftPlayers(altGroup.players)) {
      if (!player.character.trim()) continue;
      const owner = warcraftPlayerOwner(altGroup, player);
      const ownerName = owner ? group.members[owner] : undefined;
      if (ownerName && primaryNames.has(ownerName)) addAlternate(ownerName, player, altGroup);
      else unassigned.push({ player, group: altGroup });
    }
  }
  return { cards: primary.map(player => ({ player, alternates: alternatesByName.get(player.name) ?? [] })), unassigned };
}

// Everything that describes the character itself. Who owns the entry, and its place on the roster, never moves.
const characterFields = ["character", "className", "race", "specialization", "professions", "professionRanks", "faction", "gender", "level", "image", "armoryUrl", "pet"] as const;

/**
 * Make an alt its owner's main character and demote the current main to an alt in its place.
 * The two roster entries trade character details; each keeps its owner, visibility and slot, so
 * the party roster, ownership checks and armory sync need no changes. Dungeon clears follow the characters.
 */
export function swapWarcraftMain(hub: WarcraftHub, altGroupId: string, altName: string): { error: string } | { newMain: string; oldMain: string } {
  const groups = warcraftGroups(hub);
  hub.groups = groups;
  const mainGroup = groups.find(group => group.id === "group-a");
  const altGroup = groups.find(group => group.id === altGroupId);
  const alt = altGroup?.players.find(player => player.name === altName);
  if (!mainGroup || !altGroup || !alt) return { error: "Alternate character not found." };
  if (alt.hidden) return { error: "Restore this alt before making it your main." };
  if (!alt.character.trim()) return { error: "Name this character before making it your main." };
  const ownerId = warcraftPlayerOwner(altGroup, alt);
  const ownerName = ownerId ? mainGroup.members[ownerId] : undefined;
  const main = ownerName ? mainGroup.players.find(player => player.name === ownerName && !player.ownerProfileId) : undefined;
  if (!ownerName || !main) return { error: "This alt has no main character to swap with." };
  if (main === alt) return { error: "That character is already the main." };

  const oldMain = main.character.trim();
  const newMain = alt.character.trim();
  const mainDetails = Object.fromEntries(characterFields.map(key => [key, main[key]]));
  const altDetails = Object.fromEntries(characterFields.map(key => [key, alt[key]]));

  // Dungeon clears: the main is credited by player name (older records) or character key, an alt by character key.
  const mainKey = warcraftDungeonCharacterKey(oldMain);
  const altKey = warcraftDungeonCharacterKey(newMain);
  for (const dungeon of new Set([...Object.keys(mainGroup.dungeonCompletions ?? {}), ...Object.keys(altGroup.dungeonCompletions ?? {})])) {
    const mainList = new Set(mainGroup.dungeonCompletions?.[dungeon] ?? []);
    const altList = altGroup === mainGroup ? mainList : new Set(altGroup.dungeonCompletions?.[dungeon] ?? []);
    const oldMainDone = !!oldMain && (mainList.has(mainKey) || mainList.has(main.name));
    const newMainDone = altList.has(altKey) || altList.has(alt.name);
    mainList.delete(mainKey); mainList.delete(main.name); altList.delete(altKey); altList.delete(alt.name);
    if (newMainDone) mainList.add(altKey);
    if (oldMainDone) altList.add(mainKey);
    if (mainList.size || mainGroup.dungeonCompletions?.[dungeon]) (mainGroup.dungeonCompletions ??= {})[dungeon] = [...mainList];
    if (altGroup !== mainGroup && (altList.size || altGroup.dungeonCompletions?.[dungeon])) (altGroup.dungeonCompletions ??= {})[dungeon] = [...altList];
  }

  for (const key of characterFields) {
    delete (main as Record<string, unknown>)[key];
    delete (alt as Record<string, unknown>)[key];
  }
  Object.assign(main, altDetails);
  if (oldMain) Object.assign(alt, mainDetails, { name: oldMain });
  else altGroup.players.splice(altGroup.players.indexOf(alt), 1);
  for (const player of [main, alt]) for (const key of characterFields) if (player[key] === undefined) delete (player as Record<string, unknown>)[key];
  return { newMain, oldMain };
}

export function getWarcraftHub(): WarcraftHub {
  try {
    const hub = readContent<WarcraftHub>("wow-forever.json");
    hub.players = hub.players.map(separateWarcraftDetails);
    if (hub.groups) hub.groups = hub.groups.map(group => ({ ...group, players: group.players.map(separateWarcraftDetails) }));
    return hub;
  }
  catch { return structuredClone(initial); }
}
export function saveWarcraftHub(hub: WarcraftHub) { writeContent("wow-forever.json", hub); }

export const warcraftGroupAMembers: Record<string, string> = {
  "390a0a45aadcfeb14b33989c": "Larry", "b2f082fa8ccad583d3523435": "Chip",
  "84a012426ea6409e052ac880": "Lesley", "c71df713027bb52bfb23ac72": "Sean",
  "a4ac974e235cb8705e5e2824": "Emma", "3ef235a3385aca5bfff5f0e5": "Ty",
};

// Upgrade the single-party document in memory; persist through the normal DB/file writer.
export function warcraftGroups(hub: WarcraftHub): WarcraftGroup[] {
  const groups = hub.groups ?? [{ id: "group-a", name: "Group A", discordUrl: "https://discord.com/channels/319954674188943362/325247957932834816", members: { ...warcraftGroupAMembers }, players: hub.players, nights: hub.nights }, { id: "group-b", name: "Group B", discordUrl: "https://discord.com/channels/319954674188943362/1562913577373925478", members: {}, players: [], nights: [] }];
  return groups.map((group, index) => ({ ...group, partyName: group.partyName?.trim() || ["Azeroth Adventurers", "Azeroth Explorers"][index] || `Adventure party ${index + 1}` }));
}
