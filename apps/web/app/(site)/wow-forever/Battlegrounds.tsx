import { groupWarcraftActivitiesByZone } from "@/lib/warcraftZones";
import { WarcraftActivityHeader } from "./WarcraftActivityHeader";
import styles from "./warcraft.module.css";

const battlegrounds = [
  {
    id: "warsong-gulch", name: "Warsong Gulch", level: 10, teams: 10,
    zone: "Ashenvale / Northern Barrens", location: "Ashenvale / Northern Barrens border",
    battlemasters: "Lylandris (Ironforge) · Elfarran (Stormwind)",
    objective: "Capture the enemy flag while defending your own.",
  },
  {
    id: "arathi-basin", name: "Arathi Basin", level: 20, teams: 15, zone: "Arathi Highlands",
    battlemasters: "Donal Osgood (Ironforge) · Lady Hoteshem (Stormwind)",
    objective: "Capture and hold bases to earn resources for your team.",
  },
  {
    id: "darkspear-islands", name: "Darkspear Islands", level: 30, teams: 15,
    zone: "Dustwallow Marsh", location: "Off the coast of Dustwallow Marsh",
    battlemasters: "James Battlewing (Stormwind)",
    objective: "Hold capture points and bring the central flag to a base your team controls.",
  },
  {
    id: "alterac-valley", name: "Alterac Valley", level: 51, teams: 40, zone: "Alterac Mountains",
    battlemasters: "Glordrum Steelbeard (Ironforge) · Thelman Slatefist (Stormwind)",
    objective: "Push through enemy defenses and defeat the opposing general.",
  },
];

const battlegroundZones = groupWarcraftActivitiesByZone(battlegrounds, battleground => battleground.zone);

export function Battlegrounds() {
  return <div className={styles.activityJournal}>
    {battlegroundZones.map(([zone, entries]) => <section key={zone} className={styles.activityZone} aria-label={zone}>
      <h3 className={styles.activityZoneHeading}>{zone}</h3>
      {entries.map(({ id, name, level, teams, location, battlemasters, objective }) => <article key={id} className={`${styles.activityCard} ${styles.battlegroundCard}`} aria-labelledby={id}>
        <WarcraftActivityHeader headingId={id} title={name} image={`/media/images/wow-forever/battlegrounds/${id}.webp`}>
          <span className={styles.activityCardLevel}>Level <strong>{level}+</strong></span>
          <span className={styles.activityCardBadge}>{teams} vs. {teams}</span>
          {location && <span className={styles.battlegroundLocation}>{location}</span>}
        </WarcraftActivityHeader>
        <div className={styles.battlegroundBrief}>
          <div>
            <h5 className={styles.activitySubhead}>Objective</h5>
            <p>{objective}</p>
          </div>
          <div>
            <h5 className={styles.activitySubhead}>Alliance Battlemasters</h5>
            <p>{battlemasters}</p>
          </div>
        </div>
      </article>)}
    </section>)}
  </div>;
}
