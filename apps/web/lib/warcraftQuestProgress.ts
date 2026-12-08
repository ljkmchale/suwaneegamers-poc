import { blizzardCredentials, getBlizzardToken } from "@/lib/blizzardAuth";
import catalog from "@/lib/warcraftQuestCatalog/areas.json";
import chains from "@/lib/warcraftQuestCatalog/chains.json";
import links from "@/lib/warcraftQuestCatalog/links.json";
import { warcraftDungeonQuests } from "@/lib/warcraftDungeonQuests";

type BlizzardQuest = { id: number; name: string };
type QuestChainStep = { id: number; name: string; step: number; total: number; ordered?: boolean; skill?: string; otherAreas?: string[] };
type QuestLinks = { before?: BlizzardQuest[]; after?: BlizzardQuest[] };
export type WarcraftQuest = BlizzardQuest & { completed: boolean; chain?: QuestChainStep; skill?: string; related?: QuestLinks };
type CharacterProfile = {
  id: number;
  name: string;
  surname?: string;
  race: { id: number };
  character_class: { id: number };
  faction?: { type?: string };
};
export type WarcraftDungeonQuestProgress = {
  faction?: "Alliance" | "Horde";
  active: number[];
  completed: number[];
  earlierSteps: Record<number, BlizzardQuest>;
};

export type WarcraftQuestProgress = {
  completed: number;
  areas: { name: string; completed: number; total: number; quests: WarcraftQuest[] }[];
  unassigned: WarcraftQuest[];
};

type CatalogQuest = [id: number, races: number, classes: number, excluded: number, title: string, skill?: string];
type CatalogChain = { name: string; ids: number[]; titles: string[]; ordered?: boolean; skill?: string };
const questAreas = Object.entries(catalog) as [string, CatalogQuest[]][];
const areaByQuest = new Map(questAreas.flatMap(([area, quests]) => quests.map(([id]) => [id, area] as const)));
const nameByQuest = new Map(questAreas.flatMap(([, quests]) => quests.map(([id, , , , title]) => [id, title] as const)));
const chainByQuest = new Map<number, QuestChainStep>((chains as CatalogChain[]).flatMap(({ name, ids, ordered, skill }) => {
  const areas = [...new Set(ids.flatMap(id => areaByQuest.get(id) ?? []))];
  return ids.map((id, index) => [id, {
    id: ids[0], name, step: index + 1, total: ids.length, ordered, skill,
    otherAreas: areas.length > 1 ? areas.filter(area => area !== areaByQuest.get(id)) : undefined,
  }]);
}));
const chainByStart = new Map((chains as CatalogChain[]).map(chain => [chain.ids[0], chain]));
const relatedByQuest = links as Record<number, { before?: number[]; after?: number[] }>;
const dungeonQuestIds = new Set(Object.values(warcraftDungeonQuests).flatMap(quests => quests.map(([id]) => id)));

function allowed(mask: number, id: number) {
  return !mask || Boolean(BigInt(mask) & (1n << BigInt(id - 1)));
}

// Forever's two Skyborne race IDs use bits 32 and 33 in the quest masks.
const raceMaskPosition = (id: number) => id === 95 ? 33 : id === 96 ? 34 : id;

function questEntry(id: number, name: string, completed: boolean, skill?: string): WarcraftQuest {
  const relations = relatedByQuest[id];
  const names = (ids?: number[]) => ids?.map(id => ({ id, name: nameByQuest.get(id) ?? `Quest #${id}` }));
  const related = relations && { before: names(relations.before), after: names(relations.after) };
  return { id, name, completed, chain: chainByQuest.get(id), skill, related };
}

export function summarizeQuestProgress(completions: BlizzardQuest[], raceId: number, classId: number): WarcraftQuestProgress {
  const done = new Map(completions.map(quest => [quest.id, quest]));
  const unassigned = [...done.values()]
    .filter(quest => !areaByQuest.has(quest.id))
    .map(({ id, name }) => questEntry(id, name, true));
  const areas = questAreas.flatMap(([name, rows]) => {
    const quests: WarcraftQuest[] = [];
    let total = 0;
    let completed = 0;
    for (const [id, races, classes, excluded, title, skill] of rows) {
      const finished = done.get(id);
      if (!excluded && allowed(races, raceMaskPosition(raceId)) && allowed(classes, classId)) {
        total++;
        if (finished) completed++;
      } else if (!finished) continue;
      quests.push(questEntry(id, title, !!finished, skill));
    }
    return quests.length ? [{ name, completed, total, quests }] : [];
  });
  return { completed: done.size, areas, unassigned };
}

function characterSlug(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "-");
}

export async function loadWarcraftQuestProgress(character: string): Promise<WarcraftQuestProgress & { dungeon?: WarcraftDungeonQuestProgress }> {
  const auth = blizzardCredentials();
  if (!auth) throw new Error("Blizzard credentials unavailable");
  const slug = characterSlug(character);
  const token = await getBlizzardToken(auth);
  const base = `https://us.api.blizzard.com/profile/wow/character/${encodeURIComponent(slug)}`;
  const load = async (suffix: string) => {
    const response = await fetch(`${base}${suffix}?namespace=profile-forever-us&locale=en_US`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Blizzard character request returned ${response.status}`);
    return response.json();
  };
  const [profile, progress, log] = await Promise.all([
    load("") as Promise<CharacterProfile>,
    load("/quests/completed") as Promise<{ character?: { id?: number }; quests?: BlizzardQuest[] }>,
    load("/quests").catch(() => undefined) as Promise<{ character?: { id?: number }; in_progress?: BlizzardQuest[] } | undefined>,
  ]);
  if (!profile.id || progress.character?.id !== profile.id ||
      characterSlug([profile.name, profile.surname].filter(Boolean).join(" ")) !== slug ||
      !Number.isInteger(profile.race?.id) || profile.race.id < 1 ||
      !Number.isInteger(profile.character_class?.id) || profile.character_class.id < 1 ||
      !Array.isArray(progress.quests) ||
      progress.quests.some(quest => !Number.isSafeInteger(quest?.id) || typeof quest.name !== "string")) {
    throw new Error("Blizzard returned incomplete or mismatched quest data");
  }
  const result = summarizeQuestProgress(progress.quests, profile.race.id, profile.character_class.id);
  if (log?.character?.id !== profile.id || !Array.isArray(log.in_progress) ||
      log.in_progress.some(quest => !Number.isSafeInteger(quest?.id))) return result;
  const active = new Set(log.in_progress.map(quest => quest.id));
  const completed = new Set(progress.quests.map(quest => quest.id));
  const earlierSteps: WarcraftDungeonQuestProgress["earlierSteps"] = {};
  for (const id of dungeonQuestIds) {
    const step = chainByQuest.get(id);
    const chain = step && chainByStart.get(step.id);
    if (!step || !chain || chain.ordered === false || active.has(id) || completed.has(id)) continue;
    const earlier = chain.ids.slice(0, step.step - 1).findIndex(questId => !completed.has(questId));
    if (earlier >= 0) earlierSteps[id] = { id: chain.ids[earlier], name: chain.titles[earlier] };
  }
  const faction = profile.faction?.type === "ALLIANCE" ? "Alliance" : profile.faction?.type === "HORDE" ? "Horde" : undefined;
  return { ...result, dungeon: {
    faction,
    active: [...active].filter(id => dungeonQuestIds.has(id)),
    completed: [...completed].filter(id => dungeonQuestIds.has(id)),
    earlierSteps,
  } };
}
