import Image from "next/image";
import type { ReactNode } from "react";
import styles from "./warcraft.module.css";

export function WarcraftActivityHeader({ headingId, title, image, artOverlay, children }: { headingId: string; title: string; image: string; artOverlay?: ReactNode; children: ReactNode }) {
  return <header className={styles.activityCardHeader}>
    <div className={styles.activityCardTitle}>
      <div className={styles.activityTitleLine}>
        <span className={styles.activityEmblem} aria-hidden="true"><span className={styles.paintedIcon} /></span>
        <h4 id={headingId}>{title}</h4>
      </div>
      <div className={styles.activityCardFacts}>{children}</div>
    </div>
    <div className={styles.activityCardArt}>
      <Image src={image} alt="" fill sizes="(max-width: 639px) 100vw, (max-width: 1230px) 26vw, 320px" />
      {artOverlay}
    </div>
  </header>;
}
