import { describe, expect, it } from "vitest";
import { cardBorder, findNextGamePanel } from "@/app/(site)/calendar/cardLightning";

describe("next-game lightning", () => {
  it("selects the earliest eligible game, irrespective of card order", () => {
    const scene = document.createElement("div");
    scene.innerHTML = `
      <article id="unrelated"></article>
      <article id="later" data-next-game-start="2026-11-26T23:00:00Z"></article>
      <article id="past" data-next-game-start="2026-11-23T23:00:00Z"></article>
      <article id="invalid" data-next-game-start="invalid"></article>
      <article id="next" data-next-game-start="2026-11-24T23:00:00Z"></article>
    `;
    expect(findNextGamePanel(scene, Date.parse("2026-11-24T00:00:00Z"))?.id).toBe("next");
    expect(findNextGamePanel(scene, Date.parse("2026-11-25T00:00:00Z"))?.id).toBe("later");
    expect(findNextGamePanel(scene, Date.parse("2026-11-27T00:00:00Z"))).toBeUndefined();
  });

  it("lands on the upper rim and traces every edge back to the landing point", () => {
    const border = cardBorder({ left: 20, right: 800, top: 300, bottom: 440 });
    const landing = border.topDistance(.23);
    expect(border.pointAt(landing).y).toBe(301);
    const points = Array.from({ length: 201 }, (_, i) =>
      border.pointAt(landing + border.perimeter * i / 200),
    );
    expect(points.some(({ x }) => x === 799)).toBe(true);
    expect(points.some(({ y }) => y === 439)).toBe(true);
    expect(points.some(({ x }) => x === 21)).toBe(true);
    expect(points.at(-1)?.x).toBeCloseTo(points[0].x);
    expect(points.at(-1)?.y).toBeCloseTo(points[0].y);
  });
});
