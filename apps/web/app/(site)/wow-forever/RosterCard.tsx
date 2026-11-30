"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./warcraft.module.css";

export function RosterCard({ name, count, children, alternates }: { name: string; count: number; children: ReactNode; alternates: ReactNode }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const alternateId = useId();
  const label = count > 0 ? `Alts ${count}` : "Alts";

  useLayoutEffect(() => {
    if (!open || !button.current || !layer.current) return;
    const trigger = button.current;
    const panel = layer.current;
    const positionLayer = () => {
      const card = (trigger.closest("article") ?? trigger).getBoundingClientRect();
      const heading = (trigger.parentElement?.parentElement ?? trigger).getBoundingClientRect();
      const cardLeft = card.left;
      const viewportWidth = document.documentElement.clientWidth;
      const margin = 12;
      const preferredWidth = 260 + Math.min(Math.max(count - 1, 0), 2) * 230;
      // Keep the left edge on the card; shrink to the room available, and only slide left if even a narrow panel won't fit.
      const minWidth = Math.min(260, viewportWidth - margin * 2);
      const width = Math.max(minWidth, Math.min(preferredWidth, viewportWidth - margin - cardLeft));
      // Open under the heading, lined up with the card's left edge like the rest of the roster.
      const left = Math.max(margin, Math.min(cardLeft, viewportWidth - width - margin));

      panel.style.width = `${width}px`;
      // The layer is positioned against the card (the control is static), so measure from the card.
      panel.style.left = `${left - card.left}px`;
      panel.style.top = `${heading.bottom - card.top + 8}px`;
    };
    positionLayer();
    window.addEventListener("resize", positionLayer);
    return () => window.removeEventListener("resize", positionLayer);
  }, [count, open]);

  return <article className={styles.player}>
    <div className={styles.rosterPlayerHeading}>
      <h3>{name}</h3>
      <div className={styles.rosterAltsControl}>
        <button
          ref={button}
          type="button"
          className={styles.rosterAltsButton}
          aria-label={`${label} for ${name}`}
          aria-expanded={open}
          aria-controls={alternateId}
          onClick={() => setOpen(value => !value)}
        >{label}</button>
        <div ref={layer} id={alternateId} className={styles.rosterAltsLayer} role="region" aria-label={`Alts for ${name}`} hidden={!open}>
          {count ? <div className={styles.rosterAltsGrid}>{alternates}</div> : <p className={styles.small}>No alternate characters added yet.</p>}
        </div>
      </div>
    </div>
    {children}
  </article>;
}
