"use client";

import { useEffect, useRef } from "react";
import styles from "./warcraft.module.css";

type Point = { x: number; y: number };

function boltPoints(start: Point, end: Point, segments: number, spread: number): Point[] {
  return Array.from({ length: segments + 1 }, (_, index) => {
    const progress = index / segments;
    return {
      x: start.x + (end.x - start.x) * progress + (Math.random() - .5) * spread * Math.sin(progress * Math.PI),
      y: start.y + (end.y - start.y) * progress,
    };
  });
}

function stroke(ctx: CanvasRenderingContext2D, points: Point[], color: string, width: number) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

export function ShamanLevelStrike({ level }: { level: string }) {
  const levelRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const levelLabel = levelRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!levelLabel || !canvas || !ctx) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let timer = 0;
    let origin = Math.random();

    function schedule(delay: number) {
      timer = window.setTimeout(strike, delay);
    }

    function strike() {
      const bounds = canvas!.getBoundingClientRect();
      const target = levelLabel!.getBoundingClientRect();
      if (reducedMotion.matches || document.hidden || canvas!.closest("[data-roster-fight-pending], [data-roster-fighting]")
        || bounds.top >= window.innerHeight || target.bottom <= 0 || !bounds.width) {
        schedule(1200);
        return;
      }
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.ceil(bounds.width * scale);
      canvas!.height = Math.ceil(bounds.height * scale);
      const end = { x: target.left - bounds.left + target.width / 2, y: target.top - bounds.top + target.height / 2 };
      origin = (origin + .28 + Math.random() * .35) % 1;
      const start = { x: bounds.width * (.14 + origin * .72), y: 2 };
      const fuse = { x: Math.max(14, end.x - 7), y: end.y - 45 };
      const trunk = boltPoints(start, fuse, 32, Math.min(52, bounds.width * .28));
      const feeder = boltPoints({ x: bounds.width * (.9 - origin * .78), y: 2 }, fuse, 30, Math.min(40, bounds.width * .21));
      const branches = [6, 11, 16, 20].map((node, index) => {
        const base = trunk[node];
        return boltPoints(base, {
          x: Math.min(bounds.width - 2, Math.max(2, base.x + (index % 2 ? -1 : 1) * (24 + Math.random() * 39))),
          y: base.y + 19 + Math.random() * 34,
        }, 8, 27);
      });
      const began = performance.now();
      canvas!.setAttribute("data-level-striking", "");
      const draw = (now: number) => {
        ctx!.setTransform(scale, 0, 0, scale, 0, 0);
        ctx!.clearRect(0, 0, bounds.width, bounds.height);
        if (reducedMotion.matches || document.hidden) {
          canvas!.removeAttribute("data-level-striking");
          schedule(1200);
          return;
        }
        const elapsed = now - began;
        if (elapsed < 275) {
          const tip = Math.max(2, Math.min(trunk.length, Math.ceil(elapsed / 140 * trunk.length)));
          const visible = trunk.slice(0, tip);
          ctx!.globalAlpha = elapsed < 145 ? 1 : (275 - elapsed) / 130;
          ctx!.shadowBlur = 11;
          ctx!.shadowColor = "#c699ff";
          stroke(ctx!, visible, "#a560ef80", 3.3);
          stroke(ctx!, visible, "#faf1ff", 1.15);
          stroke(ctx!, feeder.slice(0, tip), "#d8c2f9b0", .75);
          branches.forEach((branch, index) => {
            if (tip > [6, 11, 16, 20][index]) stroke(ctx!, branch, "#dfcaff96", .6);
          });
        }
        if (elapsed >= 120 && elapsed < 660) {
          const travel = Math.min(1, (elapsed - 120) / 220);
          const x = fuse.x + (end.x - fuse.x) * travel;
          const y = fuse.y + (end.y - fuse.y) * travel;
          const radius = 5 + travel * 3 + Math.max(0, Math.sin((elapsed - 340) / 320 * Math.PI)) * 3;
          const glow = ctx!.createRadialGradient(x, y, 0, x, y, radius * 1.8);
          glow.addColorStop(0, "#fffaff");
          glow.addColorStop(.24, "#eedafff4");
          glow.addColorStop(.52, "#b068ec95");
          glow.addColorStop(1, "#7a35cf00");
          ctx!.globalAlpha = elapsed < 340 ? travel : (660 - elapsed) / 320;
          ctx!.shadowBlur = 0;
          ctx!.fillStyle = glow;
          ctx!.fillRect(x - radius * 1.8, y - radius * 1.8, radius * 3.6, radius * 3.6);
          for (let spark = 0; spark < 5; spark++) {
            const angle = spark * Math.PI * .4 + elapsed / 85;
            const point = { x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius };
            stroke(ctx!, boltPoints({ x, y }, point, 3, 6), "#f5e9ff", .7);
          }
        }
        ctx!.globalAlpha = 1;
        if (elapsed < 660) frame = requestAnimationFrame(draw);
        else {
          canvas!.removeAttribute("data-level-striking");
          schedule(12500);
        }
      };
      frame = requestAnimationFrame(draw);
    }
    schedule(2300);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      canvas.removeAttribute("data-level-striking");
    };
  }, [level]);

  return <>
    <span ref={levelRef} className={styles.shamanStrikeTarget}>{level}</span>
    <canvas ref={canvasRef} className={styles.shamanStrike} aria-hidden="true" />
  </>;
}
