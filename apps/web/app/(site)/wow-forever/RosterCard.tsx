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
      const anchor = trigger.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const margin = 12;
      const gap = 8;
      const preferredWidth = 260 + Math.min(Math.max(count - 1, 0), 2) * 230;
      const right = viewportWidth - anchor.right - gap - margin;
      const left = anchor.left - gap - margin;
      const fitsBeside = Math.max(left, right) >= 250;
      const useRight = right >= preferredWidth || right >= left;
      const available = fitsBeside ? (useRight ? right : left) : viewportWidth - margin * 2;
      const width = Math.min(preferredWidth, available);
      const offset = fitsBeside
        ? (useRight ? anchor.width + gap : -width - gap)
        : Math.max(margin, Math.min(anchor.left, viewportWidth - width - margin)) - anchor.left;

      panel.style.width = `${width}px`;
      panel.style.left = `${offset}px`;
      panel.style.top = fitsBeside ? "0" : "calc(100% + 8px)";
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
