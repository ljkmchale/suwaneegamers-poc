import { afterEach, describe, expect, it, vi } from "vitest";
import { cinematicDuration, loadDragonCinematic } from "@/app/(site)/calendar/dragonCinematicMotion";

type Point = [number, number];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("30-second homepage dragon choreography", () => {
  it("routes all three impacts to the visible tinsel or regular panel outline", async () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
    vi.stubGlobal("Image", class {
      decode = async () => {};
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        size: 448, columns: 4, capacity: 16, tile: 450, first: 47, fps: 24,
        heave: Array.from({ length: 653 }, () => .035),
        mouth: Array.from({ length: 653 }, () => [.46, .50]),
        bounds: Array.from({ length: 653 }, () => [.12, .12, .86, .86]),
        timeline: [[0,0],[2.3,1.28],[8,2.77],[15.5,4.17],[23,5.59],[29.1,7.55],[30,8.4]],
      }),
    })));

    const draw = await loadDragonCinematic();
    const logo = document.createElement("img");
    const panel = document.createElement("article");
    let scrollOffset = 0;
    vi.spyOn(window, "scrollY", "get").mockImplementation(() => scrollOffset);
    vi.spyOn(logo, "getBoundingClientRect").mockImplementation(() => new DOMRect(610, 144 - scrollOffset, 220, 220));
    vi.spyOn(panel, "getBoundingClientRect").mockImplementation(() => new DOMRect(24, 796 - scrollOffset, 1386, 99));

    let path: Point[] = [];
    let core: Point[] | undefined;
    let border: Point[] | undefined;
    let branches: Point[] = [];
    let clips: number[][] = [];
    let panelGlows = 0;
    let tinselSparks: Point[] = [];
    let tinselFlares: Point[][] = [];
    const noop = () => {};
    const canvas = {
      canvas: { width: 0, height: 0 },
      setTransform: noop, clearRect: noop, save: noop, restore: noop, translate: noop,
      scale: noop, clip: noop, drawImage: noop,
      fillStyle: "" as string | object,
      fillRect(x: number, y: number, width: number, height: number) {
        if (this.fillStyle === "#f1f7ff") tinselSparks.push([x + width / 2, y + height / 2]);
      },
      rect: (...rect: number[]) => { clips.push(rect); },
      roundRect: () => { panelGlows++; },
      createRadialGradient: () => ({ addColorStop: noop }),
      beginPath: () => { path = []; },
      moveTo: (x: number, y: number) => { path.push([x, y]); },
      lineTo: (x: number, y: number) => { path.push([x, y]); },
      strokeStyle: "",
      stroke() {
        if (this.strokeStyle === "#e3efff") tinselFlares.push(path);
        if (this.strokeStyle === "#c2d4ff") branches.push(path[0]);
        if (this.strokeStyle !== "#edf8ff") return;
        const [firstX, firstY] = path[0];
        const [lastX, lastY] = path.at(-1)!;
        if (path.length > 2 && firstX === lastX && firstY === lastY) border = path;
        else core = path;
      },
    };

    async function drawAt(seconds: number) {
      const context = canvas as unknown as CanvasRenderingContext2D;
      if (!draw(context, logo, panel, seconds * 1000)) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        expect(draw(context, logo, panel, seconds * 1000)).toBe(true);
      }
    }

    const shots = [];
    for (const start of [8, 15.5, 23]) {
      scrollOffset = 0;
      core = undefined;
      border = undefined;
      await drawAt(start + .07);
      expect(border).toBeUndefined();
      branches = [];
      await drawAt(start + .11);
      expect(core).toBeDefined();
      shots.push({ origin: core![0], target: core!.at(-1)! });

      const outline = border as Point[] | undefined;
      expect(outline).toBeDefined();
      expect(outline!.some(([x]) => Math.abs(x - 25) < 5)).toBe(true);
      expect(outline!.some(([x]) => Math.abs(x - 1409) < 5)).toBe(true);
      expect(outline!.some(([, y]) => Math.abs(y - 797) < 5)).toBe(true);
      expect(outline!.some(([, y]) => Math.abs(y - 894) < 5)).toBe(true);
      expect(outline!.at(-1)).toEqual(outline![0]);
      const attachedBranches = branches.filter(([x, y]) =>
        outline!.some(([edgeX, edgeY]) => x === edgeX && y === edgeY),
      );
      expect(attachedBranches.length).toBeGreaterThan(5);

      // At the same animation frame, scroll the crest off-screen. The entire strike follows the document.
      const bolt = core!;
      scrollOffset = 540;
      await drawAt(start + .11);
      expect(core![0][0]).toBeCloseTo(bolt[0][0]);
      expect(core![0][1]).toBeCloseTo(bolt[0][1] - scrollOffset);
      expect(core!.at(-1)![1]).toBeCloseTo(bolt.at(-1)![1] - scrollOffset);
      expect(border!.some(([, y]) => Math.abs(y - (894 - scrollOffset)) < 5)).toBe(true);

      border = undefined;
      await drawAt(start + 1.4);
      expect(border).toBeUndefined();
    }

    expect(shots[0].origin[0] - shots[0].target[0]).toBeGreaterThan(350);
    expect(shots[1].target[0] - shots[1].origin[0]).toBeGreaterThan(350);
    expect(Math.abs(shots[2].origin[0] - shots[2].target[0])).toBeLessThan(130);
    expect(shots.every(({ target }) => target[1] === 797)).toBe(true);
    await drawAt(cinematicDuration / 1000);
    expect(logo.style.opacity).toBe("1");

    const tinsel = document.createElement("span");
    tinsel.dataset.homeTinsel = "";
    panel.append(tinsel);
    const rect = vi.spyOn(tinsel, "getBoundingClientRect");
    for (const start of [8, 15.5, 23]) {
      const top = 797 - scrollOffset;
      rect.mockReturnValue(new DOMRect(25, top, 1384, 30));
      clips = [];
      panelGlows = 0;
      border = undefined;
      tinselSparks = [];
      tinselFlares = [];
      await drawAt(start + .19);
      expect(core!.at(-1)![1]).toBeCloseTo(top + 30 * .31);
      expect(clips).toEqual([[25, top, 1384, 30]]);
      expect(border).toBeUndefined();
      expect(panelGlows).toBe(0);
      expect(tinselSparks.length).toBeGreaterThan(0);
      expect(tinselSparks.every(([, y]) => y >= top && y <= top + 30)).toBe(true);
      const initialReach = Math.max(...tinselSparks.map(([x]) => x)) - Math.min(...tinselSparks.map(([x]) => x));

      tinselSparks = [];
      await drawAt(start + .58);
      const chargedReach = Math.max(...tinselSparks.map(([x]) => x)) - Math.min(...tinselSparks.map(([x]) => x));
      expect(chargedReach).toBeGreaterThan(initialReach);
      expect(chargedReach).toBeGreaterThan(1300);
      expect(tinselFlares.length).toBeGreaterThan(0);
      expect(tinselFlares.every(([[x1, y1], [x2, y2]]) => Math.hypot(x2 - x1, y2 - y1) <= 7.5)).toBe(true);
      expect(border).toBeUndefined();

      clips = [];
      tinselSparks = [];
      await drawAt(start + 1.4);
      expect(clips).toEqual([]);
      expect(tinselSparks).toEqual([]);
      expect(border).toBeUndefined();
    }
  });
});
