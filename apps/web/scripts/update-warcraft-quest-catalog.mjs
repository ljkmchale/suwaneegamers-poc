import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildQuestCatalog } from "./warcraft-quest-catalog-data.mjs";

const revision = "9f4c5aac2d077854d7f4a2bdc2f8eceb8d7b23af";
const build = "1.60.1.71139";
const questieRevision = "b83909fe56ae42c7b9d643e6c7b5d62cd2e0db00";
const destination = fileURLToPath(new URL("../lib/warcraftQuestCatalog/", import.meta.url));
const reviewDir = fileURLToPath(new URL("../../../data/wow-quest-catalog/", import.meta.url));
const dungeonSource = "https://foreverchanges.pro/dungeon-quests";

async function download(url, allowMissing = false) {
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (allowMissing && response.status === 404) return "";
  if (!response.ok) throw new Error(`Could not retrieve ${url}: ${response.status}`);
  return response.text();
}

async function generate(sourceRevision, clientBuild, relationshipRevision) {
  const source = `https://raw.githubusercontent.com/tyler3497/forever-quests/${sourceRevision}`;
  const questie = `https://raw.githubusercontent.com/Questie/QuestieDB/${relationshipRevision}`;
  const corrections = `${questie}/src/corrections`;
  const wago = table => `https://wago.tools/db2/${table}/csv?build=${clientBuild}`;
  const [catalog, license, areas, sorts, skills, lines, lineSteps, zoneKeys, skillKeys, expansionKeys, parents, delta, authored, observations, relations] = await Promise.all([
    download(`${source}/data/quests.json`),
    download(`${source}/LICENSE.md`),
    download(wago("AreaTable")),
    download(wago("QuestSort")),
    download(wago("SkillLine")),
    download(wago("QuestLine")),
    download(wago("QuestLineXQuest")),
    download(`${corrections}/enum/zones.lua`),
    download(`${corrections}/enum/professions.lua`),
    download(`${corrections}/enum/expansions.lua`),
    download(`${questie}/support/Forever/Zones/subZoneToParentZone.lua`),
    download(`${corrections}/Forever/generated/foreverBaseQuest.lua`),
    download(`${corrections}/Forever/foreverQuestFixes.lua`),
    download(`${corrections}/Forever/traces/foreverQuestTraces.lua`),
    download(`${corrections}/Forever/traces/foreverQuestRelationTraces.lua`),
  ]);
  const quests = Object.values(JSON.parse(catalog));
  const result = buildQuestCatalog(quests, { areas, sorts, skills, lines, lineSteps, zoneKeys, skillKeys, expansionKeys,
    parents, delta, corrections: authored, observations, relations });
  return { ...result, license, quests: new Map(quests.map(quest => [quest.id, quest])) };
}

async function writeCatalog(directory, catalog) {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "areas.json"), JSON.stringify(catalog.areas) + "\n");
  await writeFile(join(directory, "chains.json"), JSON.stringify(catalog.chains) + "\n");
  await writeFile(join(directory, "links.json"), JSON.stringify(catalog.links) + "\n");
  await writeFile(join(directory, "LICENSE.md"), catalog.license);
}

function textFromHtml(html) {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function readDungeonRows(html) {
  const rows = {};
  for (const [, id, faction, row] of html.matchAll(/<tr data-q="(\d+)"[^>]*data-for="([^"]*)"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const name = row.match(/<a class="dq-quest"[^>]*>([\s\S]*?)<\/a>/)?.[1];
    const pickup = row.match(/<td data-label="Where to take it">([\s\S]*?)<\/td>/)?.[1];
    if (!name || pickup === undefined) throw new Error(`Could not read dungeon quest ${id} from ForeverChanges.`);
    const prerequisite = row.match(/<small class="dq-before">([\s\S]*?)<\/small>/)?.[1] ?? "";
    const entry = [textFromHtml(name), faction, textFromHtml(pickup), textFromHtml(prerequisite)];
    if (rows[id] && JSON.stringify(rows[id]) !== JSON.stringify(entry)) {
      throw new Error(`ForeverChanges returned conflicting dungeon quest rows for ${id}.`);
    }
    rows[id] = entry;
  }
  if (Object.keys(rows).length < 60) throw new Error("ForeverChanges returned an incomplete dungeon quest list.");
  return rows;
}

function diffEntries(previous, next) {
  const changes = [];
  for (const id of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (JSON.stringify(previous[id]) !== JSON.stringify(next[id])) {
      changes.push({ id, before: previous[id] ?? null, after: next[id] ?? null });
    }
  }
  return changes;
}

function indexAreaQuests(areas) {
  return Object.fromEntries(Object.entries(areas).flatMap(([area, quests]) =>
    quests.map(([id, ...fields]) => [id, [area, ...fields]])));
}

function indexChains(chains) {
  return Object.fromEntries(chains.map(chain => [chain.ids[0], chain]));
}

function indexDungeonStarters(quests, ids) {
  return Object.fromEntries(ids.flatMap(id => {
    const quest = quests.get(id);
    return quest ? [[id, { name: quest.name, startedBy: quest.startedBy, areaId: quest.areaId }]] : [];
  }));
}

async function readJson(directory, name) {
  return JSON.parse(await readFile(join(directory, name), "utf8"));
}

async function writeReview(name, value) {
  const target = join(reviewDir, name);
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2) + "\n");
  await rename(temporary, target);
}

async function checkCatalog(captureDungeonBaseline) {
  const [{ sha }, { sha: relationshipRevision }, { wowf }, dungeonHtml, publishedAreas, publishedChains, publishedLinks, { warcraftDungeonQuests }] = await Promise.all([
    download("https://api.github.com/repos/tyler3497/forever-quests/commits/main").then(JSON.parse),
    download("https://api.github.com/repos/Questie/QuestieDB/commits/master").then(JSON.parse),
    download("https://wago.tools/api/builds").then(JSON.parse),
    download(dungeonSource),
    readJson(destination, "areas.json"),
    readJson(destination, "chains.json"),
    readJson(destination, "links.json"),
    import("../lib/warcraftDungeonQuests.ts"),
  ]);
  const clientBuild = wowf?.filter(entry => !entry.is_bgdl)
    .map(entry => entry.version).filter(version => /^\d+\.\d+\.\d+\.\d+$/.test(version))
    .sort((a, b) => Number(b.split(".").at(-1)) - Number(a.split(".").at(-1)))[0];
  if (![sha, relationshipRevision].every(value => /^[a-f0-9]{40}$/.test(value)) || !clientBuild) {
    throw new Error("Could not identify the latest quest sources.");
  }
  const dungeonRows = readDungeonRows(dungeonHtml);
  const [candidate, pinnedQuests] = await Promise.all([
    generate(sha, clientBuild, relationshipRevision),
    sha === revision ? null : download(`https://raw.githubusercontent.com/tyler3497/forever-quests/${revision}/data/quests.json`)
      .then(JSON.parse).then(quests => new Map(Object.values(quests).map(quest => [quest.id, quest]))),
  ]);
  const guides = Object.entries(warcraftDungeonQuests).flatMap(([dungeon, quests]) =>
    quests.map(([id, name, faction, pickup]) => ({ dungeon, id, name, faction, pickup })));
  const guideIds = [...new Set(guides.map(quest => quest.id))];
  const originalQuests = pinnedQuests ?? candidate.quests;
  const detailIds = guideIds.filter(id => !dungeonRows[id] &&
    (!originalQuests.has(id) || guides.some(quest => quest.id === id && !quest.pickup)));
  // Check individual pages only when the checklist and structured catalog
  // cannot cover the quest or the guide still needs a pickup note.
  for (let offset = 0; offset < detailIds.length; offset += 4) {
    await Promise.all(detailIds.slice(offset, offset + 4).map(async id => {
      const html = await download(`https://foreverchanges.pro/quest/${id}`, true);
      const name = html.match(/<meta property="og:title" content="([^"]+)"/)?.[1];
      const pickup = html.match(/>Start<\/dt>\s*<dd>([\s\S]*?)<\/dd>/)?.[1];
      if (html && !name) throw new Error(`Could not verify ForeverChanges quest page ${id}.`);
      if (name && pickup) dungeonRows[id] = [textFromHtml(name), "", textFromHtml(pickup), ""];
    }));
  }
  await mkdir(reviewDir, { recursive: true });
  const baseline = captureDungeonBaseline ? dungeonRows : await readJson(reviewDir, "dungeon-baseline.json");
  const sectionChanges = diffEntries(baseline, dungeonRows).map(change => ({
    ...change,
    guideEntries: guides.filter(quest => quest.id === Number(change.id)),
    source: `https://foreverchanges.pro/quest/${change.id}`,
  }));
  const report = {
    checkedAt: new Date().toISOString(),
    sources: { revision: sha, clientBuild, relationshipRevision, dungeonSource },
    candidateDirectory: "data/wow-quest-catalog/candidate",
    sourcesChanged: sha !== revision || clientBuild !== build || relationshipRevision !== questieRevision,
    catalogAudit: candidate.catalogAudit,
    zoneQuestChanges: diffEntries(indexAreaQuests(publishedAreas), indexAreaQuests(candidate.areas)),
    chainChanges: diffEntries(indexChains(publishedChains), indexChains(candidate.chains)),
    questLinkChanges: diffEntries(publishedLinks, candidate.links),
    dungeonSourceChanges: sectionChanges,
    dungeonStarterChanges: pinnedQuests ? diffEntries(
      indexDungeonStarters(pinnedQuests, guideIds),
      indexDungeonStarters(candidate.quests, guideIds),
    ) : [],
    suggestedPickupNotes: guides.filter(quest => !quest.pickup && dungeonRows[quest.id]?.[2]).map(quest => ({
      ...quest, suggestedPickup: dungeonRows[quest.id][2], source: `https://foreverchanges.pro/quest/${quest.id}`,
    })),
    guideEntriesWithoutSourceRow: guides.filter(quest => !dungeonRows[quest.id] && !candidate.quests.has(quest.id)),
  };
  await writeCatalog(join(reviewDir, "candidate"), candidate);
  if (captureDungeonBaseline) await writeReview("dungeon-baseline.json", dungeonRows);
  await writeReview("latest.json", report);
  const dungeonChanges = new Set([
    ...sectionChanges.map(change => change.id),
    ...report.dungeonStarterChanges.map(change => change.id),
    ...report.suggestedPickupNotes.map(quest => String(quest.id)),
  ]);
  console.log(`Quest catalog review: ${report.zoneQuestChanges.length} zone quest changes, ${report.chainChanges.length} chain changes, ${dungeonChanges.size} dungeon quests to review.`);
  console.log(`${report.questLinkChanges.length} quests with changed links outside a numbered chain.`);
  if (report.sourcesChanged) console.log(`New quest sources: ${sha} / ${relationshipRevision} / ${clientBuild}.`);
  console.log(`${report.suggestedPickupNotes.length} missing pickup notes with a source and ${report.guideEntriesWithoutSourceRow.length} guide entries without source data. See data/wow-quest-catalog/latest.json.`);
}

if (process.argv.includes("--check") || process.argv.includes("--capture-dungeon-baseline")) {
  await checkCatalog(process.argv.includes("--capture-dungeon-baseline"));
} else {
  await writeCatalog(destination, await generate(revision, build, questieRevision));
  console.log(`Prepared quest catalog from ${revision} and Forever build ${build}.`);
}
