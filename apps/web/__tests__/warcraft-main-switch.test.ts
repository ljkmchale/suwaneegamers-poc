// @vitest-environment node
import { describe, expect, it } from "vitest";
import { swapWarcraftMain, type WarcraftHub } from "@/lib/wowForever";

const LARRY = "larry-id";
function hub(): WarcraftHub {
  return {
    schedule: "", nextNight: "", realm: "", faction: "", objective: "", players: [], nights: [],
    groups: [
      {
        id: "group-a", name: "A", discordUrl: "", members: { [LARRY]: "Larry", "chip-id": "Chip" }, nights: [],
        dungeonCompletions: { deadmines: ["Larry", "Chip"], "wailing-caverns": ["character:xikar lionmaine"] },
        players: [
          { name: "Larry", character: "Xikar Lionmaine", className: "Hunter", level: "30", race: "Night Elf", image: "/hunter.webp", armoryUrl: "https://armory/xikar", pet: { name: "Meriki", family: "Cat", level: "29", image: "/p.webp", sourceUrl: "" } },
          { name: "Chip", character: "Chip's hero", className: "Paladin", level: "7" },
        ],
      },
      {
        id: "group-b", name: "B", discordUrl: "", members: { [LARRY]: "Larry" }, nights: [],
        dungeonCompletions: { deadmines: ["character:nibblix netherwick"] },
        players: [
          { name: "Nibblix Netherwick", character: "Nibblix Netherwick", ownerName: "Larry", ownerProfileId: LARRY, className: "Warlock", level: "16", race: "Gnome", professionRanks: "Alchemy 90 / 150", image: "/warlock.webp" },
          { name: "Thrain Stormbinder", character: "Thrain Stormbinder", ownerName: "Larry", ownerProfileId: LARRY, className: "Undecided", level: "" },
        ],
      },
    ],
  };
}

describe("making an alt the main character", () => {
  it("trades character details and keeps ownership and slots", () => {
    const data = hub();
    expect(swapWarcraftMain(data, "group-b", "Nibblix Netherwick")).toEqual({ newMain: "Nibblix Netherwick", oldMain: "Xikar Lionmaine" });
    const [main, chip] = data.groups![0].players;
    expect(main).toMatchObject({ name: "Larry", character: "Nibblix Netherwick", className: "Warlock", level: "16", race: "Gnome", image: "/warlock.webp" });
    expect(main).not.toHaveProperty("ownerProfileId");
    expect(main).not.toHaveProperty("pet");
    expect(chip.character).toBe("Chip's hero");
    const alt = data.groups![1].players[0];
    expect(alt).toMatchObject({ name: "Xikar Lionmaine", character: "Xikar Lionmaine", ownerName: "Larry", ownerProfileId: LARRY, className: "Hunter", level: "30", armoryUrl: "https://armory/xikar" });
    expect(alt.pet?.name).toBe("Meriki");
    expect(alt).not.toHaveProperty("professionRanks");
    expect(data.groups![1].players[1].character).toBe("Thrain Stormbinder");
  });

  it("moves dungeon clears with their characters", () => {
    const data = hub();
    swapWarcraftMain(data, "group-b", "Nibblix Netherwick");
    // Larry's old name-keyed clear belonged to the hunter; the warlock's clear now counts for the main.
    expect(data.groups![0].dungeonCompletions!.deadmines.sort()).toEqual(["Chip", "character:nibblix netherwick"]);
    expect(data.groups![1].dungeonCompletions!.deadmines).toEqual(["character:xikar lionmaine"]);
    expect(data.groups![0].dungeonCompletions!["wailing-caverns"]).toEqual([]);
    expect(data.groups![1].dungeonCompletions!["wailing-caverns"]).toEqual(["character:xikar lionmaine"]);
  });

  it("switching back restores the original arrangement", () => {
    const data = hub();
    const original = structuredClone(data.groups!.map(group => group.players));
    swapWarcraftMain(data, "group-b", "Nibblix Netherwick");
    swapWarcraftMain(data, "group-b", "Xikar Lionmaine");
    expect(data.groups!.map(group => group.players)).toEqual(original);
  });

  it("drops the alt entry when the old main had no character", () => {
    const data = hub();
    data.groups![0].players[0] = { name: "Larry", character: "", className: "Undecided", level: "" };
    expect(swapWarcraftMain(data, "group-b", "Nibblix Netherwick")).toEqual({ newMain: "Nibblix Netherwick", oldMain: "" });
    expect(data.groups![0].players[0]).toMatchObject({ name: "Larry", character: "Nibblix Netherwick", className: "Warlock" });
    expect(data.groups![1].players.map(player => player.name)).toEqual(["Thrain Stormbinder"]);
  });

  it("refuses hidden, unnamed, unowned and unknown alts", () => {
    const hidden = hub(); hidden.groups![1].players[0].hidden = true;
    expect(swapWarcraftMain(hidden, "group-b", "Nibblix Netherwick")).toHaveProperty("error");
    const unnamed = hub(); unnamed.groups![1].players[0].character = "";
    expect(swapWarcraftMain(unnamed, "group-b", "Nibblix Netherwick")).toHaveProperty("error");
    const unowned = hub(); delete unowned.groups![1].players[0].ownerProfileId;
    expect(swapWarcraftMain(unowned, "group-b", "Nibblix Netherwick")).toHaveProperty("error");
    expect(swapWarcraftMain(hub(), "group-b", "Nobody")).toHaveProperty("error");
  });
});
