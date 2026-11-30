import { auctionDateLabel, type AuctionMarketData, type AuctionItem } from "./auctionMarketData";

// Invented daily snapshots, in copper per unit, oldest first. IDs are local to the prototype.
const sampleItems = [
  { id: "medium-leather", name: "Medium Leather", category: "Leather & hides", units: 684, prices: [108, 103, 113, 105, 119, 110, 120] },
  { id: "light-leather", name: "Light Leather", category: "Leather & hides", units: 920, prices: [740, 780, 810, 760, 730, 790, 760] },
  { id: "heavy-leather", name: "Heavy Leather", category: "Leather & hides", units: 542, prices: [2230, 2480, 2390, 2600, 2700, 2500, 2620] },
  { id: "thick-leather", name: "Thick Leather", category: "Leather & hides", units: 318, prices: [3760, 3890, 3700, 4030, 3940, 3900, 3820] },
  { id: "rugged-leather", name: "Rugged Leather", category: "Leather & hides", units: 257, prices: [5890, 6100, 5980, 6410, 6500, 6200, 6480] },
  { id: "heavy-hide", name: "Heavy Hide", category: "Leather & hides", units: 104, prices: [9100, 8840, 10200, 9600, 9890, 10100, 11200] },
  { id: "wool-cloth", name: "Wool Cloth", category: "Cloth", units: 1320, prices: [1210, 1100, 1240, 1190, 1160, 1140, 1090] },
  { id: "copper-ore", name: "Copper Ore", category: "Ore & bars", units: 1488, prices: [620, 640, 607, 672, 691, 681, 719] },
  { id: "swiftthistle", name: "Swiftthistle", category: "Herbs", units: 206, prices: [7800, 7520, 8050, 8140, 8430, 8160, 8275] },
] satisfies readonly AuctionItem[];

const earlierPriceRatios = [
  .83, .81, .86, .88, .85, .87, .92, .94, .90, .96, .98, 1.02,
  1.01, .94, .92, .93, .90, .96, .97, .95, 1.01, 1.04, .98,
];
const extendedItems = sampleItems.map(item => ({
  ...item,
  prices: [...earlierPriceRatios.map(ratio => Math.round(item.prices[0] * ratio)), ...item.prices],
}));

export const sampleMarket: AuctionMarketData = {
  source: "sample",
  days: Array.from({ length: 30 }, (_, index) => `2026-11-${String(index + 1).padStart(2, "0")}`),
  items: extendedItems,
};

// Illustrative intraday ranges around the sample closes. No intraday feed is connected.
function sampleCandles(item: typeof sampleItems[number]) {
  const variation = Math.max(2, Math.round(item.prices[item.prices.length - 1] * .025));
  const wickSizes = [[1, 2], [2, 1], [1, 1], [2, 2], [1, 2], [2, 1], [1, 1]];
  return item.prices.map((close, index) => {
    const open = item.prices[index - 1] ?? close - variation;
    const [upperWick, lowerWick] = wickSizes[index % wickSizes.length];
    return {
      date: auctionDateLabel(sampleMarket.days[index]),
      open,
      high: Math.max(open, close) + variation * upperWick,
      low: Math.max(1, Math.min(open, close) - variation * lowerWick),
      close,
    };
  });
}

export const sampleCandleSeries = Object.fromEntries(extendedItems.map(item => [item.id, sampleCandles(item)]));
export type SampleCandle = ReturnType<typeof sampleCandles>[number];
