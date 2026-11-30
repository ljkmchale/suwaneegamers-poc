"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { defenderSprites, koboldDefeatSprite, koboldLane, koboldSprite, playKoboldEncounter } from "./koboldEncounter";
import styles from "./warcraft.module.css";

const rosterMotionMedia = "(min-width: 720px) and (min-height: 600px), (min-width: 1024px) and (hover: hover) and (pointer: fine)";
const xypherSprite = "/media/images/wow-forever/xypher-mage-sprites-v1.webp";
const bearForm = "/media/images/wow-forever/druid-bear-form-v2.webp";
const partySprites = new Map([
  ["theron bahndoso", "/media/images/wow-forever/characters/theron-bahndoso-action-v2.webp"],
  ["gunnhilde bronzebelly", "/media/images/wow-forever/characters/gunnhilde-bronzebelly-action-v2.webp"],
  ["victoria visconti", "/media/images/wow-forever/characters/victoria-visconti-action-v2.webp"],
  ["cerenia shadethorn", "/media/images/wow-forever/characters/cerenia-shadethorn-action-v2.webp"],
  ["eve everlast", "/media/images/wow-forever/characters/eve-everlast-action-v2.webp"],
  ["xikar lionmaine", "/media/images/wow-forever/characters/xikar-lionmaine-action-v1.webp"],
]);
const reducedMotionMedia = "(prefers-reduced-motion: reduce)";
const turnCooldown = 60_000;
const eligibilityInterval = 2_000;
const fightChance = 1 / 3;
const maxZapsBetweenFights = 2;
const partySpriteGround = 218 / 224;

type ClassAction = { effect: "spell" | "arrow" | "lightning" | "slash" | "claw" | "hammer" | "palm"; color: string };

const classActions = new Map<string, ClassAction>([
  ["mage", { effect: "spell", color: "#88dfff" }],
  ["hunter", { effect: "arrow", color: "#d7e68a" }],
  ["druid", { effect: "claw", color: "#b9f29e" }],
  ["shaman", { effect: "lightning", color: "#d3a5ff" }],
  ["paladin", { effect: "hammer", color: "#ffd574" }],
  ["warrior", { effect: "slash", color: "#ff9b68" }],
  ["rogue", { effect: "slash", color: "#d8c2ec" }],
  ["priest", { effect: "spell", color: "#fff0b2" }],
  ["warlock", { effect: "spell", color: "#a2ff71" }],
  ["deathknight", { effect: "slash", color: "#8fd0fa" }],
  ["monk", { effect: "palm", color: "#82ecd4" }],
  ["demonhunter", { effect: "slash", color: "#b5f079" }],
  ["evoker", { effect: "spell", color: "#ffad85" }],
]);

export function RosterTurns({ children }: { children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const stop = useRef<AbortController | null>(null);
  const nextTurnAt = useRef(0);
  const zapCounts = useRef(new Map<string, number>());
  const fightCounts = useRef(new Map<string, number>());
  const lastCharacter = useRef({ zap: "", fight: "" });
  const zapsSinceFight = useRef(maxZapsBetweenFights);
  const [motionAvailable, setMotionAvailable] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(rosterMotionMedia);
    const sync = () => {
      if (!media.matches) {
        stage.current?.removeAttribute("data-roster-fight-pending");
        stop.current?.abort();
      }
      setMotionAvailable(media.matches);
    };
    media.addEventListener("change", sync);
    sync();
    return () => {
      media.removeEventListener("change", sync);
      stop.current?.abort();
    };
  }, []);

  const play = useCallback(async () => {
    if (performance.now() < nextTurnAt.current) return;
    const reduced = window.matchMedia(reducedMotionMedia);
    if (stop.current) return;

    const area = stage.current;
    if (document.hidden || !window.matchMedia(rosterMotionMedia).matches) {
      area?.removeAttribute("data-roster-fight-pending");
      return;
    }
    const portraits = area?.querySelectorAll<HTMLElement>("[data-turn-portrait]");
    const actor = area?.querySelector<HTMLElement>("[data-turn-actor]");
    const kobold = area?.querySelector<HTMLElement>("[data-turn-kobold]");
    const bolt = area?.querySelector<HTMLElement>("[data-turn-effect]");
    if (!area || !portraits || portraits.length < 2 || !actor || !kobold || !bolt) return;

    const levelBusy = (card: Element | null) => {
      const levelEffect = card?.querySelector(`.${styles.levelStrikeEffect}`);
      return Boolean(card?.querySelector("[data-level-striking]") || levelEffect?.getAnimations?.({ subtree: true }).some(animation =>
        animation.playState === "running" && animation.effect?.getComputedTiming().progress != null,
      ));
    };
    const isVisible = (portrait: HTMLElement, fully = false) => {
      const rect = portrait.getBoundingClientRect();
      return !document.hidden && rect.width > 0 && (fully
        ? rect.top >= 0 && rect.bottom <= window.innerHeight
        : rect.bottom > 0 && rect.top < window.innerHeight);
    };
    const canPlay = (portrait: HTMLElement) => isVisible(portrait) && !levelBusy(portrait.closest("article"));
    const entries = Array.from(portraits);
    const visible = entries.flatMap(portrait => {
      const character = portrait.dataset.turnPortrait?.trim();
      const className = portrait.dataset.class?.split("·")[0].replace(/[\s-]+/g, "") ?? "";
      const action = classActions.get(className);
      if (!character || !action || !isVisible(portrait)) return [];
      return [{ portrait, character, className, action }];
    });
    const defenders = visible.filter(entry => isVisible(entry.portrait, true) && defenderSprites.has(entry.character.toLowerCase()));
    const fight = !reduced.matches && defenders.length > 0 && (
      area.hasAttribute("data-roster-fight-pending") || zapsSinceFight.current >= maxZapsBetweenFights || Math.random() < fightChance
    );
    // Let an active level strike finish before starting the encounter.
    area.toggleAttribute("data-roster-fight-pending", fight);
    if (fight && entries.some(portrait => levelBusy(portrait.closest("article")))) return;
    const turn = fight ? "fight" : "zap";
    const counts = fight ? fightCounts.current : zapCounts.current;
    const candidates = fight ? defenders : visible.filter(entry => canPlay(entry.portrait));
    if (!candidates.length) return;
    const countFor = (character: string) => counts.get(character) ?? 0;
    const fewestTurns = Math.min(...candidates.map(entry => countFor(entry.character)));
    const next = candidates.filter(entry => countFor(entry.character) === fewestTurns);
    const alternatives = next.filter(entry => entry.character !== lastCharacter.current[turn]);
    const pool = alternatives.length ? alternatives : next;
    const { portrait: origin, character, className, action } = pool[Math.floor(Math.random() * pool.length)];
    const targets = entries.filter(portrait => portrait !== origin);
    let started = false;
    const recordTurn = (played: "fight" | "zap") => {
      const playedCounts = played === "fight" ? fightCounts.current : zapCounts.current;
      playedCounts.set(character, (playedCounts.get(character) ?? 0) + 1);
      lastCharacter.current[played] = character;
      if (played === "zap") zapsSinceFight.current++;
      started = true;
    };
    const controller = new AbortController();
    stop.current = controller;

    const cancel = () => controller.abort();
    const stopWhenHidden = () => { if (document.hidden) cancel(); };
    const resize = new ResizeObserver(() => {
      const { width, height } = area.getBoundingClientRect();
      if (width !== stageSize.width || height !== stageSize.height) cancel();
    });
    const stageSize = area.getBoundingClientRect();
    const timers = new Set<Animation>();
    const animate = (element: HTMLElement, frames: Keyframe[], duration: number) => {
      const animation = element.animate(frames, { duration, fill: "both" });
      timers.add(animation);
      return animation.finished;
    };
    const cleanup = () => {
      for (const animation of timers) animation.cancel();
      timers.clear();
    };
    controller.signal.addEventListener("abort", cleanup, { once: true });
    reduced.addEventListener("change", cancel);
    document.addEventListener("visibilitychange", stopWhenHidden);
    resize.observe(area);

    try {
      function highlight(portrait: HTMLElement, duration = 440, teleport = false) {
        const rim = portrait.appendChild(document.createElement("span"));
        rim.className = teleport ? `${styles.turnRim} ${styles.turnDepartureRim}` : styles.turnRim;
        rim.setAttribute("aria-hidden", "true");
        rim.style.setProperty("--turn-color", action.color);
        return animate(rim, [{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], duration)
          .finally(() => rim.remove());
      }

      if (reduced.matches) {
        recordTurn("zap");
        for (const portrait of [origin, ...targets, origin]) {
          await highlight(portrait, 540);
          cleanup();
        }
        return;
      }

      const image = origin.querySelector("img");
      const portraitSource = image?.currentSrc || image?.src;
      const loadArt = (src: string) => new Promise<boolean>(resolve => {
        const art = new window.Image();
        const finish = (loaded: boolean) => {
          window.clearTimeout(timeout);
          controller.signal.removeEventListener("abort", stopLoading);
          art.onload = null;
          art.onerror = null;
          resolve(loaded);
        };
        const stopLoading = () => finish(false);
        const timeout = window.setTimeout(stopLoading, 4000);
        controller.signal.addEventListener("abort", stopLoading, { once: true });
        art.onload = () => finish(true);
        art.onerror = stopLoading;
        art.src = src;
      });
      const usesOriginalSprite = className === "mage" && origin.hasAttribute("data-turn-xypher");
      const sprite = usesOriginalSprite ? xypherSprite : partySprites.get(character.toLowerCase());
      const duelArt = fight ? defenderSprites.get(character.toLowerCase()) : undefined;
      const [hasSprite, hasBear, hasDuel, hasKobold, hasDefeat] = await Promise.all([
        sprite && loadArt(sprite),
        className === "druid" && loadArt(bearForm),
        duelArt && loadArt(duelArt),
        fight && loadArt(koboldSprite),
        fight && loadArt(koboldDefeatSprite),
      ]);
      if (controller.signal.aborted || !canPlay(origin)) return;
      if (fight && entries.some(portrait => levelBusy(portrait.closest("article")))) return;

      let animated = false;
      const showArt = (src?: string, sheet = false) => {
        animated = sheet;
        actor.toggleAttribute("data-turn-sheet", sheet);
        actor.style.backgroundPosition = "";
        actor.style.backgroundImage = src ? `url(${JSON.stringify(src)})` : "";
        actor.textContent = src ? "" : character.slice(0, 1).toUpperCase();
      };
      const originalArt = hasSprite ? sprite : portraitSource;
      showArt(originalArt, Boolean(hasSprite));
      bolt.dataset.turnKind = action.effect;
      bolt.style.setProperty("--turn-color", action.color);
      actor.style.opacity = "0";
      actor.hidden = false;
      const size = actor.offsetWidth;
      const height = actor.offsetHeight;
      const bootLine = hasSprite ? (usesOriginalSprite ? .95 : partySpriteGround) : 1;
      const move = (x: number, y: number, direction: number) =>
        `translate(${x}px,${y}px) scaleX(${direction})`;
      const framePosition = (frame: number) => `${(frame % 4) * 100 / 3}% ${frame < 4 ? 0 : 100}%`;
      const pose = (frame: number) => {
        if (animated) actor.style.backgroundPosition = framePosition(frame);
      };

      const landingBeside = (portrait: HTMLElement) => {
        const bounds = area.getBoundingClientRect();
        const frame = portrait.getBoundingClientRect();
        const card = portrait.closest("article")?.getBoundingClientRect() ?? bounds;
        const gap = 8;
        const right = frame.right - bounds.left + gap;
        const left = frame.left - bounds.left - size - gap;
        const fitsCard = right + size <= card.right - bounds.left;
        const onRight = fitsCard || left < 0;
        return {
          x: Math.max(0, Math.min(bounds.width - size, onRight ? right : left)),
          y: frame.bottom - bounds.top - height * bootLine,
          facing: onRight ? -1 : 1,
          rimX: (onRight ? frame.right : frame.left) - bounds.left,
          rimY: frame.top + frame.height / 2 - bounds.top,
        };
      };

      const doorstep = landingBeside(origin);
      const exitDirection = -doorstep.facing;
      let position = doorstep;

      function walkPoses(steps: number) {
        return Array.from({ length: steps }, (_, i) => ({
          backgroundPosition: framePosition(i % 4),
          easing: "steps(1, end)",
        }));
      }
      const walkTo = async (stand: Pick<typeof position, "x" | "y">, directionAtStop: number) => {
        const direction = Math.sign(stand.x - position.x) || directionAtStop;
        const distance = Math.hypot(stand.x - position.x, stand.y - position.y);
        if (distance > 12) {
          const duration = Math.min(1850, Math.max(360, distance * 4));
          const steps = Math.max(4, Math.round(duration / 120));
          const stride = animated ? [
            { transform: move(position.x, position.y, direction) },
            { transform: move(stand.x, stand.y, direction) },
          ] : Array.from({ length: steps + 1 }, (_, step) => {
            const progress = step / steps;
            const y = position.y + (stand.y - position.y) * progress - (step % 2 && step < steps ? 4 : 0);
            return { transform: move(position.x + (stand.x - position.x) * progress, y, direction) };
          });
          await Promise.all([
            animate(actor, stride, duration),
            animated && animate(actor, walkPoses(steps), duration),
          ]);
        }
      };

      const teleportAt = async (returning: boolean) => {
        const portal = area.appendChild(document.createElement("span"));
        portal.className = styles.turnPortal;
        portal.setAttribute("aria-hidden", "true");
        portal.style.setProperty("--turn-color", action.color);
        portal.style.left = `${doorstep.x + size / 2}px`;
        portal.style.top = `${doorstep.y + height * 0.58}px`;
        const duration = 540;
        actor.style.transform = move(doorstep.x, doorstep.y, returning ? -exitDirection : exitDirection);
        pose(4);
        try {
          await Promise.all([
            highlight(origin, duration, true),
            animate(portal, [
              { opacity: 0, transform: "translate(-50%, -50%) scale(.58)" },
              { opacity: .95, transform: "translate(-50%, -50%) scale(1)", offset: .35 },
              { opacity: 0, transform: "translate(-50%, -50%) scale(1.24)" },
            ], duration),
            animate(actor, [
              { opacity: returning ? 1 : 0 },
              { opacity: returning ? 0 : 1, offset: .55 },
              { opacity: returning ? 0 : 1 },
            ], duration),
            animate(origin, [{ opacity: 1 }, { opacity: 1 }], duration * .35).then(() => {
              origin.toggleAttribute("data-turn-away", !returning);
            }),
          ]);
          actor.style.opacity = returning ? "0" : "1";
          cleanup();
        } finally {
          portal.remove();
        }
      };

      const shiftForm = async (shiftingToBear: boolean) => {
        const color = action.color;
        const flash = `brightness(2) drop-shadow(0 0 16px ${color})`;
        pose(5);
        await animate(actor, [{ filter: "brightness(1)" }, { filter: flash }], 240);
        showArt(shiftingToBear ? bearForm : originalArt, shiftingToBear || Boolean(hasSprite));
        pose(6);
        await animate(actor, [{ filter: flash }, { filter: "brightness(1)" }], 260);
        pose(7);
        cleanup();
      };

      const depart = async () => {
        await teleportAt(false);
        if (hasBear) await shiftForm(true);
      };
      const lane = hasDuel && hasKobold && hasDefeat && hasSprite && (className !== "druid" || hasBear)
        ? koboldLane(area.getBoundingClientRect(), doorstep, size, height)
        : undefined;
      if (lane && duelArt) {
        area.setAttribute("data-roster-fighting", "");
        recordTurn("fight");
        await playKoboldEncounter({
          actor, kobold, bolt, lane, size, height, className, color: action.color, defenderSprite: duelArt,
          travelSprite: originalArt!,
          animate, cleanup, depart, walkTo,
          place: (at, facing) => {
            position = { ...doorstep, ...at, facing };
            actor.style.transform = move(at.x, at.y, facing);
          },
        });
        actor.removeAttribute("data-turn-combat");
        showArt(hasBear ? bearForm : originalArt, true);
      } else {
        recordTurn("zap");
        await depart();
      }

      for (const target of lane && duelArt ? [] : targets) {
        const stand = landingBeside(target);
        const { rimX, rimY, facing } = stand;
        await walkTo(stand, facing);
        actor.style.transform = move(stand.x, stand.y, facing);
        cleanup();
        pose(5);
        await animate(actor, [{ opacity: 1 }, { opacity: 1 }], className === "hunter" ? 650 : 200);
        const ranged = action.effect === "spell" || action.effect === "arrow" || action.effect === "lightning";
        bolt.hidden = false;
        if (ranged) {
          pose(6);
          const reach = usesOriginalSprite && hasSprite ? .88 : .68;
          const handX = stand.x + size * (facing > 0 ? reach : 1 - reach);
          const handY = stand.y + height * (usesOriginalSprite && hasSprite ? .26 : .46);
          const dx = rimX - handX;
          const dy = rimY - handY;
          const angle = Math.atan2(dy, dx);
          const travel = Math.max(0, Math.hypot(dx, dy) - bolt.offsetWidth);
          const aim = `translate(${handX}px,${handY - bolt.offsetHeight / 2}px) rotate(${angle}rad)`;
          await animate(bolt, [{ transform: aim }, { transform: `${aim} translateX(${travel}px)` }], className === "hunter" ? 380 : 240);
        } else {
          const attack = `translate(${rimX - bolt.offsetWidth / 2}px,${rimY - bolt.offsetHeight / 2}px)`;
          const swing = className === "rogue" ? -42 : 48;
          await Promise.all([
            animate(actor, [
              { transform: move(stand.x, stand.y, facing) },
              { transform: move(stand.x + facing * (hasBear ? 34 : 25), stand.y - 7, facing), offset: .46 },
              { transform: move(stand.x, stand.y, facing) },
            ], 440),
            animate(bolt, [
              { transform: `${attack} rotate(${-swing}deg) scale(.4)`, opacity: 0 },
              { transform: `${attack} rotate(${swing * .25}deg)`, opacity: 1, offset: .46 },
              { transform: `${attack} rotate(${swing}deg) scale(1.15)`, opacity: 0 },
            ], 440),
            animated && animate(actor, [
              { backgroundPosition: framePosition(5), easing: "steps(1, end)" },
              { backgroundPosition: framePosition(6), easing: "steps(1, end)", offset: .32 },
              { backgroundPosition: framePosition(7), offset: .75 },
            ], 440),
          ]);
        }
        bolt.hidden = true;
        pose(7);
        await highlight(target);
        cleanup();
        position = stand;
      }

      await walkTo(doorstep, -exitDirection);
      actor.style.transform = move(doorstep.x, doorstep.y, -exitDirection);
      cleanup();
      if (hasBear) await shiftForm(false);
      await teleportAt(true);
      if (lane && duelArt) zapsSinceFight.current = 0;
    } catch {
      // A canceled animation or unavailable sprite leaves the static portrait visible.
    } finally {
      cleanup();
      area.removeAttribute("data-roster-fight-pending");
      area.removeAttribute("data-roster-fighting");
      origin.removeAttribute("data-turn-away");
      kobold.hidden = true;
      kobold.removeAttribute("data-turn-defeat");
      kobold.style.backgroundImage = "";
      kobold.style.backgroundPosition = "";
      actor.hidden = true;
      actor.style.opacity = "";
      actor.style.backgroundImage = "";
      actor.style.backgroundPosition = "";
      actor.textContent = "";
      actor.removeAttribute("data-turn-sheet");
      actor.removeAttribute("data-turn-combat");
      bolt.hidden = true;
      bolt.removeAttribute("data-turn-spell");
      reduced.removeEventListener("change", cancel);
      document.removeEventListener("visibilitychange", stopWhenHidden);
      resize.disconnect();
      if (started) nextTurnAt.current = performance.now() + turnCooldown;
      stop.current = null;
    }
  }, []);

  useEffect(() => {
    if (!motionAvailable) return;
    const timer = window.setInterval(() => void play(), eligibilityInterval);
    return () => window.clearInterval(timer);
  }, [motionAvailable, play]);

  return <div ref={stage} className={styles.turnStage}>
    {children}
    {motionAvailable && <>
      <div data-turn-actor className={styles.turnActor} aria-hidden="true" hidden />
      <div data-turn-kobold data-turn-sheet className={styles.turnActor} aria-hidden="true" hidden />
      <div data-turn-effect className={styles.turnEffect} aria-hidden="true" hidden />
    </>}
  </div>;
}

