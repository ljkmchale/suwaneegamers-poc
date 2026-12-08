import { blizzardCredentials, getBlizzardToken } from "@/lib/blizzardAuth";
import { warcraftDungeons } from "@/lib/warcraftDungeons";
import catalog from "@/lib/warcraftGearCatalog/items.json";

type Stats = Record<string, number | undefined>;
type Source = { kind: string; target: string; zone: string; faction?: number };
type GearItem = {
  id: number; name: string; type: number; level: number; itemLevel?: number;
  armor?: number; weapon?: number; hand?: number; ranged?: number; faction?: number;
  classes?: number[]; dps?: number; stats?: Stats; sources: Source[];
};
type EquippedItem = {
  item?: { id?: number }; name: string; slot: { type: string };
  item_subclass?: { id: number }; inventory_type?: { type: string };
  stats?: { type?: { type: string }; value: number }[];
  armor?: { value: number }; weapon?: { dps?: { value: number } };
  set?: { item_set?: { id: number } };
};
export type GearChallenge = {
  slot: string; current?: string; item: string; itemId: number; source: string; gains: string[];
  requiredLevel: number; equippedKey?: string; itemLevel?: number; targetLevel?: number;
};
type EquippedGearOption = { key: string; id?: number; name: string; slot: string; upgrade?: GearChallenge };
export type GearChallenges = {
  build: string; characterLevel: number; equippedItems: EquippedGearOption[]; challenges: GearChallenge[];
};

function equippedId({ item }: EquippedItem) {
  return typeof item?.id === "number" && Number.isSafeInteger(item.id) && item.id > 0 ? item.id : undefined;
}

function equippedKey(item: EquippedItem) {
  return JSON.stringify([item.slot.type, equippedId(item) ?? item.name.trim().toLowerCase()]);
}

// WoWSims UIItem's type, weapon, ranged and stat enums, pinned with the gear extract.
const slots = [
  ["HEAD"], ["NECK"], ["SHOULDER"], ["BACK"], ["CHEST"], ["WRIST"], ["HANDS"], ["WAIST"],
  ["LEGS"], ["FEET"], ["FINGER_1", "FINGER_2"], ["TRINKET_1", "TRINKET_2"],
  ["MAIN_HAND", "OFF_HAND"], ["RANGED"],
];
const slotNames: Record<string, string> = {
  HEAD: "Head", NECK: "Neck", SHOULDER: "Shoulders", BACK: "Back", CHEST: "Chest", WRIST: "Wrists",
  HANDS: "Hands", WAIST: "Waist", LEGS: "Legs", FEET: "Feet", FINGER_1: "Ring 1", FINGER_2: "Ring 2",
  TRINKET_1: "Trinket 1", TRINKET_2: "Trinket 2", MAIN_HAND: "Main hand", OFF_HAND: "Off hand", RANGED: "Ranged",
};
const attributes: Record<string, [string, ...string[]]> = {
  0: ["Strength", "STRENGTH"], 1: ["Agility", "AGILITY"], 2: ["Stamina", "STAMINA"],
  3: ["Intellect", "INTELLECT"], 4: ["Healing power", "SPELL_HEALING_DONE", "SPELL_POWER"],
  5: ["Spell damage", "SPELL_DAMAGE_DONE", "SPELL_POWER"], 6: ["Arcane damage", "ARCANE_SPELL_DAMAGE"],
  7: ["Fire damage", "FIRE_SPELL_DAMAGE"], 8: ["Frost damage", "FROST_SPELL_DAMAGE"],
  9: ["Holy damage", "HOLY_SPELL_DAMAGE"], 10: ["Nature damage", "NATURE_SPELL_DAMAGE"],
  11: ["Shadow damage", "SHADOW_SPELL_DAMAGE"], 13: ["Spirit", "SPIRIT"], 14: ["Attack power", "ATTACK_POWER"],
  15: ["Attack power for ranged attacks", "RANGED_ATTACK_POWER", "ATTACK_POWER"], 16: ["Feral attack power", "FERAL_ATTACK_POWER"],
  17: ["Hit rating", "HIT_RATING"], 18: ["Crit rating", "CRIT_RATING"], 19: ["Haste rating", "HASTE_RATING"],
  20: ["Armor penetration", "ARMOR_PENETRATION_RATING"], 21: ["Expertise", "EXPERTISE_RATING"],
  22: ["Defense", "DEFENSE_SKILL_RATING", "DEFENSE_RATING"], 23: ["Block rating", "BLOCK_RATING"],
  24: ["Block value", "BLOCK_VALUE"], 25: ["Dodge rating", "DODGE_RATING"], 26: ["Parry rating", "PARRY_RATING"],
  27: ["Armor"], 29: ["Health", "HEALTH"], 30: ["Mana", "MANA"], 31: ["Mana per 5 sec", "MANA_REGENERATION"],
  dps: ["Weapon DPS"],
};
const melee: Stats = { 0: 1, 1: 0.8, 2: 0.35, 14: 0.5, 17: 1.1, 18: 0.9, 19: 0.8, 20: 0.35, 21: 0.8, dps: 4 };
const caster: Stats = { 2: 0.35, 3: 1, 5: 0.9, 13: 0.5, 17: 0.8, 18: 0.75, 19: 0.75, 31: 0.7 };
const healer: Stats = { 2: 0.35, 3: 1, 4: 0.9, 13: 0.7, 18: 0.45, 19: 0.65, 31: 1.4 };
const tank: Stats = { ...melee, 2: 1.5, 22: 1.5, 23: 0.8, 24: 0.65, 25: 1.05, 26: 1.05, 27: 0.05, 29: 0.15, dps: 2.5 };
const hunter: Stats = { 1: 1.6, 2: 0.35, 3: 0.35, 15: 0.65, 17: 1.2, 18: 1, 19: 0.8 };
const feral: Stats = { ...melee, 1: 1.3, 2: 0.8, 16: 0.5, dps: 0 };

type Build = { classId: number; level: number; faction: number; talent: string };
function statWeights({ classId, talent, level }: Build, slot: string): Stats {
  if (slot === "RANGED" && [5, 8, 9].includes(classId)) {
    return { ...caster, dps: level < 30 ? 3 : 1 };
  }
  if (classId === 3) return slot === "RANGED" ? { ...hunter, dps: 5 } : hunter;
  if (classId === 4) return { ...melee, 1: 1.4, dps: slot === "RANGED" ? 0 : slot === "OFF_HAND" ? 2 : 4 };
  if (classId === 1 && slot === "RANGED") return { ...melee, dps: 0 };
  if (classId === 11 && talent.includes("feral")) return feral;
  if ((classId === 5 && !talent.includes("shadow")) || /holy|restoration/.test(talent)) return healer;
  if (talent.includes("protection")) return tank;
  if ([1, 2].includes(classId) || talent.includes("enhancement")) return melee;
  const school = talent.includes("frost") ? 8 : talent.includes("fire") ? 7 : talent.includes("arcane") ? 6
    : talent.includes("shadow") || classId === 9 ? 11 : classId === 7 || classId === 11 ? 10 : undefined;
  return school ? { ...caster, [school]: 0.85 } : caster;
}

// Blizzard subclass IDs by WoWSims melee weapon type and handedness.
const subclasses: Record<number, [number, number?]> = {
  1: [0, 1], 2: [15], 3: [13], 4: [4, 5], 5: [0], 6: [6, 6], 8: [10, 10], 9: [7, 8],
};
const proficiencies: Record<number, number[]> = {
  1: [0, 1, 4, 5, 6, 7, 8, 10, 13, 15], 2: [0, 1, 4, 5, 6, 7, 8], 3: [0, 1, 6, 7, 8, 10, 13, 15],
  4: [4, 7, 13, 15], 5: [4, 10, 15], 7: [0, 1, 4, 5, 10, 13, 15],
  8: [7, 10, 15], 9: [7, 10, 15], 11: [4, 5, 10, 13, 15],
};
const rangedTypes: Record<number, number[]> = {
  1: [1, 2, 3, 4], 2: [7], 3: [1, 2, 3], 4: [1, 2, 3, 4], 5: [5], 7: [8], 8: [5], 9: [5], 11: [6],
};
const dungeonNames: Record<string, string> = {
  "The Hall of Thanes": "Hall of Thanes", "The Temple of Atal'Hakkar": "Sunken Temple",
};

function acquisition(item: GearItem, { level, faction }: Build) {
  for (const source of item.sources) {
    if (source.kind === "vendor") {
      if (!source.faction || source.faction === faction) return `buying it from ${source.target} in ${source.zone}`;
      continue;
    }
    const dungeon = warcraftDungeons.find(entry => entry.name === (dungeonNames[source.zone] ?? source.zone));
    if (!dungeon || dungeon.status === "New · Coming later" || level < parseInt(dungeon.level, 10)) continue;
    if ((dungeon.id === "ragefire-chasm" && faction !== 2) ||
        (["the-stockade", "hall-of-thanes"].includes(dungeon.id) && faction !== 1)) continue;
    return `defeating ${source.target} in ${dungeon.name} for a chance at the drop`;
  }
}

function fitsSlot(item: GearItem, slot: string, equipped: Map<string, EquippedItem>, build: Build) {
  const { classId, level, talent } = build;
  if (item.type === 14) return rangedTypes[classId]?.includes(item.ranged ?? 0);
  if (item.type !== 13) {
    const maxArmor = [1, 2].includes(classId) ? (level >= 40 ? 4 : 3)
      : [3, 7].includes(classId) ? (level >= 40 ? 3 : 2) : [4, 11].includes(classId) ? 2 : 1;
    return (item.armor ?? 0) <= maxArmor;
  }
  const main = equipped.get("MAIN_HAND");
  const off = equipped.get("OFF_HAND");
  const twoHanded = item.hand === 4;
  if (slot === "OFF_HAND") {
    if (!main || main.inventory_type?.type === "TWOHWEAPON" || twoHanded || item.hand === 1) return false;
    if (item.weapon === 7) return [1, 2, 7].includes(classId) && (!off || off.inventory_type?.type === "SHIELD");
    if (item.weapon === 5) return !off || off.inventory_type?.type === "HOLDABLE";
    if (!off || off.inventory_type?.type !== "WEAPON" && off.inventory_type?.type !== "WEAPONOFFHAND") return false;
  } else {
    if ([5, 7].includes(item.weapon ?? 0) || item.hand === 3 ||
        (twoHanded && (off || talent.includes("protection")))) return false;
    if (main && twoHanded !== (main.inventory_type?.type === "TWOHWEAPON")) return false;
  }
  const subclass = subclasses[item.weapon ?? 0]?.[twoHanded ? 1 : 0];
  if (subclass === undefined || !proficiencies[classId]?.includes(subclass)) return false;
  if (subclass === 6 && level < 20) return false;
  // Preserve a rogue's dagger setup and avoid unverified talent-gated Shaman proficiencies.
  if (classId === 4 && slot === "MAIN_HAND" && main && (subclass === 15) !== (main.item_subclass?.id === 15)) return false;
  return classId !== 7 || !twoHanded || ![1, 5].includes(subclass) || main?.item_subclass?.id === subclass;
}

function equipmentStats(item?: EquippedItem): Stats {
  if (!item) return {};
  const live = new Map(item.stats?.flatMap(stat => stat?.type?.type && Number.isFinite(stat.value)
    ? [[stat.type.type, stat.value] as const] : []));
  return {
    ...Object.fromEntries(Object.entries(attributes).map(([stat, [, ...keys]]) =>
      [stat, keys.reduce((sum, key) => sum + (live.get(key) ?? 0), 0)])),
    27: item.armor?.value,
    dps: item.weapon?.dps?.value,
  };
}

export function recommendWarcraftGear(
  build: Build, items: EquippedItem[], candidates: GearItem[] = catalog, levelsAhead = 0,
): GearChallenge[] {
  const targetBuild = { ...build, level: build.level + levelsAhead };
  const equipped = new Map(items.map(item => [item.slot.type, item]));
  const itemIds = new Set(items.map(equippedId));
  const names = new Set(items.map(item => item.name));
  const bySlot = new Map<string, { score: number; empty: boolean; challenge: GearChallenge }>();
  for (const item of candidates) {
    if (item.level > targetBuild.level || itemIds.has(item.id) || names.has(item.name) ||
        (item.faction && item.faction !== build.faction) ||
        (item.classes?.length && !item.classes.includes(build.classId))) continue;
    const source = acquisition(item, targetBuild);
    if (!source) continue;
    for (const slot of slots[item.type - 1] ?? []) {
      if (!fitsSlot(item, slot, equipped, targetBuild)) continue;
      const current = equipped.get(slot);
      const setId = current?.set?.item_set?.id;
      if (setId && items.some(other => other !== current && other.set?.item_set?.id === setId)) continue;
      const currentStats = equipmentStats(current);
      const stats = { ...item.stats, dps: item.dps } as Stats;
      const weights = statWeights(build, slot);
      const deltas = Object.entries(weights).map(([stat, weight]) => {
        const delta = (stats[stat] ?? 0) - (currentStats[stat] ?? 0);
        return { stat, delta, value: delta * (weight ?? 0) };
      });
      const gain = deltas.reduce((sum, change) => sum + change.value, 0);
      if (gain < (current ? 2 : 3)) continue;
      // Favor level-appropriate targets among items with similar gains for this build.
      const score = gain * (0.8 + 0.2 * item.level / targetBuild.level);
      const previous = bySlot.get(slot);
      if (previous && (score < previous.score ||
          (score === previous.score && (item.itemLevel ?? 0) <= (previous.challenge.itemLevel ?? 0)))) continue;
      const gains = deltas.filter(change => change.value > 0.15).sort((a, b) => b.value - a.value)
        .slice(0, 2).map(({ stat, delta }) => `+${Number(delta.toFixed(1))} ${attributes[stat][0]}`);
      bySlot.set(slot, { score, empty: !current, challenge: {
        slot: slotNames[slot], current: current?.name, item: item.name, itemId: item.id, source, gains,
        equippedKey: current ? equippedKey(current) : undefined,
        itemLevel: item.itemLevel, requiredLevel: item.level,
        targetLevel: levelsAhead ? targetBuild.level : undefined,
      } });
    }
  }
  return [...bySlot.values()].sort((a, b) => Number(a.empty) - Number(b.empty) || b.score - a.score)
    .map(({ challenge }) => challenge);
}

function browseChallenges(challenges: GearChallenge[]) {
  const seen = new Set<number>();
  const result: GearChallenge[] = [];
  for (const challenge of challenges) {
    if (seen.has(challenge.itemId)) continue;
    seen.add(challenge.itemId);
    result.push(challenge);
    if (result.length === 8) break;
  }
  return result;
}

type BlizzardCharacter = { id: number; name: string; surname?: string; level: number;
  faction?: { type: string }; character_class: { id: number; name: string }; ruleset?: { name: string } };
type BlizzardEquipment = { character?: { id: number }; equipped_items?: EquippedItem[] };
type BlizzardSpecializations = { character?: { id: number }; specialization_groups?: {
  is_active: boolean; specializations: { specialization_name: string; spent_points: number }[];
}[] };
const slugOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, "-");

export async function loadWarcraftGearChallenges(character: string, ruleset?: string): Promise<GearChallenges> {
  const auth = blizzardCredentials();
  if (!auth) throw new Error("Blizzard credentials unavailable");
  const token = await getBlizzardToken(auth);
  const slug = slugOf(character);
  const base = `https://us.api.blizzard.com/profile/wow/character/${encodeURIComponent(slug)}`;
  async function load<T>(path: string): Promise<T> {
    const response = await fetch(`${base}${path}?namespace=profile-forever-us&locale=en_US`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`Blizzard character ${path || "summary"} returned ${response.status}`);
    return response.json();
  }
  const [profile, gear, talents] = await Promise.all([
    load<BlizzardCharacter>(""), load<BlizzardEquipment>("/equipment"), load<BlizzardSpecializations>("/specializations"),
  ]);
  const faction = profile.faction?.type === "ALLIANCE" ? 1 : profile.faction?.type === "HORDE" ? 2 : 0;
  const classId = profile.character_class?.id;
  if (!profile.id || slugOf([profile.name, profile.surname].filter(Boolean).join(" ")) !== slug ||
      (ruleset && profile.ruleset?.name !== ruleset) || gear.character?.id !== profile.id ||
      talents.character?.id !== profile.id || !Number.isInteger(profile.level) || profile.level < 1 ||
      !faction || !proficiencies[classId] || !Array.isArray(gear.equipped_items) ||
      gear.equipped_items.some(item => typeof item?.slot?.type !== "string" || typeof item.name !== "string" || !item.name.trim())) {
    throw new Error("Blizzard returned incomplete or mismatched character gear");
  }
  const active = talents.specialization_groups?.find(group => group.is_active);
  const talent = [...(active?.specializations ?? [])].sort((a, b) => b.spent_points - a.spent_points)[0];
  const tree = talent?.spent_points ? talent.specialization_name : "";
  const build = { classId, level: profile.level, faction, talent: tree.toLowerCase() };
  const currentChallenges = recommendWarcraftGear(build, gear.equipped_items);
  const challenges = currentChallenges.length || build.level >= 60 ? currentChallenges
    : recommendWarcraftGear(build, gear.equipped_items, catalog, Math.min(3, 60 - build.level));
  const upgrades = new Map(challenges.map(challenge => [challenge.equippedKey, challenge]));
  const equippedItems = gear.equipped_items.filter(item => Object.hasOwn(slotNames, item.slot.type)).map(item => {
    const key = equippedKey(item);
    return { key, id: equippedId(item), name: item.name, slot: slotNames[item.slot.type], upgrade: upgrades.get(key) };
  });
  return {
    build: [tree, profile.character_class.name].filter(Boolean).join(" "),
    characterLevel: build.level,
    equippedItems,
    challenges: browseChallenges(challenges),
  };
}
