import { cardBorder } from "./cardLightning";

// The 3D plates, jaw marks and effects are from the standalone Dragon Lightning study.
const root = "/media/images/home-dragon-cinematic";
const flightRoot = root + "/smooth-wing-roots";

export const cinematicDuration = 30_000;

const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const mix = (a, b, u) => a + (b - a) * u;
function ease(a, b, t) {
  const u = clamp((t - a) / (b - a));
  return u * u * (3 - 2 * u);
}
const envelope = (a, b, c, d, t) => ease(a, b, t) * (1 - ease(c, d, t));
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const strikes = [
  { time: 8, seconds: .37, x: .29, seed: 26 },
  { time: 15.5, seconds: .41, x: .72, seed: 135 },
  { time: 23, seconds: .46, x: .50, seed: 67 },
];
const BORDER_FLASH_SECONDS = 1.3;
const CAMERA_SCALE = 14.90 / 13.05;
const ATLAS_LOOKAHEAD = 3;

const flight = [
  // Choreography time, horizontal offset in crest widths, top offset, and size.
  [0.00, 0, 0, 1],
  [0.82, 0, 2, 1],
  [1.28, .14, -7, 1.09],
  [1.61, .44, -28, 1.26],
  [1.95, .85, -50, 1.45],
  [2.26, 1.09, -46, 1.50],
  [2.51, 1.16, -25, 1.44],
  [2.83, 1.09, -11, 1.39],
  [3.12, .81, -27, 1.33],
  [3.31, .36, -57, 1.27],
  [3.56, -.49, -63, 1.22],
  [3.92, -1.28, -27, 1.43],
  [4.22, -1.35, -13, 1.45],
  [4.55, -1.17, -35, 1.40],
  [4.84, -.65, -69, 1.29],
  [5.13, -.03, -76, 1.32],
  [5.36, .14, -54, 1.43],
  [5.53, .17, -22, 1.53],
  [5.84, .21, 17, 1.59],
  [6.16, .68, 1, 1.51],
  [6.47, .89, -38, 1.42],
  [6.77, .62, -53, 1.33],
  [7.04, .35, -39, 1.20],
  [7.40, .09, -5, 1.07],
  [7.92, 0, 0, 1],
  [8.40, 0, 0, 1],
];

function pathValue(index, t, axis) {
  const from = flight[index - 1];
  const to = flight[index];
  const before = flight[Math.max(0, index - 2)];
  const after = flight[Math.min(flight.length - 1, index + 1)];
  const seconds = to[0] - from[0];
  const progress = clamp((t - from[0]) / seconds);
  const delta = to[axis] - from[axis];
  const startSlope = (from[axis] - before[axis]) * delta > 0
    ? (to[axis] - before[axis]) / (to[0] - before[0]) * seconds : 0;
  const endSlope = (after[axis] - to[axis]) * delta > 0
    ? (after[axis] - from[axis]) / (after[0] - from[0]) * seconds : 0;
  const eased = progress * progress * (3 - 2 * progress);
  const value = mix(from[axis], to[axis], eased)
    + progress * (1 - progress) ** 2 * startSlope
    - progress ** 2 * (1 - progress) * endSlope;
  return clamp(value, Math.min(from[axis], to[axis]), Math.max(from[axis], to[axis]));
}

function poseAt(t, elapsed, heave, layout) {
  const index = Math.max(1, flight.findIndex((keyframe) => keyframe[0] >= t));
  const [offset, lift, scale] = [1, 2, 3].map((axis) => pathValue(index, t, axis));
  const { x, y, w, h } = layout.crest;
  const flex = envelope(.78, 1.75, 7.28, 7.87, t);
  const size = h * scale;
  const recoil = strikes.reduce((sum, strike) =>
    sum + envelope(strike.time, strike.time + .085, strike.time + .11, strike.time + .31, elapsed), 0);
  const lateralSpeed = pathValue(index, t + .02, 1) - pathValue(index, t - .02, 1);
  const surge = w * flex * Math.max(0, heave) * .38 * Math.tanh(lateralSpeed * 24);
  const center = clamp(x + w / 2 + offset * w + surge + 11 * recoil, size * .42, layout.width - size * .44);
  return {
    center, top: Math.max(layout.pageTop + 6, y + lift - 7 * recoil - h * flex * heave), size, flex,
  };
}

function choreographyTime(timeline, time) {
  const next = timeline.findIndex(([seconds]) => seconds >= time);
  if (next < 0) return timeline.at(-1)[1];
  if (next === 0) return timeline[0][1];
  const [start, actionStart] = timeline[next - 1];
  const [end, actionEnd] = timeline[next];
  return mix(actionStart, actionEnd, (time - start) / (end - start));
}

function glow(ctx, x, y, radiusX, radiusY, color, opacity) {
  if (opacity <= .003) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(radiusX, radiusY);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  gradient.addColorStop(0, color);
  gradient.addColorStop(.25, color.replace("1)", ".38)"));
  gradient.addColorStop(1, "transparent");
  ctx.globalAlpha = clamp(opacity);
  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function filament(a, b, amplitude, depth, rng) {
  let points = [a, b];
  for (let level = 0; level < depth; ++level) {
    const refined = [points[0]];
    for (let i = 1; i < points.length; ++i) {
      const p = points[i - 1];
      const q = points[i];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const amount = (rng() - .5) * 2 * Math.min(amplitude * .56 ** level, Math.hypot(dx, dy) * .53);
      const length = Math.hypot(dx, dy) || 1;
      refined.push({ x: (p.x + q.x) / 2 - dy / length * amount, y: (p.y + q.y) / 2 + dx / length * amount }, q);
    }
    points = refined;
  }
  return points;
}

function stroke(ctx, points, width, color, alpha, progress = 1) {
  if (alpha <= .003 || progress <= 0) return;
  ctx.globalAlpha = clamp(alpha);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  const last = (points.length - 1) * Math.min(progress, 1);
  for (let i = 1; i <= last; ++i) ctx.lineTo(points[i].x, points[i].y);
  const end = Math.floor(last);
  if (end < points.length - 1) {
    ctx.lineTo(mix(points[end].x, points[end + 1].x, last - end), mix(points[end].y, points[end + 1].y, last - end));
  }
  ctx.stroke();
}

function strokeLightning(fx, path, alpha, progress = 1) {
  stroke(fx, path, 12, "#5e69ec", alpha * .11, progress);
  stroke(fx, path, 6, "#5c88ff", alpha * .27, progress);
  stroke(fx, path, 3.1, "#8cb4ff", alpha * .64, progress);
  stroke(fx, path, 1.5, "#edf8ff", alpha, progress);
}

function strokeBranch(fx, path, alpha, width, progress = 1) {
  stroke(fx, path, 2.1, "#7b9bff", alpha * .21, progress);
  stroke(fx, path, width, "#c2d4ff", alpha * .72, progress);
}

function leader(fx, mouth, target, strike, age, energy) {
  const rng = random(strike.seed + Math.floor(Math.max(0, age - .095) / .092) * 19);
  const length = Math.hypot(target.x - mouth.x, target.y - mouth.y);
  const path = filament(mouth, target, clamp(length * .113, 13, 47), 6, rng);
  const progress = ease(0, .085, age);
  const alpha = energy * (.83 + rng() * .17);
  for (let i = 0; i < 12; ++i) {
    const index = 5 + Math.floor(rng() * 55);
    const root = path[index];
    const side = rng() > .5 ? 1 : -1;
    const branchLength = (10 + rng() * 51) * Math.min(1, length / 190);
    const end = { x: root.x + side * branchLength, y: root.y + (rng() - .22) * branchLength };
    const branch = filament(root, end, 8, 4, rng);
    const visible = clamp((progress - index / 64) * 7);
    strokeBranch(fx, branch, alpha, .65 + rng() * .40, visible);
  }
  strokeLightning(fx, path, alpha, progress);
}

function drawSparks(fx, target, strike, age) {
  const rng = random(strike.seed * 137);
  for (let i = 0; i < 32; ++i) {
    const t = age - rng() * .096;
    const life = .26 + rng() * .42;
    const vx = (rng() - .5) * 260;
    const vy = -24 - rng() * 155;
    const size = .42 + rng() * 1.16;
    if (t < 0 || t > life) continue;
    const a = (1 - t / life) ** 1.55;
    const point = (dt) => ({ x: target.x + vx * dt, y: target.y + vy * dt + 217 * dt * dt });
    stroke(fx, [point(Math.max(0, t - .031)), point(t)], size, i % 5 === 0 ? "#ffbe83" : "#d5e5ff", a * .86);
  }
}

function drawBorderLightning(fx, border, landing, age, seed) {
  if (age < 0 || age >= BORDER_FLASH_SECONDS) return;
  const { perimeter, pointAt } = border;
  const count = Math.max(32, Math.ceil(perimeter / 6));
  const rng = random(seed + Math.floor(age / .085) * 131);
  const alpha = (1 - ease(.10, BORDER_FLASH_SECONDS, age)) * (.85 + rng() * .15);

  // Broad bends carry the channel around the rim. Finer displacement breaks up the edge.
  const anchors = Array.from({ length: Math.max(8, Math.ceil(perimeter / 34)) }, () => (rng() - .5) * 10);
  const distances = Array.from({ length: count }, (_, index) =>
    landing + perimeter * (index + (index === 0 ? 0 : (rng() - .5) * .65)) / count);
  const path = distances.map((distance, index) => {
    if (index === 0) return pointAt(distance);
    const sample = index * anchors.length / count;
    const anchor = Math.floor(sample);
    const bend = mix(anchors[anchor], anchors[(anchor + 1) % anchors.length], sample - anchor);
    return pointAt(distance, bend + (rng() - .5) * 4);
  });
  path.push(path[0]);

  const branchCount = Math.min(16, Math.max(6, Math.floor(perimeter / 145)));
  const branchAlpha = alpha * (1 - ease(.26, 1.16, age));
  for (let i = 0; i < branchCount; i++) {
    const index = Math.floor((i + .15 + rng() * .7) * count / branchCount);
    const distance = distances[index];
    const root = path[index];
    const side = rng() < .78 ? 1 : -1;
    const reach = side * (side > 0 ? 16 + rng() * 18 : 8 + rng() * 8);
    const run = (rng() < .5 ? -1 : 1) * (11 + rng() * 24);
    const end = pointAt(distance + run, reach);
    const branch = filament(root, end, 7, 3, rng);
    strokeBranch(fx, branch, branchAlpha, .55 + rng() * .35);
    if (i % 3 === 0) {
      const fork = filament(branch[4], pointAt(distance + run * 1.35, reach * .66), 3.5, 2, rng);
      strokeBranch(fx, fork, branchAlpha * .62, .52);
    }
  }

  strokeLightning(fx, path, alpha);
}

function drawTinselImpact(fx, strip, target, age, seed) {
  if (age < 0 || age >= BORDER_FLASH_SECONDS) return;
  const depth = strip.height + 26;
  const reach = Math.max(target.x - strip.left, strip.right - target.x);
  fx.save();
  fx.beginPath();
  fx.rect(strip.left, strip.top, strip.width, depth);
  fx.clip();

  glow(fx, target.x, target.y, 22, 12, "rgba(215,232,255,1)", envelope(0, .025, .08, .27, age));
  const rng = random(seed * 67);
  const count = Math.max(8, Math.ceil(strip.width / 14));
  for (let i = 0; i < count; i++) {
    const x = strip.left + (i + .14 + rng() * .72) * strip.width / count;
    const y = strip.top + 2 + rng() * 7;
    const length = 13 + rng() * 28;
    const drift = (rng() - .5) * 4;
    const delay = Math.abs(x - target.x) / reach * .22 + rng() * .06;
    const phase = rng();
    const intensity = envelope(delay, delay + .07, delay + .30, BORDER_FLASH_SECONDS, age);
    if (intensity <= .003) continue;

    const tip = { x: x + drift, y: y + length * ease(delay, delay + .17, age) };
    const path = [{ x, y }, tip];
    const gradient = fx.createLinearGradient(x, y, tip.x, tip.y);
    gradient.addColorStop(0, "rgba(161,185,255,.10)");
    gradient.addColorStop(.19, "rgba(185,207,255,.72)");
    gradient.addColorStop(.68, "rgba(140,173,255,.42)");
    gradient.addColorStop(1, "rgba(111,134,255,.05)");
    stroke(fx, path, 4, "#718bff", intensity * .12);
    stroke(fx, path, 1, gradient, intensity);
    glow(fx, x, y, 5, 4, "rgba(149,177,255,1)", intensity * .51);

    const travel = ((age - delay) * 1.85 + phase) % 1;
    const pearlX = mix(x, tip.x, travel);
    const pearlY = mix(y, tip.y, travel);
    const twinkle = intensity * (.45 + .55 * Math.sin(Math.PI * travel));
    glow(fx, pearlX, pearlY, 4.6, 5.6, "rgba(153,191,255,1)", twinkle);
    stroke(fx, [{ x: pearlX, y: pearlY }, { x: pearlX, y: pearlY + .8 }],
      1.7 + phase * 1.4, "#e5f3ff", twinkle);
  }
  fx.restore();
}

function drawWake(wake, layout, t, arrival, pose) {
  const { x, y, w, h } = layout.crest;
  const strength = envelope(.72, 1.38, 1.8, 2.85, t) * .81 + envelope(6.77, 7.38, 7.55, 8.26, t) * .59;
  wake.globalCompositeOperation = "lighter";
  glow(wake, x + w / 2, y + h * .46, w * .72, h * .55, "rgba(134,86,208,1)", strength * .26);
  glow(wake, x + w / 2, y + h * .41, w * .24, h * .27, "rgba(255,150,91,1)", arrival * .43);
  glow(wake, pose.center, pose.top + pose.size * .44, pose.size * .39, pose.size * .44, "rgba(96,111,191,1)", pose.flex * .10);
  const mist = random(39281);
  for (let i = 0; i < 15; ++i) {
    const start = .84 + mist() * .67;
    const origin = mist() - .5;
    const drag = .62 + mist() * 1.28;
    const age = t - start;
    const plume = envelope(0, .22, .43, 1.48, age) * drag;
    glow(wake, x + w * (.50 + origin * .56) - 43 * age * drag, y + h * .41 - 29 * age,
      38 + Math.max(0, age) * 28, 12 + Math.max(0, age) * 10, "rgba(126,114,181,1)", plume * .044);
  }
  const rng = random(36782);
  for (let i = 0; i < 48; ++i) {
    const start = (i % 2 ? .75 : 7.02) + rng() * .55;
    const life = .57 + rng() * .95;
    const dx = (rng() - .5) * 148;
    const dy = -25 - rng() * 96;
    const base = rng() - .5;
    const size = .5 + rng() * 1.15;
    const age = t - start;
    if (age <= 0 || age >= life) continue;
    const px = x + w * (.5 + base * .53) + dx * age;
    const py = y + h * (.38 + Math.abs(base) * .17) + dy * age + 23 * age ** 2;
    const alpha = envelope(0, .11, .21, life, age);
    glow(wake, px, py, 4.2 * size, 3.3 * size, "rgba(255,137,68,1)", alpha * .41);
    wake.globalAlpha = alpha;
    wake.fillStyle = "#ffca89";
    wake.fillRect(px, py, size, size);
  }
  wake.globalAlpha = 1;
}

/** @param {string} url */
async function loadImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function loadFlightHat(frameCount) {
  const folder = root + "/christmas-flight-v2";
  const response = await fetch(folder + "/frames.json");
  if (!response.ok) throw new Error("Unable to load the fitted hat manifest");
  // Origins are in original flight pixels. Each tile uses the matching Blender skull pose.
  const { tile, columns, origins } = await response.json();
  if (origins.length !== frameCount) throw new Error("Hat frames do not match the flight");
  const capacity = columns ** 2;
  const atlases = await Promise.all(Array.from({ length: Math.ceil(frameCount / capacity) },
    (_, index) => loadImage(folder + "/" + index + ".webp")));
  return (ctx, index, x, y, scale) => {
    const offset = index % capacity;
    const [left, top] = origins[index];
    ctx.drawImage(atlases[Math.floor(index / capacity)],
      offset % columns * tile, Math.floor(offset / columns) * tile, tile, tile,
      x + left * scale, y + top * scale, tile * scale, tile * scale);
  };
}

export async function loadDragonCinematic(hatUrl = "") {
  const response = await fetch(flightRoot + "/frames.json");
  if (!response.ok) throw new Error("Unable to load the dragon flight manifest");
  const {size, tile, columns, capacity, first, fps, mouth, bounds, timeline, heave} = await response.json();
  const [shield, illustration, hat, drawFlightHat] = await Promise.all([
    loadImage(root + "/shield.webp"),
    loadImage(root + "/illustration.webp"),
    hatUrl ? loadImage(hatUrl).catch(() => null) : null,
    hatUrl ? loadFlightHat(mouth.length).catch(() => null) : null,
  ]);
  const atlasCount = Math.ceil(mouth.length / capacity);
  const atlases = new Map();
  const loading = new Set();
  const failed = new Set();
  const atlasUrl = (index) => flightRoot + "/" + String(index).padStart(2, "0") + ".webp";
  const initial = await Promise.all([loadImage(atlasUrl(0)), loadImage(atlasUrl(1))]);
  initial.forEach((image, index) => atlases.set(index, image));

  function prepareAtlas(current) {
    for (const index of atlases.keys()) {
      if (index >= initial.length && (index < current - 1 || index > current + ATLAS_LOOKAHEAD)) {
        atlases.delete(index);
      }
    }
    for (let index = current; index < atlasCount && index <= current + ATLAS_LOOKAHEAD; index++) {
      if (atlases.has(index) || loading.has(index) || failed.has(index)) continue;
      loading.add(index);
      loadImage(atlasUrl(index)).then(
        (image) => atlases.set(index, image),
        () => failed.add(index),
      ).finally(() => loading.delete(index));
    }
    if (failed.has(current)) throw new Error("Unable to load a dragon flight atlas");
    return atlases.get(current);
  }

  /** @param {CanvasRenderingContext2D} fx @param {HTMLImageElement} logo @param {HTMLElement} panel @param {number} elapsed */
  return (fx, logo, panel, elapsed) => {
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    const time = clamp(elapsed / 1000, 0, cinematicDuration / 1000);
    const action = choreographyTime(timeline, time);
    const reveal = envelope(1.11, 1.28, 7.38, 7.55, action);
    const frame = clamp(time * fps - first, 0, mouth.length - 1);
    const index = Math.round(frame);
    const lower = Math.floor(frame);
    const lift = mix(heave[lower], heave[Math.ceil(frame)], frame - lower);
    const plate = prepareAtlas(Math.floor(index / capacity));
    if (reveal > 0 && !plate) return false;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const canvas = fx.canvas;
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx.clearRect(0, 0, width, height);

    const box = logo.getBoundingClientRect();
    const x = box.left;
    const y = box.top;
    const w = box.width;
    const h = box.height;
    const layout = {width, pageTop: -window.scrollY, crest: {x, y, w, h}};
    const split = envelope(.80, 1.10, 7.58, 7.98, action);
    const arrival = envelope(.93, 1.21, 1.34, 1.63, action) + envelope(7.10, 7.46, 7.56, 7.94, action);
    const pose = poseAt(action, time, lift, layout);
    const artLift = envelope(.99, 1.40, 7.31, 7.92, action);
    const artX = x + artLift * w * .13;
    const artY = y - artLift * 11;
    const artScale = 1 + artLift * .12;
    logo.style.opacity = String(1 - split);

    fx.globalCompositeOperation = "source-over";
    fx.globalAlpha = clamp(split * 1.13);
    if (split > 0) fx.drawImage(shield, x, y, w, h);
    fx.globalAlpha = 1;
    if (split > 0) drawWake(fx, layout, action, arrival, pose);

    const [left, top, right, bottom] = bounds[index];
    const takesOff = envelope(1.37, 1.94, 7.10, 7.67, action);
    const flySize = pose.size * mix(1.29, 1.42, takesOff) * CAMERA_SCALE;
    const flyX = clamp(pose.center - flySize / 2, 5 - left * flySize, width - 5 - right * flySize);
    const flyY = Math.max(layout.pageTop + 5 - top * flySize, pose.top - pose.size * mix(.065, .15, takesOff));
    const edge = mix(Math.min(artX, flyX + left * flySize) - 8,
      Math.max(artX + w * artScale, flyX + right * flySize) + 8, reveal);
    const origin = {x: flyX + mouth[index][0] * flySize, y: flyY + mouth[index][1] * flySize};
    fx.globalCompositeOperation = "source-over";
    if (split > 0 && reveal < 1) {
      fx.save();
      if (reveal > 0) {
        fx.beginPath();
        fx.rect(edge, 0, width, height);
        fx.clip();
      }
      fx.globalAlpha = split;
      fx.filter = "brightness(" + (1 + arrival * .72) + ")";
      fx.drawImage(illustration, artX, artY, w * artScale, h * artScale);
      if (hat) {
        const hatWidth = w * artScale * .125;
        const hatHeight = h * artScale * .083;
        fx.translate(artX + w * artScale * .577, artY + h * artScale * .345);
        fx.rotate(-31 * Math.PI / 180);
        fx.drawImage(hat, -hatWidth * .6, -hatHeight * .92, hatWidth, hatHeight);
      }
      fx.restore();
    }
    if (reveal > 0 && plate) {
      fx.save();
      if (reveal < 1) {
        fx.beginPath();
        fx.rect(0, 0, edge, height);
        fx.clip();
      }
      const offset = index % capacity;
      fx.drawImage(plate, offset % columns * tile + 1,
        Math.floor(offset / columns) * tile + 1, size, size, flyX, flyY, flySize, flySize);
      drawFlightHat?.(fx, index, flyX, flyY, flySize / size);
      fx.restore();
    }

    fx.globalCompositeOperation = "lighter";
    if (reveal > 0 && reveal < 1) {
      const handoff = Math.sin(Math.PI * reveal);
      glow(fx, edge, flyY + flySize * mix(top, bottom, .51), 19, (bottom - top) * flySize * .46,
        "rgba(255,197,136,1)", handoff * .48);
      glow(fx, origin.x, origin.y + h * .13, w * .46, h * .40, "rgba(255,174,123,1)", handoff * .32);
    }
    for (const strike of strikes) {
      const age = time - strike.time;
      if (age < -.36 || age > BORDER_FLASH_SECONDS + .085) continue;
      const rect = panel.getBoundingClientRect();
      const tinsel = panel.querySelector("[data-home-tinsel]")?.getBoundingClientRect();
      const strip = tinsel?.height && tinsel.width ? tinsel : null;
      const border = cardBorder(rect);
      const landing = border.topDistance(strike.x);
      const target = strip
        ? { x: strip.left + strip.width * strike.x, y: strip.top + strip.height * .31 }
        : border.pointAt(landing);
      const charge = envelope(-.36, -.047, -.034, .14, age) * .61;
      const energy = envelope(0, .078, .155, strike.seconds, age);
      glow(fx, origin.x, origin.y, 32, 26, "rgba(124,165,255,1)", charge * .65);
      glow(fx, origin.x, origin.y, 9, 7, "rgba(206,227,255,1)", charge * .87);
      if (energy > 0) leader(fx, origin, target, strike, age, energy);
      const impactAge = age - .085;
      if (strip) {
        drawTinselImpact(fx, strip, target, impactAge, strike.seed);
        continue;
      }
      if (impactAge > 0 && impactAge < .85) {
        const contact = envelope(0, .028, .22, .64, impactAge) * Math.exp(-impactAge * 6.4);
        const afterglow = envelope(0, .08, .18, .83, impactAge);
        fx.save();
        fx.beginPath();
        fx.roundRect(rect.left, rect.top, rect.width, rect.height, 8);
        fx.clip();
        glow(fx, target.x, target.y, Math.min(rect.width * .32, 320), 112,
          "rgba(110,142,255,1)", contact * .59 + afterglow * .22);
        fx.restore();
        glow(fx, target.x, target.y, 31, 15, "rgba(138,175,255,1)", contact * .82);
        glow(fx, target.x, target.y, 10, 6, "rgba(226,246,255,1)", contact);
        drawSparks(fx, target, strike, impactAge);
      }
      drawBorderLightning(fx, border, landing, impactAge, strike.seed);
    }
    fx.globalAlpha = 1;
    return true;
  };
}
