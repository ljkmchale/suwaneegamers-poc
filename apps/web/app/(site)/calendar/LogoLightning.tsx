"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import { cardBorder, findNextGamePanel } from "./cardLightning";

// Inner edges of each wing — the sides that face each other across the open
// gap above the dragon's back.  x stays in 0.27–0.34 / 0.64–0.72 range.
const LEFT_WING_TIPS: Array<[number, number]> = [
  [0.30, 0.11],
  [0.32, 0.17],
  [0.27, 0.14],
  [0.33, 0.21],
];
const RIGHT_WING_TIPS: Array<[number, number]> = [
  [0.68, 0.10],
  [0.66, 0.16],
  [0.71, 0.13],
  [0.64, 0.20],
];

const BOLT_COLORS = ["#60a5fa", "#8b5cf6", "#ec4899", "#f59e0b", "#ffffff"];

interface Point { x: number; y: number; }

interface LightningStrike {
  main: Point[];
  branches: Point[][];
  color: string;
  born: number;
  duration: number;
  lastJitter: number;
  a: Point;
  b: Point;
}

function rand(min: number, max: number) { return min + Math.random() * (max - min); }
function pick<T>(items: T[]): T { return items[Math.floor(Math.random() * items.length)]; }

function makeBoltPath(a: Point, b: Point, jag: number, bow: number): Point[] {
  const segments = 9 + Math.floor(Math.random() * 5);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny =  dx / len;
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = i / segments;
    const falloff = Math.sin(t * Math.PI);
    const offset = i === 0 || i === segments ? 0 : rand(-jag, jag) * falloff;
    return {
      x: a.x + dx * t + nx * offset,
      y: a.y + dy * t + ny * offset - bow * falloff,
    };
  });
}

function makeBranches(path: Point[], cw: number, ch: number): Point[][] {
  return Array.from({ length: 1 + Math.floor(Math.random() * 2) }, () => {
    const anchor = path[2 + Math.floor(Math.random() * Math.max(1, path.length - 4))];
    const end: Point = {
      x: anchor.x + rand(-0.06, 0.06) * cw,
      y: anchor.y - rand(0.01, 0.05) * ch,
    };
    return makeBoltPath(anchor, end, ch * 0.028, 0);
  });
}

function strokePath(ctx: CanvasRenderingContext2D, points: Point[]) {
  ctx.beginPath();
  points.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
  ctx.stroke();
}

function drawLightningStrike(ctx: CanvasRenderingContext2D, strike: LightningStrike, now: number): boolean {
  const age = (now - strike.born) / strike.duration;
  if (age >= 1) return false;

  if (now - strike.lastJitter > 55) {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    strike.main = makeBoltPath(strike.a, strike.b, h * 0.028, h * rand(0.005, 0.022));
    strike.branches = makeBranches(strike.main, w, h);
    strike.lastJitter = now;
  }

  const h = ctx.canvas.height;
  const fade = Math.pow(1 - age, 1.6) * rand(0.7, 1);
  const scale = h / 220;

  const mid = strike.main[Math.floor(strike.main.length / 2)];
  const fr = ctx.canvas.height * 0.22;
  const flash = ctx.createRadialGradient(mid.x, mid.y, 0, mid.x, mid.y, fr);
  flash.addColorStop(0, strike.color);
  flash.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha = fade * 0.22;
  ctx.fillStyle = flash;
  ctx.fillRect(mid.x - fr, mid.y - fr, fr * 2, fr * 2);

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const { path, ws, alpha } of [
    { path: strike.main, ws: 1, alpha: 1 },
    ...strike.branches.map((b) => ({ path: b, ws: 0.55, alpha: 0.6 })),
  ]) {
    ctx.shadowColor = strike.color;
    ctx.shadowBlur  = 14 * scale;
    ctx.strokeStyle = strike.color;
    ctx.globalAlpha = fade * 0.85 * alpha;
    ctx.lineWidth   = 4 * scale * ws;
    strokePath(ctx, path);

    ctx.shadowBlur  = 4 * scale;
    ctx.strokeStyle = "#ffffff";
    ctx.globalAlpha = Math.min(1, fade * 1.25) * alpha;
    ctx.lineWidth   = 1.4 * scale * ws;
    strokePath(ctx, path);
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur  = 0;
  return true;
}

export interface LogoLightningProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  priority?: boolean;
}

export function LogoLightning({ src, alt, width, height, className, priority }: LogoLightningProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef  = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas  = canvasRef.current;
    if (!wrapper || !canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let disposed = false;
    let frame    = 0;
    let currentStrike: LightningStrike | null = null;
    let lightningTimer: number;
    // A viewport overlay lets the current cross the header without being clipped
    // by the logo or its filtered ancestors. It never intercepts a click.
    const cascadeCanvas = document.createElement("canvas");
    cascadeCanvas.setAttribute("aria-hidden", "true");
    Object.assign(cascadeCanvas.style, {
      position: "fixed", inset: "0", width: "100%", height: "100%",
      pointerEvents: "none", zIndex: "40",
    });
    document.body.appendChild(cascadeCanvas);
    const cascadeCtx = cascadeCanvas.getContext("2d");
    let cascade: { target: HTMLElement; born: number | null; color: string; landing: number } | null = null;
    let strikesUntilCascade = pick([1, 2, 3]);
    const canCascade = () => window.innerWidth >= 768
      && Math.min(window.screen.width, window.screen.height) >= 600
      && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function drawCascade(now: number) {
      if (!cascadeCtx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (cascadeCanvas.width !== Math.round(w * dpr) || cascadeCanvas.height !== Math.round(h * dpr)) {
        cascadeCanvas.width = Math.round(w * dpr);
        cascadeCanvas.height = Math.round(h * dpr);
      }
      const c = cascadeCtx;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      if (!cascade || cascade.born === null) return;
      const age = now - cascade.born;
      const logo = wrapper!.getBoundingClientRect();
      const card = cascade.target.getBoundingClientRect();
      if (!canCascade() || age > 4050 || document.hidden || logo.bottom < 0 || card.top > h || !cascade.target.isConnected) {
        cascade = null;
        return;
      }
      const source = { x: logo.left + logo.width * .5, y: logo.top + logo.height * .15 };
      const { perimeter, pointAt: pointOnBorder } = cardBorder(card);
      const landing = cascade.landing * perimeter;
      const end = pointOnBorder(landing);
      c.lineCap = "round";
      c.lineJoin = "round";
      c.shadowColor = cascade.color;
      if (age >= 100 && age < 700) {
        const progress = Math.min(1, (age - 100) / 320);
        const path = makeBoltPath(source, end, 18, 0);
        const count = Math.max(2, Math.ceil(path.length * progress));
        c.globalAlpha = Math.min(1, (700 - age) / 200);
        c.shadowBlur = 10;
        c.strokeStyle = cascade.color;
        c.lineWidth = 1.7;
        strokePath(c, path.slice(0, count));
        c.strokeStyle = "#eef6ff";
        c.lineWidth = .7;
        strokePath(c, path.slice(0, count));
      }
      if (age >= 420) {
        const progress = Math.min(1, (age - 420) / 3300);
        const length = Math.min(55, perimeter * .06);
        const bolt = Array.from({ length: 16 }, (_, i) => {
          const fraction = i / 15;
          const distance = landing + progress * (perimeter + length) - length * (1 - fraction);
          const flicker = .4 + .6 * Math.abs(Math.sin(i * 3.7 + Math.floor(age / 75) * 2.4));
          const jag = (i % 2 === 0 ? 1 : -1) * Math.sin(fraction * Math.PI) * flicker * 6;
          return pointOnBorder(distance, jag);
        });
        c.globalAlpha = Math.min(1, (age - 420) / 125, (4050 - age) / 330);
        c.shadowBlur = 12;
        c.strokeStyle = cascade.color;
        c.lineWidth = 2.4;
        strokePath(c, bolt);
        c.shadowBlur = 4;
        c.strokeStyle = "#effaff";
        c.lineWidth = .9;
        strokePath(c, bolt);
      }
      c.globalAlpha = 1;
      c.shadowBlur = 0;
    }

    function fitCanvas() {
      const rect = wrapper!.getBoundingClientRect();
      const dpr  = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width  = Math.max(1, Math.round(rect.width  * dpr));
      canvas!.height = Math.max(1, Math.round(rect.height * dpr));
    }

    function loop(now: number) {
      frame = 0;
      if (disposed || !canvas || !ctx) return;
      // Give a strike its full lifetime even if the browser delayed its first frame.
      if (currentStrike && currentStrike.lastJitter === 0) {
        currentStrike.born = now;
        currentStrike.lastJitter = now;
        if (cascade?.born === null) cascade.born = now;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawCascade(now);

      if (currentStrike) {
        const alive = drawLightningStrike(ctx, currentStrike, now);
        if (!alive) currentStrike = null;
      }

      if (currentStrike !== null || cascade !== null) {
        frame = requestAnimationFrame(loop);
      }
    }

    function ensureLoop() {
      if (frame === 0 && !disposed) frame = requestAnimationFrame(loop);
    }

    function spawnLightning() {
      if (disposed || !canvas) return;
      lightningTimer = window.setTimeout(spawnLightning, rand(3500, 8000));
      if (document.hidden || ctx?.isContextLost()) return;
      fitCanvas();
      const w = canvas.width;
      const h = canvas.height;
      const left  = pick(LEFT_WING_TIPS);
      const right = pick(RIGHT_WING_TIPS);
      const a: Point = { x: left[0]  * w, y: left[1]  * h };
      const b: Point = { x: right[0] * w, y: right[1] * h };
      const main = makeBoltPath(a, b, h * 0.028, h * rand(0.005, 0.022));
      currentStrike = {
        main,
        branches:     makeBranches(main, w, h),
        color:        pick(BOLT_COLORS),
        born:         performance.now(),
        duration:     rand(380, 620),
        lastJitter:   0,
        a, b,
      };
      if (cascadeCtx && !cascade && canCascade()) {
        const target = findNextGamePanel(document);
        const logoRect = wrapper!.getBoundingClientRect();
        const targetRect = target?.getBoundingClientRect();
        const wingHeight = logoRect.top + logoRect.height * .15;
        if (target && targetRect && wingHeight >= 0 && targetRect.top < window.innerHeight && targetRect.top > logoRect.bottom) {
          strikesUntilCascade -= 1;
          if (strikesUntilCascade <= 0) {
            cascade = { target, born: null, color: currentStrike.color, landing: Math.random() };
            strikesUntilCascade = pick([2, 3, 4]);
          }
        }
      }
      ensureLoop();
    }

    lightningTimer = window.setTimeout(spawnLightning, rand(2000, 5000));

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      clearTimeout(lightningTimer);
      cascadeCanvas.remove();
    };
  }, []);

  return (
    <div ref={wrapperRef} className={`relative ${className ?? ""}`} style={{ width, height }}>
      <Image src={src} alt={alt} width={width} height={height} priority={priority} />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ mixBlendMode: "screen" }}
      />
    </div>
  );
}
