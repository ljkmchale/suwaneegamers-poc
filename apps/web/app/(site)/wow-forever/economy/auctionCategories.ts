const categoriesByItemId: Record<number, string> = {
  2318: "Leather & hides", // Light Leather
  2319: "Leather & hides", // Medium Leather
  4234: "Leather & hides", // Heavy Leather
  4235: "Leather & hides", // Heavy Hide
  4304: "Leather & hides", // Thick Leather
  8170: "Leather & hides", // Rugged Leather
  2589: "Cloth", // Linen Cloth
  2592: "Cloth", // Wool Cloth
  2770: "Ore & bars", // Copper Ore
  2840: "Ore & bars", // Copper Bar
  2452: "Herbs", // Swiftthistle
};

export function auctionCategory(itemId: number) {
  return categoriesByItemId[itemId] ?? "Other";
}
