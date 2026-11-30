type Listing = { id?: number; item?: { id?: number }; quantity?: number; buyout?: number; unit_price?: number };
type PriceLevel = { quantity: number; price: number };

export function summarizeForeverAuctions(auctions: readonly Listing[], commodities: readonly Listing[]) {
  const seen = new Set<number>();
  const byItem = new Map<number, PriceLevel[]>();
  for (const listing of [...commodities, ...auctions]) {
    const { id, item, quantity, buyout, unit_price } = listing;
    if (!quantity || !Number.isSafeInteger(quantity) || quantity < 1 || !item?.id || !Number.isSafeInteger(item.id) || item.id < 1) continue;
    const price = unit_price ?? (buyout ? Math.ceil(buyout / quantity) : 0);
    if (!Number.isSafeInteger(price) || price < 1) continue;
    if (id !== undefined && seen.has(id)) continue;
    if (id !== undefined) seen.add(id);
    const levels = byItem.get(item.id) ?? [];
    levels.push({ quantity, price });
    byItem.set(item.id, levels);
  }

  return Array.from(byItem, ([itemId, levels]) => {
    levels.sort((a, b) => a.price - b.price);
    const quantity = levels.reduce((sum, level) => sum + level.quantity, 0);
    let remaining = Math.floor(quantity / 2);
    let lowerMedian = levels[0].price;
    let upperMedian = lowerMedian;
    for (const level of levels) {
      remaining -= level.quantity;
      if (remaining < 0) {
        upperMedian = level.price;
        if (quantity % 2 !== 0 || remaining !== -level.quantity) lowerMedian = upperMedian;
        break;
      }
      lowerMedian = level.price;
    }
    return { itemId, quantity, low: levels[0].price, median: Math.round((lowerMedian + upperMedian) / 2) };
  });
}
