"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./warcraft.module.css";

const moves = {
  paladin: { origin: .8, bend: .65, turn: 125, duration: 1150, delay: 3900 },
  warrior: { origin: .94, bend: .36, turn: -80, duration: 850, delay: 5700 },
  mage: { origin: .52, bend: .86, turn: 100, duration: 1350, delay: 7500 },
  rogue: { origin: .05, bend: .08, turn: 48, duration: 720, delay: 9300 },
  druid: { origin: .72, bend: .92, turn: 155, duration: 1500, delay: 11100 },
  hunter: { origin: .88, bend: .56, turn: -20, duration: 940, delay: 12900 },
} as const;

export type LevelStrikeClass = keyof typeof moves;

export function ClassLevelStrike({ className, level, ornament }: { className: LevelStrikeClass; level: string; ornament: ReactNode }) {
  const target = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLSpanElement>(null);
  const streak = useRef<HTMLSpanElement>(null);
  const projectile = useRef<HTMLSpanElement>(null);
  const impact = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const label = target.current;
    const layer = field.current;
    const flying = projectile.current;
    const trail = streak.current;
    const burst = impact.current;
    if (!label || !layer || !flying || !trail || !burst) return;
    const move = moves[className];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number;
    let flight: Animation | undefined;
    let trailing: Animation | undefined;
    let trailFade: Animation | undefined;
    let landing: Animation | undefined;

    function play() {
      const fighting = Boolean(layer!.closest("[data-roster-fight-pending], [data-roster-fighting]"));
      timer = window.setTimeout(play, fighting ? 1200 : 15500);
      if (fighting) return;
      const bounds = layer!.getBoundingClientRect();
      const finish = label!.getBoundingClientRect();
      if (reducedMotion.matches || document.hidden || !bounds.width || bounds.top >= innerHeight || finish.bottom <= 0 || finish.top >= innerHeight) return;
      const x = finish.left - bounds.left + finish.width / 2;
      const y = finish.top - bounds.top + finish.height / 2;
      const startX = bounds.width * move.origin;
      const bendX = bounds.width * move.bend;
      const bendY = y * .42;
      const startAngle = Math.atan2(bendY - 16, bendX - startX) * 180 / Math.PI;
      const finishAngle = Math.atan2(y - bendY, x - bendX) * 180 / Math.PI;
      const flightTiming = { duration: move.duration, easing: "cubic-bezier(.42, .03, .8, .55)" };
      const transform = (left: number, top: number, turn: number, scale: number) =>
        `translate(${left}px, ${top}px) translate(-50%, -50%) rotate(${turn}deg) scale(${scale})`;
      flight = flying!.animate([
        { transform: transform(startX, 16, -move.turn, .55), opacity: 0 },
        { transform: transform(bendX, bendY, -move.turn / 2, 1), opacity: 1, offset: .45 },
        { transform: transform(x, y, move.turn, .85), opacity: 1, offset: .98 },
        { transform: transform(x, y, move.turn, .65), opacity: 0 },
      ], flightTiming);
      const streakTransform = (left: number, top: number, angle: number, length: number) =>
        `translate(${left}px, ${top}px) translate(-100%, -50%) rotate(${angle}deg) scaleX(${length})`;
      trailing?.cancel();
      trailFade?.cancel();
      trailing = trail!.animate([
        { transform: streakTransform(startX, 16, startAngle, .2), opacity: 0 },
        { transform: streakTransform(bendX, bendY, finishAngle, 1), opacity: .8, offset: .45 },
        { transform: streakTransform(x, y, finishAngle, .86), opacity: .68 },
      ], { ...flightTiming, fill: "forwards" });
      trailFade = trail!.animate([
        { opacity: .68 },
        { opacity: .48, offset: .32 },
        { opacity: 0 },
      ], { delay: move.duration, duration: 620, easing: "ease-out", fill: "forwards" });
      landing = burst!.animate([
        { transform: transform(x, y, 0, .28), opacity: 0 },
        { transform: transform(x, y, 14, .78), opacity: .9, offset: .18 },
        { transform: transform(x, y, 28, 1.18), opacity: 0 },
      ], { delay: move.duration - 20, duration: 520, easing: "ease-out" });
    }

    function stopMotion() {
      if (!reducedMotion.matches) return;
      flight?.cancel();
      trailing?.cancel();
      trailFade?.cancel();
      landing?.cancel();
    }

    reducedMotion.addEventListener("change", stopMotion);
    timer = window.setTimeout(play, move.delay);
    return () => {
      window.clearTimeout(timer);
      reducedMotion.removeEventListener("change", stopMotion);
      flight?.cancel();
      trailing?.cancel();
      trailFade?.cancel();
      landing?.cancel();
    };
  }, [className, level]);

  return <>
    <span ref={target} className={styles.shamanStrikeTarget}>{level}</span>
    <span ref={field} className={styles.levelStrikeEffect} data-class={className} aria-hidden="true">
      <span ref={streak} className={styles.levelStrikeStreak} />
      <span ref={projectile} className={styles.levelStrikeProjectile}>{ornament}</span>
      <span ref={impact} className={styles.levelStrikeImpact} />
    </span>
  </>;
}
