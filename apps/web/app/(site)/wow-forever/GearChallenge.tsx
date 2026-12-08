"use client";

import { useRef, useState } from "react";
import type { GearChallenge as Recommendation, GearChallenges } from "@/lib/warcraftGearChallenges";
import { RosterPopover } from "./RosterPopover";
import styles from "./warcraft.module.css";

const ideaFields = [
  { key: "replacement", label: "Gear to get", placeholder: "e.g. Ironspine’s Fist" },
  { key: "action", label: "How to get it", placeholder: "e.g. defeating Ironspine in Scarlet Monastery" },
] as const;
type ChallengeIdea = { current: string; replacement: string | null; action: string | null };
const emptyIdea: ChallengeIdea = { current: "", replacement: null, action: null };

function GearLevels({ itemLevel, requiredLevel, targetLevel }: Recommendation) {
  return <p className={styles.gearBuild}>
    {!!itemLevel && <>Item level {itemLevel} · </>}
    Requires character level {requiredLevel}
    {!!targetLevel && <> · Level {targetLevel} goal</>}
  </p>;
}

export function GearChallenge({ groupId, player }: { groupId: string; player: string }) {
  const [idea, setIdea] = useState(emptyIdea);
  const [result, setResult] = useState<GearChallenges>();
  const [index, setIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<Promise<GearChallenges> | undefined>(undefined);
  const picker = useRef<HTMLSelectElement>(null);
  const selected = result?.equippedItems.find(item => item.key === idea.current);
  const autofill = selected?.upgrade;
  const upgradable = result?.equippedItems.filter(item => !!item.upgrade) ?? [];
  const otherGear = result?.equippedItems.filter(item => !item.upgrade) ?? [];
  const fields = {
    current: idea.current,
    replacement: idea.replacement ?? (autofill ? autofill.item : ""),
    action: idea.action ?? (autofill ? autofill.source : ""),
  };
  const alternatives = result?.challenges.filter(item => item.slot !== selected?.slot);
  const challenge = alternatives?.[index];

  async function loadChallenges() {
    if (request.current) return request.current;
    setLoading(true);
    setError("");
    request.current = (async () => {
      const params = new URLSearchParams({ group: groupId, player, view: "slots" });
      const response = await fetch(`/api/wow-forever/gear-challenges?${params}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gear challenges are unavailable. Try again in a moment.");
      setResult(data);
      return data as GearChallenges;
    })().catch(error => {
      request.current = undefined;
      setError(error instanceof Error ? error.message : "Gear challenges are unavailable. Try again in a moment.");
      throw error;
    }).finally(() => setLoading(false));
    return request.current;
  }

  async function nextChallenge() {
    if (result) {
      setIndex(current => (current + 1) % Math.max(1, alternatives?.length ?? 0));
      return;
    }
    await loadChallenges().then(() => setIndex(0)).catch(() => {});
  }

  return <RosterPopover title="Gear Challenge" className={styles.gearChallenge} onOpenChange={open => {
    setIdea(emptyIdea);
    setIndex(-1);
    if (open) void loadChallenges().catch(() => {});
  }}>
    {index === -1 && <fieldset>
      <legend>Your challenge idea</legend>
      <div className={styles.gearSearch}>
        <label>Gear to upgrade
          <select ref={picker} value={idea.current} disabled={!result?.equippedItems.length}
            onChange={event => setIdea({ ...emptyIdea, current: event.target.value })}>
            <option value="">Choose equipped gear</option>
            {upgradable.length > 0 && <optgroup label="Upgrade available">
              {upgradable.map(item => <option key={item.key} value={item.key}>{item.name} · {item.slot}</option>)}
            </optgroup>}
            {otherGear.length > 0 && <optgroup label="No upgrade found">
              {otherGear.map(item => <option key={item.key} value={item.key}>{item.name} · {item.slot}</option>)}
            </optgroup>}
          </select>
        </label>
        <button type="button" disabled={!fields.current && !fields.replacement && !fields.action} onClick={() => {
          setIdea(emptyIdea);
          picker.current?.focus();
        }}>Clear</button>
      </div>
      {idea.current && ideaFields.map(({ key, label, placeholder }) => <label key={key}>{label}
        <input type="text" maxLength={400} value={fields[key]} placeholder={placeholder} onChange={event => {
          setIdea({ ...idea, [key]: event.target.value });
        }} />
      </label>)}
      {autofill && fields.replacement === autofill.item && <>
        <p className={styles.gearBuild}>Level {result?.characterLevel} {result?.build} · {autofill.slot}</p>
        <GearLevels {...autofill} />
      </>}
      {selected && <p className={styles.gearChallengeSentence}>Upgrade <strong>{selected.name}</strong>
        {" by getting "}<strong>{fields.replacement.trim() || "[new gear]"}</strong>
        {" by "}{fields.action.trim().replace(/[.!?]+$/, "") || "[how to get it]"}.
      </p>}
    </fieldset>}
    <div aria-live="polite">
      {loading && <p>Checking equipped gear…</p>}
      {index === -1 && idea.current && result && !autofill && !idea.replacement && !idea.action &&
        <p>No relevant upgrade found in the gear catalog for this item.</p>}
      {challenge && <>
        <p className={styles.gearBuild}>Level {result?.characterLevel} {result?.build} · {challenge.slot}</p>
        <GearLevels {...challenge} />
        <p className={styles.gearChallengeSentence}>
          {challenge.current ? <>Upgrade <strong>{challenge.current}</strong></> : <>Fill your {challenge.slot.toLowerCase()} slot</>}
          {" by getting "}<a href={`https://foreverchanges.pro/item/${challenge.itemId}`} target="_blank" rel="noopener noreferrer">{challenge.item}</a>
          {" by "}{challenge.source}.
        </p>
        {challenge.gains.length > 0 && <p className={styles.gearBuild}>Estimated gains · {challenge.gains.join(" · ")}</p>}
      </>}
      {index >= 0 && !challenge && <p>No clear upgrades turned up in the gear catalog for this character.</p>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className={styles.gearChallengeActions}>
      {index >= 0 && <button type="button" onClick={() => setIndex(-1)}>Your Idea</button>}
      {error && index < 0 &&
        <button type="button" onClick={() => void loadChallenges().catch(() => {})}>Retry</button>}
      {(index < 0 || (alternatives?.length ?? 0) > 1) &&
        <button type="button" disabled={loading} onClick={() => void nextChallenge()}>Next Challenge</button>}
    </div>
  </RosterPopover>;
}
