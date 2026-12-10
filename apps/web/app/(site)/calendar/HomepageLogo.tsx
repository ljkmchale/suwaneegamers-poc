"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ComponentProps } from "react";
import { LogoLightning } from "./LogoLightning";
import { findNextGamePanel } from "./cardLightning";
import christmas from "./homeChristmas.module.css";

const FIRST_PLAY_MS = 2500;
export const HOMEPAGE_DRAGON_INTERVAL_MS = 180_000;
const SANTA_HAT = "/media/images/home-dragon-cinematic/christmas-hat.webp";

export function HomepageLogo(props: ComponentProps<typeof LogoLightning>) {
  const isHomepage = usePathname() === "/";
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isHomepage || !container.current) return;
    const wrapper = container.current;
    const image = wrapper.querySelector("img");
    if (!image) return;
    const logo = image;
    const santaHat = wrapper.closest("[data-home-christmas]")
      ? wrapper.querySelector<HTMLElement>("[data-home-santa-hat]")
      : null;

    const desktop = window.matchMedia("(min-width: 900px) and (hover: hover) and (pointer: fine)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let nextStart = performance.now() + FIRST_PLAY_MS;
    let timer = 0;
    let frame = 0;
    let loading = false;
    let disposed = false;
    let overlay: HTMLCanvasElement | undefined;
    let assets: ReturnType<typeof createPlayer> | undefined;

    async function createPlayer() {
      const { loadDragonCinematic, cinematicDuration } = await import("./dragonCinematicMotion");
      return { draw: await loadDragonCinematic(santaHat ? SANTA_HAT : undefined), duration: cinematicDuration };
    }

    function getTarget() {
      const scene = wrapper.closest("[data-home-dragon-scene]");
      return scene ? findNextGamePanel(scene) : undefined;
    }

    function eligible() {
      return !disposed && !document.hidden && desktop.matches && !reducedMotion.matches;
    }

    function canStartInView(panel: HTMLElement | undefined) {
      if (!panel?.isConnected || !logo.complete || !logo.naturalWidth) return false;
      const logoBox = logo.getBoundingClientRect();
      const card = panel.getBoundingClientRect();
      return logoBox.width > 0 && logoBox.top >= 0 && card.top < window.innerHeight && card.bottom > 0;
    }

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      overlay?.remove();
      overlay = undefined;
      logo.style.removeProperty("opacity");
      santaHat?.style.removeProperty("opacity");
    }

    function schedule() {
      clearTimeout(timer);
      if (!eligible() || loading || overlay) return;
      const delay = nextStart - performance.now();
      if (delay > 0) {
        timer = window.setTimeout(schedule, delay);
      } else if (canStartInView(getTarget())) {
        void start();
      }
    }

    async function start() {
      loading = true;
      try {
        const player = await (assets ??= createPlayer());
        const target = getTarget();
        if (!eligible() || !target || !canStartInView(target)) return;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is unavailable");
        canvas.setAttribute("aria-hidden", "true");
        canvas.dataset.homeDragonCinematic = "active";
        canvas.className = "pointer-events-none fixed inset-0 z-30 h-full w-full";
        document.body.append(canvas);
        overlay = canvas;
        const started = performance.now();
        nextStart = started + (player.duration >= 30_000 ? 240_000 : HOMEPAGE_DRAGON_INTERVAL_MS);

        let elapsed = 0;
        let previous = started;
        const tick = (now: number) => {
          // The viewport check is only for starting. Scrolling must not cut off an active strike.
          if (!eligible() || !target.isConnected || elapsed >= player.duration || now - started > player.duration + 8_000) {
            stop();
            schedule();
            return;
          }
          try {
            const next = Math.min(elapsed + (now - previous), player.duration);
            if (player.draw(ctx, logo, target, next)) elapsed = next;
            if (santaHat) santaHat.style.opacity = logo.style.opacity;
            previous = now;
            frame = requestAnimationFrame(tick);
          } catch {
            assets = undefined;
            stop();
            schedule();
          }
        };

        frame = requestAnimationFrame(tick);
      } catch {
        assets = undefined;
        nextStart = performance.now() + HOMEPAGE_DRAGON_INTERVAL_MS;
      } finally {
        loading = false;
        schedule();
      }
    }

    function handleEligibility() {
      if (!eligible()) stop();
      schedule();
    }

    function checkViewport() {
      if (performance.now() >= nextStart) schedule();
    }

    const observer = new IntersectionObserver(schedule);
    observer.observe(wrapper);
    const target = getTarget();
    if (target) observer.observe(target);
    logo.addEventListener("load", schedule);
    window.addEventListener("scroll", checkViewport, { passive: true });
    window.addEventListener("resize", checkViewport);
    document.addEventListener("visibilitychange", handleEligibility);
    desktop.addEventListener("change", handleEligibility);
    reducedMotion.addEventListener("change", handleEligibility);
    schedule();

    return () => {
      disposed = true;
      stop();
      clearTimeout(timer);
      observer.disconnect();
      logo.removeEventListener("load", schedule);
      window.removeEventListener("scroll", checkViewport);
      window.removeEventListener("resize", checkViewport);
      document.removeEventListener("visibilitychange", handleEligibility);
      desktop.removeEventListener("change", handleEligibility);
      reducedMotion.removeEventListener("change", handleEligibility);
    };
  }, [isHomepage]);

  if (!isHomepage) return <LogoLightning {...props} />;

  const { src, alt, width, height, className, priority } = props;
  return (
    <div ref={container} className={`relative ${className ?? ""}`} style={{ width, height }}>
      <Image src={src} alt={alt} width={width} height={height} priority={priority} />
      <span
        aria-hidden="true"
        className={christmas.crestHat}
        data-home-santa-hat
        style={{ backgroundImage: `url(${SANTA_HAT})` }}
      />
    </div>
  );
}
