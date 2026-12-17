"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./warcraft.module.css";

export function RosterPopover({ title, className, onOpenChange, children }: {
  title: string;
  className?: string;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open || !trigger.current || !layer.current) return;
    const button = trigger.current;
    const panel = layer.current;
    const viewport = window.visualViewport;
    const positionLayer = () => {
      const anchor = button.getBoundingClientRect();
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? document.documentElement.clientWidth;
      const viewportHeight = viewport?.height ?? document.documentElement.clientHeight;
      const gutter = 12;
      const gap = 6;
      const width = Math.max(0, Math.min(420, viewportWidth - gutter * 2));
      const left = Math.max(viewportLeft + gutter,
        Math.min(anchor.left, viewportLeft + viewportWidth - width - gutter));
      const below = viewportTop + viewportHeight - gutter - anchor.bottom - gap;
      const above = anchor.top - viewportTop - gutter - gap;
      const opensAbove = below < 240 && above > below;

      panel.style.width = `${width}px`;
      panel.style.left = `${left}px`;
      panel.style.maxHeight = `${Math.max(0, Math.min(560, opensAbove ? above : below))}px`;
      panel.style.top = opensAbove ? "auto" : `${anchor.bottom + gap}px`;
      panel.style.bottom = opensAbove ? `${document.documentElement.clientHeight - anchor.top + gap}px` : "auto";
    };
    positionLayer();
    window.addEventListener("scroll", positionLayer, true);
    window.addEventListener("resize", positionLayer);
    viewport?.addEventListener("resize", positionLayer);
    viewport?.addEventListener("scroll", positionLayer);
    return () => {
      window.removeEventListener("scroll", positionLayer, true);
      window.removeEventListener("resize", positionLayer);
      viewport?.removeEventListener("resize", positionLayer);
      viewport?.removeEventListener("scroll", positionLayer);
    };
  }, [open]);

  return <div className={styles.rosterCharacterDetails}>
    <button ref={trigger} type="button" className={styles.rosterPopoverTrigger}
      popoverTarget={panelId} aria-expanded={open} aria-controls={panelId}>{title}</button>
    <div ref={layer} id={panelId} className={`${styles.questDetails} ${styles.rosterPopoverPanel}${className ? ` ${className}` : ""}`}
      role="region" aria-label={title} popover="auto" onToggle={event => {
        if (event.target !== event.currentTarget) return;
        const shown = event.newState === "open";
        setOpen(shown);
        onOpenChange?.(shown);
      }}>
      <div className={styles.rosterPopoverHeader}>
        <strong>{title}</strong>
        <button type="button" popoverTarget={panelId} popoverTargetAction="hide">Close</button>
      </div>
      {children}
    </div>
  </div>;
}
