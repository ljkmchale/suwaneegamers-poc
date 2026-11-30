import { describe, expect, it } from "vitest";
import { auctionCategory, categoryFromClass } from "@/app/(site)/wow-forever/economy/auctionCategories";
import { itemClasses } from "@/lib/foreverDayChange";

describe("auctionCategory", () => {
  it("files every hide and leather under Leather & hides, not Other", () => {
    for (const sub of ["Leather"]) expect(categoryFromClass({ cls: "Trade Goods", sub })).toBe("Leather & hides");
    // Light Hide, Cured Medium Hide and Ruined Leather Scraps are not on the hand-picked list.
    expect(auctionCategory(783, { cls: "Trade Goods", sub: "Leather" })).toBe("Leather & hides");
    expect(auctionCategory(4233, { cls: "Trade Goods", sub: "Leather" })).toBe("Leather & hides");
    expect(auctionCategory(2934, { cls: "Trade Goods", sub: "Leather" })).toBe("Leather & hides");
  });

  it("keeps armour made of hide as Armor", () => {
    expect(auctionCategory(1718, { cls: "Armor", sub: "Leather" })).toBe("Armor");
  });

  it("lets the hand-picked list win, and falls back to Other without a class", () => {
    expect(auctionCategory(2318, { cls: "Weapon", sub: "Sword" })).toBe("Leather & hides");
    expect(auctionCategory(999999)).toBe("Other");
    expect(auctionCategory(999999, { cls: "Quest", sub: "Quest" })).toBe("Other");
  });

  it("sorts other trade goods and consumables sensibly", () => {
    expect(categoryFromClass({ cls: "Trade Goods", sub: "Metal & Stone" })).toBe("Ore & bars");
    expect(categoryFromClass({ cls: "Trade Goods", sub: "Herb" })).toBe("Herbs");
    expect(categoryFromClass({ cls: "Consumable", sub: "Food & Drink" })).toBe("Food & drink");
    expect(categoryFromClass({ cls: "Consumable", sub: "Elixirs" })).toBe("Potions & elixirs");
  });
});

describe("itemClasses", () => {
  it("reads each item's class and skips unknown ones", () => {
    const classes = itemClasses({ items: [{ id: 783, cls: "Trade Goods", sub: "Leather" }, { id: 7192, cls: "Unknown", sub: "" }, { id: 5 }] });
    expect(classes.get(783)).toEqual({ cls: "Trade Goods", sub: "Leather" });
    expect(classes.has(7192)).toBe(false);
    expect(classes.has(5)).toBe(false);
  });
});
