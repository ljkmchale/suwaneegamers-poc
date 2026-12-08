"use client";

import { useState } from "react";
import type { WarcraftQuest, WarcraftQuestProgress } from "@/lib/warcraftQuestProgress";
import { RosterPopover } from "./RosterPopover";
import styles from "./warcraft.module.css";

const areasPerPage = 8;

function QuestStatus({ completed }: { completed: boolean }) {
  return <span className={styles.questStatus} data-completed={completed}>
    {completed ? "Completed" : "Unfinished"}
  </span>;
}

function QuestLink({ id, name }: { id: number; name: string }) {
  return <a href={`https://foreverchanges.pro/quest/${id}`} target="_blank" rel="noopener noreferrer">{name}</a>;
}

function RelatedQuests({ related }: Pick<WarcraftQuest, "related">) {
  return related && <>
    {related.before?.length ? <small className={styles.questContext}>Earlier quests{" "}
      {related.before.map((quest, index) => <span key={quest.id}>{index > 0 && ", "}<QuestLink {...quest} /></span>)}
    </small> : null}
    {related.after?.length ? <small className={styles.questContext}>Follow-up quests{" "}
      {related.after.map((quest, index) => <span key={quest.id}>{index > 0 && ", "}<QuestLink {...quest} /></span>)}
    </small> : null}
  </>;
}

function QuestList({ quests }: { quests: WarcraftQuest[] }) {
  const entries = new Map<string, { name: string; quests: WarcraftQuest[] }>();
  for (const quest of quests) {
    const key = quest.chain ? `chain-${quest.chain.id}` : `quest-${quest.id}`;
    const entry = entries.get(key);
    if (entry) entry.quests.push(quest);
    else entries.set(key, { name: quest.chain?.name ?? quest.name, quests: [quest] });
  }
  const skillLabels = new Map<string, (string | undefined)[]>();
  for (const { name, quests: [first] } of entries.values()) {
    const skill = first.chain ? first.chain.skill : first.skill;
    const labels = skillLabels.get(name);
    if (labels) labels.push(skill);
    else skillLabels.set(name, [skill]);
  }
  return <ul>{[...entries].sort(([, a], [, b]) => a.name.localeCompare(b.name, "en")).map(([key, entry]) => {
    const [first] = entry.quests;
    const { chain } = first;
    const Steps = chain?.ordered === false ? "ul" : "ol";
    const skill = chain?.skill ?? (!chain ? first.skill : undefined);
    const showId = (skillLabels.get(entry.name)?.filter(label => !skill || label === skill).length ?? 0) > 1;
    const title = <>
      {entry.name}
      {skill && <span className={styles.questContextInline}> · {skill}</span>}
      {showId && <span className={styles.questContextInline}> · <QuestLink id={chain?.id ?? first.id} name={`#${chain?.id ?? first.id}`} /></span>}
    </>;
    return <li key={key}>
      {chain ? <>
        <strong>{title}</strong>
        {chain.otherAreas?.length ? <small className={styles.questContext}>Also in {chain.otherAreas.join(", ")}</small> : null}
        <Steps className={styles.questChain}>
          {entry.quests.sort((a, b) => a.chain!.step - b.chain!.step).map(quest => <li key={quest.id}>
            {chain.ordered === false ? <>
              {quest.name}
              {entry.quests.some(other => other.id !== quest.id && other.name === quest.name) &&
                <span className={styles.questContextInline}> · <QuestLink id={quest.id} name={`#${quest.id}`} /></span>}
            </> : <>Part {quest.chain!.step} of {quest.chain!.total}{quest.name !== entry.name && ` · ${quest.name}`}</>}
            {quest.skill && quest.skill !== skill && <span className={styles.questContextInline}> · {quest.skill}</span>}
            <QuestStatus completed={quest.completed} />
            <RelatedQuests related={quest.related} />
          </li>)}
        </Steps>
      </> : <>{title}<QuestStatus completed={first.completed} /><RelatedQuests related={first.related} /></>}
    </li>;
  })}</ul>;
}

function QuestArea(
  { name, quests, completed = 0, total = 0, startOpen = false }:
  { name: string; quests: WarcraftQuest[]; completed?: number; total?: number; startOpen?: boolean },
) {
  const [open, setOpen] = useState(startOpen);
  const percent = total ? Math.floor(completed * 100 / total) : undefined;
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>
      <span>{name}</span>
      {percent !== undefined && <span className={styles.questAreaCount}>{completed}/{total} · {percent}%</span>}
    </summary>
    {open && <>
      {total > 0 && <progress aria-label={`${name} quest completion`} value={completed} max={total} />}
      <QuestList quests={quests} />
    </>}
  </details>;
}

export function QuestDetails({ groupId, player }: { groupId: string; player: string }) {
  const [progress, setProgress] = useState<WarcraftQuestProgress>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [areaPage, setAreaPage] = useState(0);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ group: groupId, player });
      const response = await fetch(`/api/wow-forever/quest-progress?${params}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setProgress(result);
    } catch (failure) {
      setError(failure instanceof Error && failure.message
        ? failure.message : "Quest details are unavailable. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  }

  const query = search.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(query);
  const matchesQuest = (quest: WarcraftQuest) => matches(quest.name) || matches(String(quest.id)) ||
    (quest.skill && matches(quest.skill)) || (quest.chain && matches(quest.chain.name));
  const exactArea = progress?.areas.find(area => area.name.toLowerCase() === query);
  const areas = (exactArea ? [exactArea] : progress?.areas)?.flatMap(area => {
    const matchArea = matches(area.name);
    const quests = area.quests.filter(quest =>
      (status === "all" || quest.completed === (status === "completed")) &&
      (matchArea || matchesQuest(quest)),
    );
    return quests.length ? [{ ...area, quests }] : [];
  });
  const unassigned = exactArea || status === "unfinished" ? [] : progress?.unassigned.filter(quest =>
    matches("Other completed quests") || matchesQuest(quest),
  ) ?? [];
  const matchingAreas = [
    ...(areas ?? []),
    ...(unassigned.length > 0 ? [{ name: `Other completed quests (${unassigned.length})`, quests: unassigned }] : []),
  ];
  const pageCount = Math.ceil(matchingAreas.length / areasPerPage);
  const visibleAreas = matchingAreas.slice(areaPage * areasPerPage, (areaPage + 1) * areasPerPage);

  return <RosterPopover title="Quest details" onOpenChange={open => {
    if (open && !progress && !loading && !error) void load();
  }}>
    {loading && <p className={styles.small} role="status">Loading quest details…</p>}
    {error && <>
      <p className={styles.small} role="alert">{error}</p>
      <button type="button" onClick={() => void load()}>Retry</button>
    </>}
    {progress && <>
      <p><strong>{progress.completed}</strong> quests completed</p>
      <p className={styles.small}>Percentages use catalogued quests for this character’s race and class. Unfinished quests can have prerequisites. Repeatables and quests without a confirmed area or category don’t count toward percentages.</p>
      <label>Find an area or quest
        <input type="search" value={search} onChange={event => {
          setSearch(event.target.value);
          setAreaPage(0);
        }} />
      </label>
      <label>Quest status
        <select value={status} onChange={event => {
          setStatus(event.target.value);
          setAreaPage(0);
        }}>
          <option value="all">All quests</option>
          <option value="unfinished">Unfinished</option>
          <option value="completed">Completed</option>
        </select>
      </label>
      {pageCount > 1 && <nav className={styles.questPagination} aria-label="Quest area pages">
        <button type="button" aria-label="Previous area page" disabled={areaPage === 0}
          onClick={() => setAreaPage(page => Math.max(0, page - 1))}>Previous</button>
        <span role="status">Page {areaPage + 1} of {pageCount}</span>
        <button type="button" aria-label="Next area page" disabled={areaPage === pageCount - 1}
          onClick={() => setAreaPage(page => Math.min(pageCount - 1, page + 1))}>Next</button>
      </nav>}
      <div className={styles.questAreas}>
        {visibleAreas.map(area => <QuestArea key={exactArea ? `search-${area.name}` : area.name} {...area} startOpen={!!exactArea} />)}
        {!matchingAreas.length && <p className={styles.small}>No matching quests.</p>}
      </div>
    </>}
  </RosterPopover>;
}
