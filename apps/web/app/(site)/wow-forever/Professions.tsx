import { FlaskConical } from "lucide-react";
import styles from "./warcraft.module.css";

export function Professions() {
  return (
    <section id="professions" className={`${styles.section} ${styles.professionsSection}`} aria-labelledby="professions-heading">
      <details className={styles.adventureFold}>
        <summary className={styles.sectionBanner} data-theme="professions" aria-describedby="professions-description">
          <h2 id="professions-heading">
            <span className={styles.sectionFoldIcon} aria-hidden="true"><FlaskConical size={28} /></span>
            <span>
              Professions
              <span id="professions-description" className={styles.sectionBannerText}>Recipes and crafting references for our adventures in Azeroth.</span>
            </span>
          </h2>
        </summary>
        <div className={styles.sectionBody}>
          <article className={styles.professionReference} aria-labelledby="alchemy-recipes-heading">
            <FlaskConical className={styles.professionIcon} size={36} aria-hidden="true" />
            <div>
              <h3 id="alchemy-recipes-heading">Alchemy recipes</h3>
              <p>Find ingredients, skill requirements, and where to learn recipes in WoW Forever.</p>
              <a href="https://wowforevertalents.com/professions/alchemy/?utm_source=chatgpt.com" target="_blank" rel="noopener noreferrer">
                Browse Alchemy recipes <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
              </a>
              <p className={styles.professionSource}>Recipe reference · WoW Forever Talents</p>
            </div>
          </article>
        </div>
      </details>
    </section>
  );
}
