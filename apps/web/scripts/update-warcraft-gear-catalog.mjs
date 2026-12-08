import { mkdir, writeFile } from "node:fs/promises";

const revision = "15cfae0197357efa82da3433d92069023f35f8f7";
const root = `https://raw.githubusercontent.com/wowsims/forever/${revision}/`;
const destination = new URL("../lib/warcraftGearCatalog/", import.meta.url);

async function download(path) {
  const response = await fetch(root + path, { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`WoWSims ${path} returned ${response.status}`);
  return response;
}

// Only ordinary vendors in friendly or shared hubs. Rank and reputation gear
// needs character-specific unlock checks before it can be shown here.
const vendorTerritory = new Map([
  ...[1, 12, 38, 141, 148, 1537, 1519, 1657, 3524, 3557].map(id => [id, 1]),
  ...[14, 17, 85, 215, 1497, 1637, 1638, 3430, 3487].map(id => [id, 2]),
  ...[33, 71, 75, 440, 618].map(id => [id, 0]),
]);

const [db, leftover, license] = await Promise.all([
  download("assets/database/db.json").then(response => response.json()),
  download("assets/database/leftover_db.json").then(response => response.json()),
  download("LICENSE").then(response => response.text()),
]);
const zones = new Map([...db.zones, ...leftover.zones].map(zone => [zone.id, zone.name]));
const npcs = new Map([...db.npcs, ...leftover.npcs].map(npc => [npc.id, npc.name]));
const items = new Map([...leftover.items, ...db.items].map(item => [item.id, item]));
const catalog = [];
for (const item of items.values()) {
  const base = item.scalingOptions?.["0"];
  if (!base || item.phase !== 1 || item.requiredProfession || item.randomSuffixOptions?.length ||
      item.type < 1 || item.type > 14 || item.quality < 1) continue;
  const sources = [];
  for (const { drop, soldBy } of item.sources ?? []) {
    if (drop?.difficulty === 1 && !drop.category && npcs.has(drop.npcId) && zones.has(drop.zoneId)) {
      sources.push({ kind: "drop", target: npcs.get(drop.npcId), zone: zones.get(drop.zoneId) });
    }
    if (soldBy?.npcName && item.quality === 1 && !item.setId && base.ilvl <= (item.reqLvl || 1) + 10 &&
        vendorTerritory.has(soldBy.zoneId) && zones.has(soldBy.zoneId) &&
        !item.sources.some(source => source.rep || source.pvp || source.crafted)) {
      const territory = vendorTerritory.get(soldBy.zoneId);
      if (territory && soldBy.faction && territory !== soldBy.faction) continue;
      sources.push({ kind: "vendor", target: soldBy.npcName, zone: zones.get(soldBy.zoneId),
        faction: soldBy.faction || territory || undefined });
    }
  }
  if (!sources.length) continue;
  catalog.push({
    id: item.id, name: item.name, type: item.type, level: item.reqLvl || 1, itemLevel: base.ilvl,
    armor: item.armorType, weapon: item.weaponType, hand: item.handType, ranged: item.rangedWeaponType,
    faction: item.factionRestriction, classes: item.classAllowlist, dps: base.unroundedDps, stats: base.stats,
    sources,
  });
}
if (catalog.length < 500) throw new Error("The gear extract is unexpectedly small");
await mkdir(destination, { recursive: true });
await writeFile(new URL("items.json", destination), `[\n${catalog.map(item => JSON.stringify(item)).join(",\n")}\n]\n`);
await writeFile(new URL("LICENSE.txt", destination), license);
console.log(`Wrote ${catalog.length} gear items from WoWSims Forever ${revision}`);
