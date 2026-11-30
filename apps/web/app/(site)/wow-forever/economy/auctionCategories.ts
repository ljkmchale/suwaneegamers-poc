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

export type ItemClass = { cls: string; sub: string };

const tradeGoods: Record<string, string> = {
  Leather: "Leather & hides",
  Cloth: "Cloth",
  "Metal & Stone": "Ore & bars",
  Herb: "Herbs",
  Cooking: "Meat & cooking",
  Enchanting: "Enchanting materials",
  Elemental: "Elemental",
  Parts: "Parts",
  Other: "Trade goods",
};

/** A category from the game's own item class and subclass (as the public auction archive reports them). */
export function categoryFromClass({ cls, sub }: ItemClass): string | undefined {
  switch (cls) {
    case "Trade Goods": return tradeGoods[sub] ?? "Trade goods";
    case "Consumable":
      if (sub === "Food & Drink") return "Food & drink";
      if (sub === "Potions" || sub === "Elixirs" || sub === "Flasks") return "Potions & elixirs";
      return "Consumables";
    case "Armor": return "Armor";
    case "Weapon": return "Weapons";
    case "Recipe": return "Recipes";
    case "Container": return "Bags";
    case "Projectile": case "Quiver": return "Ammo";
    default: return undefined;
  }
}

/** The hand-picked list wins; otherwise the item's class decides; anything else is "Other". */
export function auctionCategory(itemId: number, itemClass?: ItemClass) {
  return categoriesByItemId[itemId] ?? (itemClass && categoryFromClass(itemClass)) ?? "Other";
}
