/** Earliest future game already marked for this viewer by the server. */
export function findNextGamePanel(root: ParentNode, now = Date.now()): HTMLElement | undefined {
  let target: HTMLElement | undefined;
  let earliest = Infinity;
  for (const panel of root.querySelectorAll<HTMLElement>("[data-next-game-start]")) {
    const start = Date.parse(panel.dataset.nextGameStart ?? "");
    if (start >= now && start < earliest) {
      earliest = start;
      target = panel;
    }
  }
  return target;
}

export function cardBorder(card: Pick<DOMRect, "left" | "right" | "top" | "bottom">) {
  const left = card.left + 1;
  const right = card.right - 1;
  const top = card.top + 1;
  const bottom = card.bottom - 1;
  const corner = Math.min(6, (right - left) / 2, (bottom - top) / 2);
  const outline = [
    [left + corner, top], [right - corner, top], [right, top + corner],
    [right, bottom - corner], [right - corner, bottom],
    [left + corner, bottom], [left, bottom - corner],
    [left, top + corner], [left + corner, top],
  ];
  const edges = outline.slice(1).map(([x, y], i) => {
    const [startX, startY] = outline[i];
    const dx = x - startX;
    const dy = y - startY;
    return { startX, startY, dx, dy, length: Math.hypot(dx, dy) };
  });
  const perimeter = edges.reduce((sum, edge) => sum + edge.length, 0);

  function pointAt(distance: number, jag = 0) {
    distance = ((distance % perimeter) + perimeter) % perimeter;
    for (const edge of edges) {
      if (distance <= edge.length && edge.length > 0) {
        const t = distance / edge.length;
        return {
          x: edge.startX + edge.dx * t - edge.dy / edge.length * jag,
          y: edge.startY + edge.dy * t + edge.dx / edge.length * jag,
        };
      }
      distance -= edge.length;
    }
    return { x: left, y: top };
  }

  return {
    perimeter,
    pointAt,
    topDistance: (fraction: number) => edges[0].length * fraction,
  };
}
