function constants(lua) {
  return new Map([...lua.matchAll(/^\s*([A-Z][A-Z_0-9]*)\s*=\s*(\d+),/gm)]
    .map(([, name, value]) => [name, Number(value)]));
}

function csvRows(csv) {
  return csv.trim().split(/\r?\n/).slice(1).map(line => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)]
    .map(([, quoted, plain]) => quoted?.replaceAll('""', '"') ?? plain));
}

function keyFor(name) {
  return name.toUpperCase().replace(/['’]/g, "").replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function readQuestieCorrections(lua, { zones, sorts, skills, races, classes }, fields) {
  const records = new Map();
  let quest;
  for (const line of lua.split(/\r?\n/)) {
    const start = line.match(/^ {8}\[(\d+)\] = \{/);
    if (start) {
      quest = records.get(Number(start[1])) ?? {};
      records.set(Number(start[1]), quest);
    }
    for (const [, field, value, comment] of line.matchAll(/\[questKeys\.(\w+)\] = ("(?:[^"\\]|\\.)*"|\{[^{}]*\}|[\w.-]+(?:\s*\+\s*[\w.-]+)*)\s*,?\s*(?:--([^\n]*))?/g)) {
      if (!quest || line.trimStart().startsWith("--") || !fields.has(field) ||
          /unverified|unknown|check if/i.test(comment ?? "")) continue;
      if (field === "name" && value.startsWith('"')) {
        try { quest.name = JSON.parse(value); } catch { /* Unsupported Lua string escape. */ }
      } else if (field === "zoneOrSort") {
        const [table, key] = value.split(".");
        const placement = table === "zoneIDs" ? zones.get(key) : table === "sortKeys" ? -sorts.get(key) : Number(value);
        if (Number.isInteger(placement)) quest.zoneOrSort = placement;
      } else if (field === "requiredSkill") {
        const skill = value.match(/^\{\s*(?:profKeys\.(\w+)|(\d+))\s*,/);
        if (skill) quest.skill = skill[1] ? skills.get(skill[1]) : Number(skill[2]);
      } else if (field === "preQuestSingle" || field === "preQuestGroup") {
        if (/^\{[\d\s,-]*\}$/.test(value)) {
          quest[field] = [...value.matchAll(/-?\d+/g)].map(match => Number(match[0]));
        }
      } else if (field === "nextQuestInChain" && /^\d+$/.test(value)) {
        quest.nextQuestInChain = Number(value);
      } else if (field === "requiredRaces" || field === "requiredClasses") {
        const isRace = field === "requiredRaces";
        const bits = value.split(/\s*\+\s*/).map(term => {
          if (/^\d+$/.test(term)) return Number(term);
          const [table, key] = term.split(".");
          return isRace && table === "raceIDs" ? races.get(key) : !isRace && table === "classIDs" ? classes.get(key) : undefined;
        });
        if (bits.every(Number.isSafeInteger)) quest[field] = Number(bits.reduce((mask, bit) => mask | BigInt(bit), 0n));
        else quest.unrecognizedRestriction = true;
      } else if (["requiredLevel", "questLevel", "questFlags", "specialFlags"].includes(field) && /^\d+$/.test(value)) {
        quest[field] = Number(value);
      }
    }
  }
  return records;
}

function buildChains(quests, skillNames, officialChains) {
  const successors = new Map();
  const incoming = new Map();
  const add = (from, to) => {
    if (from === to || !quests.has(from) || !quests.has(to)) return;
    if (!successors.has(from)) successors.set(from, new Set());
    if (!incoming.has(to)) incoming.set(to, new Set());
    successors.get(from).add(to);
    incoming.get(to).add(from);
  };
  for (const [id, quest] of quests) {
    // Multiple alternatives or jointly required quests create a junction.
    for (const previous of [...(quest.preQuestGroup ?? []), ...(quest.preQuestSingle ?? [])]) add(previous, id);
    if (quest.nextQuestInChain) add(id, quest.nextQuestInChain);
  }
  const officialIds = new Set(officialChains.flatMap(chain => chain.ids));
  const linearNext = new Map();
  for (const [from, next] of successors) {
    const [to] = next;
    const quest = quests.get(to);
    const prerequisites = new Set([...(quest.preQuestSingle ?? []), ...(quest.preQuestGroup ?? [])]);
    if (!officialIds.has(from) && !officialIds.has(to) && next.size === 1 && incoming.get(to).size === 1 &&
        (!prerequisites.size || (prerequisites.size === 1 && prerequisites.has(from)))) {
      linearNext.set(from, to);
    }
  }
  const chains = officialChains.map(chain => {
    const ordered = chain.ids.slice(1).every((to, index) => {
      const from = chain.ids[index];
      return successors.get(from)?.size === 1 && successors.get(from).has(to) && incoming.get(to)?.size === 1;
    });
    return ordered ? chain : { ...chain, ordered: false };
  });
  const linearFollowers = new Set(linearNext.values());
  for (const head of linearNext.keys()) {
    if (linearFollowers.has(head)) continue;
    const ids = [head];
    for (let next = linearNext.get(head); next !== undefined; next = linearNext.get(next)) ids.push(next);
    const first = quests.get(head);
    const skill = first.skill && ids.every(id => quests.get(id).skill === first.skill) ? skillNames.get(first.skill) : undefined;
    const name = head === 79192 ? "Cozy Sleeping Bag" : first.name;
    chains.push({ name, ids, titles: ids.map(id => quests.get(id).name), ...(skill && { skill }) });
  }
  const orderedSuccessors = new Map(chains.filter(chain => chain.ordered !== false)
    .flatMap(chain => chain.ids.slice(0, -1).map((id, index) => [id, chain.ids[index + 1]])));
  const links = {};
  for (const [from, targets] of successors) {
    for (const to of targets) {
      if (orderedSuccessors.get(from) === to) continue;
      links[from] ??= {};
      links[to] ??= {};
      (links[from].after ??= []).push(to);
      (links[to].before ??= []).push(from);
    }
  }
  return { chains, links, branchPoints: [...successors].filter(([, next]) => next.size > 1).length };
}

function readOfficialChains(quests, lineTable, stepTable) {
  const lines = new Map(csvRows(lineTable).map(([id, name]) => [Number(id), { name, steps: [] }]));
  for (const [, lineId, questId, index] of csvRows(stepTable)) {
    lines.get(Number(lineId))?.steps.push({ id: Number(questId), index: Number(index) });
  }
  return [...lines.values()].flatMap(({ name, steps }) => {
    const ids = steps.sort((a, b) => a.index - b.index).map(step => step.id);
    return name && ids.length > 1 && ids.every(id => quests.has(id))
      ? [{ name, ids, titles: ids.map(id => quests.get(id).name) }] : [];
  });
}

export function buildQuestCatalog(quests, sources) {
  const areaRows = new Map(csvRows(sources.areas).map(([id, , name, , parent]) => [Number(id), { name, parent: Number(parent) }]));
  const sortNames = new Map(csvRows(sources.sorts).map(([id, name]) => [Number(id), name]).filter(([, name]) => name && !/^REUSE/i.test(name)));
  const skillNames = new Map(csvRows(sources.skills).map(([name, , , , , id]) => [Number(id), name]));
  const zoneKeys = constants(sources.zoneKeys);
  const sortKeys = new Map([...sortNames].map(([id, name]) => [keyFor(name), id]));
  const skillKeys = constants(sources.skillKeys);
  const raceMasks = new Map([...sources.expansionKeys.matchAll(/^\s*\[\d+\] = (\d+), -- (\w+)$/gm)]
    .map(([, value, name]) => [name, Number(value)]));
  for (const [label, members] of [
    ["ALL_ALLIANCE", ["HUMAN", "DWARF", "NIGHT_ELF", "GNOME", "SKYBORNE_ALLIANCE"]],
    ["ALL_HORDE", ["ORC", "UNDEAD", "TAUREN", "TROLL", "SKYBORNE_HORDE"]],
  ]) {
    const masks = members.map(name => raceMasks.get(name));
    if (!masks.every(Number.isSafeInteger)) throw new Error(`QuestieDB is missing the ${label} race masks.`);
    raceMasks.set(label, masks.reduce((sum, value) => sum + value, 0));
  }
  raceMasks.set("NONE", 0);
  const classMasks = constants(sources.expansionKeys.match(/classKeys = \{([\s\S]*?)\}/)?.[1] ?? "");
  const locationFields = new Set(["zoneOrSort"]);
  const nameFields = new Set(["name"]);
  const relationFields = new Set(["preQuestSingle", "preQuestGroup", "nextQuestInChain"]);
  const eligibilityFields = ["requiredRaces", "requiredClasses", "requiredSkill"];
  const detailFields = ["requiredLevel", "questLevel", "questFlags", "specialFlags"];
  const authoredFields = new Set([...locationFields, ...nameFields, ...relationFields, ...eligibilityFields, ...detailFields]);
  const read = (lua, fields) => readQuestieCorrections(lua, {
    zones: zoneKeys, sorts: sortKeys, skills: skillKeys, races: raceMasks, classes: classMasks,
  }, fields);
  const delta = read(sources.delta, authoredFields);
  const observations = read(sources.observations, new Set(["name", "questLevel"]));
  const observedRelations = read(sources.relations, relationFields);
  const authored = read(sources.corrections, authoredFields);
  // These observed roster quests have verified categories or locations absent
  // from the pinned base data. The README links to the supporting records.
  const confirmed = new Map([
    [3366, { name: "The Glowing Shard", zoneOrSort: 718, requiredLevel: 15, questLevel: 25 }],
    [5678, { name: "Arcane Feedback", zoneOrSort: -262, requiredLevel: 20, questLevel: 20, requiredRaces: 1, requiredClasses: 16 }],
    [98208, { zoneOrSort: 11 }],
  ]);
  const parentOverrides = new Map([...sources.parents.matchAll(/^\s*\[(\d+)\] = (\d+),/gm)]
    .map(([, from, to]) => [Number(from), Number(to)]));

  function region(areaId) {
    const visited = new Set();
    let area = areaRows.get(areaId);
    while (area && !visited.has(areaId)) {
      visited.add(areaId);
      const parent = parentOverrides.get(areaId) ?? area.parent;
      const next = parent > 0 && areaRows.get(parent);
      if (!next?.name || /^(Azeroth|Eastern Kingdoms|Kalimdor)$/i.test(next.name)) break;
      areaId = parent;
      area = next;
    }
    return area?.name || undefined;
  }

  const catalog = new Map();
  const areas = new Map();
  const placementChanges = [];
  const nameChanges = [];
  const unmapped = [];
  const upstreamIds = new Set(quests.map(quest => quest.id));
  const additions = [];
  for (const id of new Set([...delta.keys(), ...authored.keys(), ...confirmed.keys()])) {
    const record = { ...delta.get(id), ...observations.get(id), ...authored.get(id), ...confirmed.get(id) };
    if (upstreamIds.has(id) || !record.name || !record.zoneOrSort ||
        !record.requiredLevel || !record.questLevel || record.unrecognizedRestriction) continue;
    additions.push({ id, ...record });
  }
  for (const original of [...quests, ...additions]) {
    const { id } = original;
    const quest = { ...original, skill: original.skill ?? original.requiredSkill?.id,
      ...observations.get(id), ...observedRelations.get(id), ...authored.get(id), ...confirmed.get(id) };
    if (!quest.name?.trim() || !Number.isSafeInteger(id) || id < 1) continue;
    catalog.set(id, quest);
    // The upstream zone remains the default. Use the delta for otherwise
    // unmapped quests and prefer Questie's explicit corrections where present.
    const oldArea = areaRows.get(original.areaId)?.name;
    const originalPlacement = oldArea ? original.areaId : original.sortId ? -original.sortId : undefined;
    // This repeatable Scourge Invasion reward has quartermasters in several zones.
    const multipleZoneEvent = id === 9321;
    const placement = confirmed.get(id)?.zoneOrSort ?? authored.get(id)?.zoneOrSort ??
      (oldArea ? originalPlacement : delta.get(id)?.zoneOrSort ?? originalPlacement ?? (multipleZoneEvent ? -368 : undefined));
    const category = placement < 0 ? sortNames.get(-placement) : undefined;
    const name = placement > 0 ? region(placement) : category && `${category} quests`;
    if (quest.name !== original.name) nameChanges.push({ id, before: original.name, after: quest.name });
    if (!name) {
      unmapped.push({ id, title: quest.name, areaId: original.areaId, sortId: original.sortId });
      continue;
    }
    if (name !== oldArea) placementChanges.push({ id, title: quest.name, before: oldArea ?? null, after: name });
    // Repeatable/special, daily, deprecated and weekly flags from the quest templates.
    const flags = quest.questFlags ?? 0;
    const excluded = Boolean(multipleZoneEvent || ((quest.specialFlags ?? 0) & 1) || (flags & 0xd000));
    const skill = skillNames.get(quest.skill);
    const tuple = [id, quest.requiredRaces || 0, quest.requiredClasses || 0, Number(excluded), quest.name];
    if (skill) tuple.push(skill);
    if (!areas.has(name)) areas.set(name, []);
    areas.get(name).push(tuple);
  }
  if (areas.size < 50) throw new Error("Quest catalog is missing area data.");
  const officialChains = readOfficialChains(catalog, sources.lines, sources.lineSteps);
  const { chains, links, branchPoints } = buildChains(catalog, skillNames, officialChains);
  const chainById = new Map(chains.flatMap(chain => chain.ids.map(id => [id, chain.ids[0]])));
  const repeatedTitles = [];
  for (const [area, questsInArea] of areas) {
    const sameTitle = new Map();
    for (const [id, , , , title] of questsInArea) {
      if (!sameTitle.has(title)) sameTitle.set(title, new Set());
      sameTitle.get(title).add(chainById.get(id) ?? id);
    }
    for (const [title, entries] of sameTitle) {
      if (entries.size > 1) repeatedTitles.push({ area, title, entries: [...entries] });
    }
  }
  return {
    areas: Object.fromEntries([...areas].sort(([a], [b]) => a.localeCompare(b, "en"))),
    chains,
    links,
    catalogAudit: { records: catalog.size, supplementalRecords: additions.length, officialLines: officialChains.map(chain => chain.name),
      branchPoints, placementChanges, nameChanges, unmapped, repeatedTitles },
  };
}
