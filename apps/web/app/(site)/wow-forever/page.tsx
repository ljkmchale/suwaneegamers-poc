import type { Metadata } from "next";
import { Suspense, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import { Coins } from "lucide-react";
import { getAdminSession } from "@/lib/adminSession";
import { getWarcraftHub, ownsWarcraftPlayer, warcraftGroups, visibleWarcraftPlayers, warcraftRoster, warcraftPlayerOwner, warcraftAltGroupId, type WarcraftGroup, type WarcraftPlayer } from "@/lib/wowForever";
import { updateWarcraftHub, configureWarcraftGroup } from "./actions";
import styles from "./warcraft.module.css";
import { PartySwitcher, partyLabel } from "./PartySwitcher";
import { Battlegrounds } from "./Battlegrounds";
import { ClassLevelStrike, type LevelStrikeClass } from "./ClassLevelStrike";
import { ShamanLevelStrike } from "./ShamanLevelStrike";
import { DungeonProgress } from "./DungeonProgress";
import { Professions } from "./Professions";
import { completedWarcraftDungeons } from "@/lib/warcraftDungeonProgress";
import { QuestDetails } from "./QuestDetails";
import { GearChallenge } from "./GearChallenge";
import { CharacterEditor } from "./CharacterEditor";
import { AddCharacter } from "./AddCharacter";
import { AltVisibility } from "./AltVisibility";
import { GuildVoting } from "./GuildVoting";
import { EconomyLoading, EconomySection } from "./economy/EconomySection";
import { RosterTurns } from "./RosterTurns";
import { RosterCard } from "./RosterCard";
import { getUserSession } from "@/lib/userSession";
import { getWarcraftProfileId, selectWarcraftGroup } from "@/lib/warcraftInvitations";
import { isMemberBlocked } from "@/lib/memberBlocks";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { fetchUpcomingCalendarEvents } from "@/lib/calendar";
import { warcraftCalendarNights, warcraftNightDate, warcraftNightTime } from "@/lib/warcraftSchedule";
import { blizzardMaintenanceUrl, warcraftMaintenanceNotice, warcraftRealmStatusUrl } from "@/lib/warcraftServiceStatus";

export const metadata: Metadata = { title: "WoW Forever", description: "Our weekly World of Warcraft: Forever adventures, party roster, game-night plans, dungeons, and battlegrounds." };

type IconKind = "swords" | "scroll" | "compass" | "shield" | "calendar" | "crystal";
const iconPositions: Record<IconKind, string> = {
  swords: "0% 0%", scroll: "50% 0%", compass: "100% 0%",
  shield: "0% 100%", calendar: "50% 100%", crystal: "100% 100%",
};

function PaintedIcon({ kind, size = 32 }: { kind: IconKind; size?: number }) {
  return <span aria-hidden="true" className={styles.paintedIcon} style={{ width: size, height: size, backgroundPosition: iconPositions[kind] }} />;
}

function BannerFoldIcon({ kind }: { kind: IconKind }) {
  return <span className={styles.sectionFoldIcon} aria-hidden="true"><PaintedIcon kind={kind} size={34} /></span>;
}

function hasShamanStrike(player: WarcraftPlayer) {
  return player.name === "Lesley" && player.className.trim().toLowerCase() === "shaman";
}

const portraitClasses = new Set(["paladin", "shaman", "warrior", "mage", "rogue", "druid", "hunter"]);

function hasClassLevelStrike(className: string): className is LevelStrikeClass {
  return portraitClasses.has(className) && className !== "shaman";
}

function PortraitOrnament({ className }: { className: string }) {
  if (className !== "paladin") return <span className={styles.classOrnament}><span /></span>;
  return <span className={styles.paladinHammer}>
    <span className={styles.paladinHammerGrip} />
    <span className={styles.paladinHammerHead} />
  </span>;
}

function PlayerLevel({ player }: { player: WarcraftPlayer }) {
  if (!player.level) return "To be decided";
  if (hasShamanStrike(player)) return <ShamanLevelStrike level={player.level} />;
  const className = player.className.trim().toLowerCase();
  if (!hasClassLevelStrike(className)) return player.level;
  return <ClassLevelStrike className={className} level={player.level} ornament={<PortraitOrnament className={className} />} />;
}

function isXypher(player: WarcraftPlayer) {
  return player.character.trim().toLowerCase() === "xypher wingbrow";
}

function PlayerPortrait({ player, own, sweepDelay = 0, compact = false }: { player: WarcraftPlayer; own: boolean; sweepDelay?: number; compact?: boolean }) {
  const className = player.className.trim().toLowerCase();
  const enlargeArmoryImage = !compact && /^\/media\/images\/wow-forever\/characters\/[a-z0-9-]+-armory-[a-f0-9]{16}\.webp$/.test(player.image ?? "");
  const portrait = <span className={styles.portraitFrame} data-class={compact ? undefined : className} data-turn-portrait={compact ? undefined : player.character.trim() || undefined} data-turn-xypher={!compact && isXypher(player) ? "" : undefined}>
    {player.image
      ? <span className={enlargeArmoryImage ? `${styles.portraitGlass} ${styles.armoryPortrait}` : styles.portraitGlass} style={{ "--portrait-sweep-delay": `${sweepDelay}s` } as CSSProperties}>
          <Image src={player.image} alt={`${player.name}'s character`} width={96} height={116} sizes={compact ? "64px" : "96px"} className={styles.characterPortrait} />
        </span>
      : <span className={styles.initial} aria-hidden="true">{player.name.slice(0, 1)}</span>}
    {!compact && portraitClasses.has(className) && !hasShamanStrike(player) && !(player.level && hasClassLevelStrike(className)) && <span className={styles.portraitOrbit} data-class={className} aria-hidden="true">
      {[0, 1, 2].map(index => <span key={index} className={styles.portraitOrbitTrack}>
        <PortraitOrnament className={className} />
      </span>)}
    </span>}
  </span>;
  const href = player.armoryUrl || (own ? "https://timewalking.blizzard.com/" : undefined);
  const label = player.armoryUrl ? `View ${player.character || player.name} on Blizzard Armory` : "View my Blizzard stats";
  return href ? <a className={`${styles.playerTop} ${styles.statsPortrait}`} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} (opens in a new tab)`} title={label}>{portrait}</a> : <div className={styles.playerTop}>{portrait}</div>;
}

const professionPages: Record<string, string> = {
  alchemy: "alchemy", blacksmithing: "blacksmithing", cooking: "cooking", enchanting: "enchanting",
  engineering: "engineering", "first aid": "first-aid", fishing: "fishing", herbalism: "herbalism",
  leatherworking: "leatherworking", mining: "mining", skinning: "skinning", tailoring: "tailoring",
};

// Links the profession name at the start of "Alchemy" or "Alchemy 205 / 225"; unknown text stays plain.
function ProfessionText({ text }: { text: string }) {
  const [, lead = "", name = "", rest = ""] = text.match(/^(\s*)([A-Za-z]+(?: Aid)?)(.*)$/i) ?? [];
  const slug = professionPages[name.toLowerCase()];
  if (!slug) return text;
  return <>{lead}<a href={`https://azeroth.wiki/forever/professions/${slug}`} target="_blank" rel="noopener noreferrer" title={`${name} on Azeroth Wiki (opens in a new tab)`}>{name}</a>{rest}</>;
}

function CharacterFacts({ player, showLevel = false }: { player: WarcraftPlayer; showLevel?: boolean }) {
  return <dl className={styles.characterFacts}>
    <div><dt>Race</dt><dd>{player.race || "To be decided"}</dd></div>
    <div><dt>Class</dt><dd>{player.className || "Undecided"}</dd></div>
    <div><dt>Specialization</dt><dd>{player.specialization || "To be decided"}</dd></div>
    <div><dt>Professions</dt><dd>
      {player.professionRanks?.trim()
        ? <ul className={styles.professionRanks}>{player.professionRanks.split(/\r?\n/).filter(line => line.trim()).map((line, index) => <li key={index}><ProfessionText text={line} /></li>)}</ul>
        : player.professions
        ? player.professions.split("/").map((name, index) => <span key={index}>{index > 0 && " / "}<ProfessionText text={name.trim()} /></span>)
        : "To be decided"}
    </dd></div>
    {showLevel && <div><dt>Level</dt><dd>{player.level || "To be decided"}</dd></div>}
  </dl>;
}

function HunterPet({ player }: { player: WarcraftPlayer }) {
  const pet = player.pet;
  if (!pet) return null;
  const details = <><Image src={pet.image} alt={`${pet.name}, ${player.character}'s ${pet.family.toLowerCase()} companion`} width={120} height={100} sizes="100px" /><span><strong>{pet.name}</strong><small>{pet.family} · Level {pet.level}</small></span></>;
  return <div className={styles.hunterPet}>
    {player.armoryUrl
      ? <a href={player.armoryUrl} target="_blank" rel="noopener noreferrer" aria-label={`View ${pet.name} on ${player.character}'s Blizzard Armory (opens in a new tab)`}>{details}</a>
      : details}
  </div>;
}

export default async function WarcraftPage({ searchParams }: { searchParams: Promise<{ group?: string }> }) {
  const stored = getWarcraftHub();
  const admin = (await getAdminSession()).isAdmin === true;
  const email = (await getUserSession()).email;
  const profileId = getWarcraftProfileId(email);
  const groups = warcraftGroups(stored);
  const { available, group } = selectWarcraftGroup(groups, profileId, admin, (await searchParams).group);
  if (!group) notFound();
  const mainGroup = groups.find(item => item.id === "group-a");
  const altGroup = groups.find(item => item.id === warcraftAltGroupId);
  const viewingAlts = group.id === warcraftAltGroupId;
  const hub = { ...stored, objective: group.objective || stored.objective, players: visibleWarcraftPlayers(group.players), nights: group.nights };
  const { upcoming, calendarUnavailable } = await fetchUpcomingCalendarEvents().then(events => ({
    upcoming: warcraftCalendarNights(events),
    calendarUnavailable: false,
  })).catch(error => {
    console.error("[wow-forever] Calendar unavailable", error);
    return { upcoming: [], calendarUnavailable: true };
  });
  const nextNight = upcoming[0];
  const maintenance = warcraftMaintenanceNotice(stored.serviceStatus?.maintenance);
  const canManageOwn = !!email && !isMemberBlocked(email);
  const ownsCharacter = (source: WarcraftGroup, player: WarcraftPlayer) => canManageOwn && ownsWarcraftPlayer(source, player, profileId, mainGroup);
  const ownPlayers = hub.players.filter(player => canManageOwn && ownsWarcraftPlayer(group, player, profileId)).map(player => player.name);
  const profiles = admin ? getDb().prepare("SELECT id, email FROM user_profiles").all() as { id: string; email: string }[] : [];
  const { cards: rosterCards, unassigned } = warcraftRoster(group, altGroup);
  const ownerOptions = admin && mainGroup ? Object.entries(mainGroup.members) : undefined;
  const canAddAlt = !!altGroup && (admin || (canManageOwn && !!profileId && !!(mainGroup?.members[profileId] || altGroup.members[profileId])));
  const hiddenAlts = altGroup?.players.filter(player =>
    player.hidden && player.character.trim() && (admin || ownsCharacter(altGroup, player)),
  ) ?? [];
  const altPanelLabel = hiddenAlts.length ? "Manage alternate characters" : canAddAlt ? "Add Alternate Characters" : "Other alts";
  const renderGearChallenge = (source: WarcraftGroup, player: WarcraftPlayer) =>
    <GearChallenge key={`gear-${player.character}`} groupId={source.id} player={player.name} />;
  const renderAlt = ({ player: alt, group: source }: { player: WarcraftPlayer; group: WarcraftGroup }, inLayer = false) => {
    const own = ownsCharacter(source, alt);
    const altOwnerId = warcraftPlayerOwner(source, alt);
    const facts = <><CharacterFacts player={alt} showLevel /><HunterPet player={alt} /></>;
    return <div key={JSON.stringify([source.id, alt.name])} className={styles.rosterAlt}>
      <div className={styles.rosterAltHeader}>
        <PlayerPortrait player={alt} own={own} compact />
        <div>
          <h4 data-class={inLayer ? alt.className.trim().toLowerCase() : undefined}>{alt.character || alt.name}</h4>
          {inLayer && <p className={styles.rosterAltMeta}>
            {alt.level && <strong>Level {alt.level} </strong>}{alt.className || "Class pending"}
          </p>}
        </div>
      </div>
      {inLayer ? <details className={styles.rosterCharacterDetails}>
        <summary>Character details</summary>
        {facts}
      </details> : facts}
      {alt.character.trim() &&
        <><QuestDetails key={alt.character} groupId={source.id} player={alt.name} />{renderGearChallenge(source, alt)}</>}
      {(admin || own) && <CharacterEditor player={alt} groupId={source.id} altOwnerId={altOwnerId}
        ownerOptions={source.id === warcraftAltGroupId ? ownerOptions : undefined}
        canHideAlt={source.id === warcraftAltGroupId && !!alt.character.trim()} />}
    </div>;
  };
  const roster = <div className={styles.roster}>{rosterCards.map(({ player, alternates }, index) => <RosterCard
    key={player.name}
    name={player.name}
    count={alternates.length}
    alternates={alternates.map(alt => renderAlt(alt, true))}
  >
    <div className={styles.rosterMainProfile}>
      <PlayerPortrait player={player} own={ownPlayers.includes(player.name)} sweepDelay={index * 10 / rosterCards.length} />
      <div className={styles.rosterMainIdentity}>
        <strong>{player.character || "Character to be decided"}</strong>
        <span>Level <PlayerLevel player={player} /></span>
      </div>
    </div>
    <details className={styles.rosterCharacterDetails}>
      <summary>Character details</summary>
      <CharacterFacts player={player} />
      <HunterPet player={player} />
    </details>
    {player.character.trim() &&
      <><QuestDetails key={player.character} groupId={group.id} player={player.name} />{renderGearChallenge(group, player)}</>}
    {(admin || ownPlayers.includes(player.name)) && <CharacterEditor player={player} groupId={group.id} />}
  </RosterCard>)}</div>;

  return <div className={styles.page}>
    <header className={styles.hero}>
      <div className={styles.heroArtwork}>
        <Image src="/media/images/wow-forever/blizzard-forever-key-art-v1.webp" alt="Blizzard’s World of Warcraft: Forever key art: adventurers overlooking Azeroth’s forests, towers, and mountains beneath a violet and golden sky." fill sizes="100vw" priority />
      </div>
      <div className={styles.heroContent}>
      <p className={styles.eyebrow}>Suwanee Gamers · Our PC game night</p>
      <h1 className={styles.logoTitle}><Image src="/media/images/wow-forever/blizzard-forever-logo.png" alt="World of Warcraft Forever" width={882} height={718} sizes="(max-width: 700px) 80vw, 440px" priority className={styles.foreverLogo} /></h1>
      {admin && <p className={styles.eyebrow}>{partyLabel(group, available.indexOf(group))}</p>}
      <PartySwitcher groups={available} selected={group.id} admin={admin} />
      <p className={styles.tagline}>Azeroth is better together.</p>
      <p className={styles.intro}>Our weekly adventure with familiar friends. Find the next game night, meet the crew, and follow our story.</p>
      <div className={styles.actions}>{group.discordUrl && <a href={group.discordUrl} target="_blank" rel="noopener noreferrer">Join us on Discord ↗</a>}<a href="#party">Meet the party <PaintedIcon kind="shield" size={28} /></a><a href="#economy"><Coins aria-hidden="true" size={20} /> Auction House Economy</a></div>
      </div>
    </header>

    <div className={styles.planning} id="game-nights">
      <section className={styles.card} aria-labelledby="next-night-heading">
        <p className={styles.eyebrow}><PaintedIcon kind="calendar" /> Next game night</p>
        <h2 id="next-night-heading">{nextNight ? warcraftNightDate(nextNight) : calendarUnavailable ? "Check the calendar" : "More adventures ahead"}</h2>
        <p className={styles.nextNightTime}>{nextNight ? warcraftNightTime(nextNight) : calendarUnavailable ? "The schedule is temporarily unavailable." : "No WoW nights are listed in the next month."}</p>
        <p className={styles.small}>Game nights follow the Suwanee Gamers calendar.</p>
        {upcoming.length > 1 && <div className={styles.upcomingNights}><span>Coming up</span>{upcoming.slice(1, 4).map(event => <time key={`${event.uid}-${event.start}`} dateTime={event.start}>{warcraftNightDate(event)}<small>{warcraftNightTime(event)}</small></time>)}</div>}
        <div className={styles.actions}><Link href="/calendar">View the calendar ↗</Link>{group.discordUrl && <a href={group.discordUrl} target="_blank" rel="noopener noreferrer">Meet on Discord ↗</a>}</div>
        <aside className={styles.serviceNotice} aria-label="Blizzard server status">
          {maintenance && <p><strong>Scheduled Blizzard maintenance</strong> · {maintenance.text} · <a href={maintenance.sourceUrl} target="_blank" rel="noopener noreferrer">Blizzard notice ↗</a></p>}
          <p><a href={warcraftRealmStatusUrl} target="_blank" rel="noopener noreferrer">WoW Forever server status ↗</a> · <a href={blizzardMaintenanceUrl} target="_blank" rel="noopener noreferrer">Blizzard maintenance schedule ↗</a></p>
        </aside>
      </section>
      <section className={`${styles.card} ${styles.realmCard}`} aria-label="Our corner of Azeroth">
        <p className={styles.eyebrow}><PaintedIcon kind="compass" /> Our corner of Azeroth</p>
        <dl className={styles.details}><div><dt>Realm</dt><dd>{hub.realm === "To be decided" ? "Realm selection in progress" : hub.realm}</dd></div><div><dt>Faction</dt><dd className={styles.factionValue}>{/^Alliance\b/i.test(hub.faction) && <Image src="/media/images/wow-forever/blizzard-alliance-logo.png" alt="" width={42} height={48} className={styles.factionEmblem} />}<span>{hub.faction}</span></dd></div><div><dt>The crew</dt><dd>{hub.players.length} adventurers</dd></div></dl>
        <div className={styles.objective}><PaintedIcon kind="crystal" /><p>{hub.objective}</p></div>
      </section>
    </div>

    <section
      id="party"
      className={`${styles.section} ${styles.partySection}${!viewingAlts && group.id === "group-a" ? ` ${styles.adventurersHall}` : ""}`}
      aria-labelledby="party-heading"
    >
      <header className={styles.sectionBanner} data-theme="party">
        <PaintedIcon kind="shield" size={40} />
        <div>
          <p className={styles.eyebrow}>The party roster</p>
          <h2 id="party-heading">{partyLabel(group, groups.indexOf(group))}</h2>
          {!viewingAlts && <p className={styles.sectionBannerText}>The crew taking on Azeroth, one game night at a time.</p>}
        </div>
        {(canAddAlt || unassigned.length > 0 || hiddenAlts.length > 0) && <details id="alts" className={styles.rosterAddAlt}>
          <summary aria-label={altPanelLabel} title={altPanelLabel}>
            <span className={styles.rosterFlagLabel} aria-hidden="true">Alt&apos;s</span>
            <BannerFoldIcon kind="scroll" />
          </summary>
          <div className={styles.rosterAddAltPanel}>
            {canAddAlt && <AddCharacter ownerName={profileId ? mainGroup?.members[profileId] || altGroup?.members[profileId] || "" : ""} />}
            {hiddenAlts.length > 0 && <details className={styles.adventureFold}>
              <summary>Hidden alts ({hiddenAlts.length})</summary>
              {hiddenAlts.map(alt => <AltVisibility key={alt.name} player={alt} restore />)}
            </details>}
            {unassigned.length > 0 && <details className={styles.adventureFold}>
              <summary>Other alts ({unassigned.length})</summary>
              <div className={styles.roster}>{unassigned.map(alt => renderAlt(alt))}</div>
            </details>}
          </div>
        </details>}
      </header>
      <div className={styles.sectionBody}>
        {viewingAlts
          ? <div className={styles.roster}>{hub.players.filter(player => player.character.trim()).map(player => renderAlt({ player, group }))}</div>
          : group.id === "group-a" ? <RosterTurns>{roster}</RosterTurns> : roster}
      </div>
    </section>

    <Suspense fallback={<EconomyLoading />}>
      <EconomySection realm={hub.realm} faction={hub.faction} profileId={profileId} />
    </Suspense>

    <Professions />

    <section id="dungeons" className={`${styles.section} ${styles.dungeonSection}`} data-activity="dungeons" aria-labelledby="dungeon-heading">
      <details className={styles.adventureFold}>
        <summary className={styles.sectionBanner} data-theme="dungeons" aria-labelledby="dungeon-heading" aria-describedby="dungeon-description">
          <h2 aria-labelledby="dungeon-heading">
            <BannerFoldIcon kind="compass" />
            <span>
              <span id="dungeon-heading">Dungeons</span>
              <span id="dungeon-description" className={styles.sectionBannerText}>See who has cleared each dungeon on a main or an alt. Use Update clears to record your runs.</span>
            </span>
          </h2>
        </summary>
        <div className={styles.sectionBody}>
          <div className={styles.activityGuide}>
            <h3>How to find and join a dungeon group</h3>
            <ol>
              <li><strong>Pick a dungeon.</strong> Check its level range and location on the card below.</li>
              <li><strong>Open Group Finder in WoW Forever.</strong> Select the dungeon and your role. List yourself or contact the leader of a group that needs your role. If you’re organizing the run, list your group and invite players from your faction and ruleset.</li>
              <li><strong>Accept the party invite and meet at the entrance.</strong> Travel there with your group and enter through the dungeon portal.</li>
            </ol>
          </div>
          <DungeonProgress additionalQuestCharacters={unassigned.map(({ player, group: source }) => ({
            groupId: source.id, player: player.name, character: player.character,
          }))} players={rosterCards.map(({ player, alternates }) => ({
            name: player.name,
            characters: [{ player, group }, ...alternates].map(({ player: character, group: source }) => ({
              groupId: source.id,
              player: character.name,
              character: character.character,
              completed: completedWarcraftDungeons(source, character),
              canEdit: admin || ownsCharacter(source, character),
            })),
          }))} />
        </div>
      </details>
    </section>

    <section id="battlegrounds" className={`${styles.section} ${styles.dungeonSection}`} data-activity="battlegrounds" aria-labelledby="battleground-heading">
      <details className={styles.adventureFold}>
        <summary className={styles.sectionBanner} data-theme="battlegrounds" aria-labelledby="battleground-heading" aria-describedby="battleground-description">
          <h2 aria-labelledby="battleground-heading">
            <BannerFoldIcon kind="swords" />
            <span>
              <span id="battleground-heading">Battlegrounds</span>
              <span id="battleground-description" className={styles.sectionBannerText}>Check objectives, level requirements, and where to queue.</span>
            </span>
          </h2>
        </summary>
        <div className={styles.sectionBody}>
          <div className={styles.activityGuide}>
            <h3>How to queue and join</h3>
            <ol>
              <li><strong>Find a Battlemaster.</strong> In Ironforge, go to the Military Ward near 70, 89. In Stormwind, head to Stormwind Keep. Each card below names the Battlemaster for that match.</li>
              <li><strong>Choose a battleground and join its queue.</strong> Check the minimum level on the card below. To play with friends, form your party first with players on the same faction, ruleset, and level bracket, then have the party leader queue the group.</li>
              <li><strong>Accept the match invite.</strong> The game sends an invite when a match is ready. Accept it before it expires to enter the battleground.</li>
            </ol>
          </div>
          <Battlegrounds />
        </div>
      </details>
    </section>

    <section id="guild" className={`${styles.section} ${styles.guildSection}`} aria-labelledby="guild-heading">
      <details className={styles.adventureFold}>
        <summary className={styles.sectionBanner} data-theme="guild">
          <h2 id="guild-heading"><BannerFoldIcon kind="shield" /> Give our guild a name.</h2>
        </summary>
        <div className={styles.sectionBody}>
          <p className={styles.subtitle}>Nominate a name, then vote for your favorite. Each member gets one vote and can change it anytime.</p>
          <GuildVoting groupId={group.id} canVote={!!profileId && !!group.members[profileId]} currentVote={profileId ? group.guild?.votes[profileId] : undefined} nominations={(group.guild?.nominations ?? []).map(item => ({ id: item.id, name: item.name, nominatedBy: group.members[item.nominatedBy] || "A party member", votes: Object.entries(group.guild?.votes ?? {}).filter(([member, vote]) => !!group.members[member] && vote === item.id).length }))} />
        </div>
      </details>
    </section>

    {admin && <section className={`${styles.section} ${styles.editor}`}><header className={styles.sectionBanner} data-theme="admin"><div><p className={styles.eyebrow}>Party management · Admin</p><h2>Set the course.</h2></div></header><div className={styles.sectionBody}><details><summary>Edit game-night plans</summary><form action={updateWarcraftHub} className={styles.form}>
      <input type="hidden" name="groupId" value={group.id} /><p className={styles.small}>The current goal applies to this party. Realm and faction are shared. Game-night dates and times come from the calendar. Edit the World of Warcraft Forever events there.</p>
      {([['realm', 'Realm'], ['faction', 'Faction'], ['objective', 'Our current goal']] as const).map(([key, label]) => <label key={key}>{label}<input name={key} defaultValue={hub[key]} required maxLength={1000} /></label>)}
      <button>Save game-night plans</button>
    </form></details></div></section>}
    {admin && <section className={`${styles.section} ${styles.editor}`}><header className={styles.sectionBanner} data-theme="admin" data-tear="groups"><h2>Manage Warcraft groups</h2></header><div className={styles.sectionBody}><p>Members use their registered account email. One email | player name per line. Game-night plans above are shared by all groups.</p>{groups.map((option, index) => <details key={option.id}><summary>Edit {partyLabel(option, index)}</summary><form action={configureWarcraftGroup} className={styles.form}>
      <input type="hidden" name="groupId" value={option.id} />
      <label>Internal group name<input name="name" defaultValue={option.name} required maxLength={80} /></label>
      <label>Party name shown to members<input name="partyName" defaultValue={option.partyName} maxLength={80} placeholder="Azeroth Adventurers" /><span className={styles.small}>Used only for members who belong to multiple parties. Give each party a distinct name.</span></label>
      <label>Discord channel URL<input type="url" name="discordUrl" defaultValue={option.discordUrl} /></label>
      <label>Members (email | player name)<textarea name="members" rows={7} defaultValue={Object.entries(option.members).map(([id, name]) => `${profiles.find(profile => profile.id === id)?.email ?? ""} | ${name}`).join("\n")} /></label>
      <button>Save group</button>
    </form></details>)}</div></section>}
    <footer className={styles.footnote}>Our unofficial group hub for World of Warcraft: Forever. Hero artwork © Blizzard Entertainment, from <a href="https://worldofwarcraft.blizzard.com/en-us/forever/" target="_blank" rel="noopener noreferrer">the official WoW Forever site ↗</a>. Alliance emblem © Blizzard Entertainment, from the official World of Warcraft races page. Dungeon art © Blizzard Entertainment, from the <a href="https://worldofwarcraft.blizzard.com/en-us/news/24301455" target="_blank" rel="noopener noreferrer">official Forever dungeon guide</a> and the in-game Encounter Journal. Location and battleground art © Blizzard Entertainment, from the in-game maps and the <a href="https://worldofwarcraft.blizzard.com/en-us/news/24307308" target="_blank" rel="noopener noreferrer">Darkspear Islands guide</a>. Other illustrations created for Suwanee Gamers.</footer>
  </div>;
}
