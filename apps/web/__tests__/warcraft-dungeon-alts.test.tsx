import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DungeonProgress } from "@/app/(site)/wow-forever/DungeonProgress";
import { warcraftDungeons } from "@/lib/warcraftDungeons";

vi.mock("@/app/(site)/wow-forever/actions", () => ({ updateWarcraftDungeon: vi.fn() }));
vi.mock("next/image", () => ({ default: ({ fill, unoptimized, ...props }: any) => <img {...props} /> }));
afterEach(() => vi.unstubAllGlobals());

describe("Dungeon clears", () => {
  it("offers an interior map in every cover with a separate entrance zone control", () => {
    const { container } = render(<DungeonProgress players={[]} />);
    expect(screen.getAllByRole("link", { name: /^View dungeon map for / })).toHaveLength(warcraftDungeons.length);
    const mapOverrides: Record<string, string> = {
      "the-stockade": "https://foreverwowmap.com/#d=stockade",
      "the-drowned-city": "https://foreverwowmap.com/#d=drowned-city",
      "dire-maul": "https://azerothcompass.com/en/wow-forever/dungeons/dire-maul/#maps",
    };
    const atlasOverrides: Record<string, string> = {
      "the-stockade": "stockade",
      "the-drowned-city": "drowned-city",
      "dire-maul": "dire-maul-north",
    };
    for (const dungeon of warcraftDungeons) {
      const card = within(screen.getByRole("article", { name: dungeon.name }));
      const map = card.getByRole("link", { name: `View dungeon map for ${dungeon.name} (opens in a new tab)` });
      expect(map).toHaveAttribute("href", mapOverrides[dungeon.id] ?? `https://foreverwowmap.com/#d=${dungeon.id}`);
      expect(map).toHaveAttribute("target", "_blank");
      expect(within(map).getByAltText("")).toHaveAttribute("src", `https://foreverwowmap.com/instances/${atlasOverrides[dungeon.id] ?? dungeon.id}.webp`);
      expect(map.parentElement?.querySelector("img")).toHaveAttribute("src", `/media/images/wow-forever/dungeons/${dungeon.id}.webp`);
      expect(card.getByRole("button", { name: name => name.startsWith(`View ${dungeon.location} map.`) })).toBeVisible();
    }
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("groups dungeons by zone alphabetically and keeps their level order within a zone", () => {
    render(<DungeonProgress players={[]} />);
    const zones = screen.getAllByRole("region");
    const labels = zones.map(zone => zone.getAttribute("aria-label")!);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, "en")));
    const barrens = within(screen.getByRole("region", { name: "The Barrens" }));
    expect(barrens.getAllByRole("heading", { level: 4 }).map(heading => heading.textContent))
      .toEqual(["Wailing Caverns", "Razorfen Kraul", "Razorfen Downs"]);
  });

  it("shows run quests for every dungeon, including faction variants, in a collapsed section", () => {
    render(<DungeonProgress players={[]} />);
    expect(screen.getAllByText("Dungeon quests")).toHaveLength(warcraftDungeons.length);
    for (const dungeon of warcraftDungeons) {
      const card = within(screen.getByRole("article", { name: dungeon.name }));
      const section = card.getByText("Dungeon quests").closest("details")!;
      expect(section).not.toHaveAttribute("open");
      expect(section.querySelectorAll("li").length).toBeGreaterThan(0);
    }

    const dalaran = within(screen.getByRole("article", { name: "City of Dalaran" }));
    fireEvent.click(dalaran.getByText("Dungeon quests"));
    const questLinks = dalaran.getAllByRole("link", { name: "Heart of Disruption" });
    expect(questLinks.map(link => link.getAttribute("href"))).toEqual([
      "https://foreverchanges.pro/quest/92458",
      "https://foreverchanges.pro/quest/96984",
    ]);
    expect(dalaran.getByText(/Rexxie Copperclutch/)).toBeVisible();
    expect(dalaran.queryByText("An Alarming Request")).not.toBeInTheDocument();
  });

  it("shows a recorded alt clear alongside the main and edits the correct character", () => {
    render(<DungeonProgress players={[{
      name: "Larry",
      characters: [
        { groupId: "group-a", player: "Larry", character: "Xikar Lionmaine", completed: [], canEdit: true },
        { groupId: "group-b", player: "Xypher", character: "Xypher Wingbrow", completed: ["hall-of-thanes"], canEdit: true },
        { groupId: "group-b", player: "Other alt", character: "Another Mage", completed: ["hall-of-thanes"], canEdit: true },
      ],
    }, {
      name: "Evelyn",
      characters: [{ groupId: "group-a", player: "Evelyn", character: "Eve Everlast", completed: [], canEdit: false }],
    }]} />);
    const dungeon = within(screen.getByRole("article", { name: "Hall of Thanes" }));
    const cleared = within(dungeon.getByRole("list", { name: "Cleared characters" }));
    expect(cleared.getByText("Xypher Wingbrow")).toBeVisible();
    expect(cleared.getByText("Another Mage")).toBeVisible();
    expect(dungeon.getByText("1 of 2 players")).toBeVisible();
    fireEvent.click(dungeon.getByText("2 characters without a recorded clear"));
    const unrecorded = within(dungeon.getByRole("list", { name: "Characters without a recorded clear" }));
    expect(unrecorded.getByText("Xikar Lionmaine")).toBeVisible();
    expect(unrecorded.getByText("Eve Everlast")).toBeVisible();

    fireEvent.click(dungeon.getByText("Update clears"));
    const alt = dungeon.getByRole("button", { name: "Undo clear for Xypher Wingbrow in Hall of Thanes" });
    expect(dungeon.getByRole("button", { name: "Mark cleared for Xikar Lionmaine in Hall of Thanes" })).toBeVisible();
    expect(dungeon.queryByRole("button", { name: /Eve Everlast/ })).not.toBeInTheDocument();
    const values = new FormData(alt.closest("form")!);
    expect(values.get("groupId")).toBe("group-b");
    expect(values.get("player")).toBe("Xypher");
    expect(values.get("character")).toBe("Xypher Wingbrow");
    expect(values.get("completed")).toBe("false");
  });

  it("shows dungeon quest readiness for the selected main or alternate", async () => {
    const fetchLog = vi.fn()
      .mockResolvedValueOnce(Response.json({ faction: "Alliance", active: [92458], completed: [], earlierSteps: {} }))
      .mockResolvedValueOnce(Response.json({
        faction: "Alliance", active: [], completed: [], earlierSteps: { 92458: { id: 999, name: "Start of the chain" } },
      }));
    vi.stubGlobal("fetch", fetchLog);
    render(<DungeonProgress
      players={[{ name: "Larry", characters: [
        { groupId: "group-a", player: "Larry", character: "Xikar Lionmaine", completed: [], canEdit: false },
      ] }]}
      additionalQuestCharacters={[{ groupId: "group-b", player: "Xypher", character: "Xypher Wingbrow" }]}
    />);
    const dungeon = within(screen.getByRole("article", { name: "City of Dalaran" }));
    fireEvent.click(dungeon.getByText("Dungeon quests"));
    const picker = screen.getByLabelText("Check dungeon quests for");
    fireEvent.change(picker, { target: { value: JSON.stringify(["group-a", "Larry", "Xikar Lionmaine"]) } });
    expect(await dungeon.findByText("In quest log")).toBeVisible();
    const [allianceQuest, hordeQuest] = dungeon.getAllByRole("link", { name: "Heart of Disruption" });
    expect(within(hordeQuest.closest("li")!).getByText("Other faction")).toBeVisible();

    fireEvent.change(picker, { target: { value: JSON.stringify(["group-b", "Xypher", "Xypher Wingbrow"]) } });
    expect(dungeon.queryByText("In quest log")).toBeNull();
    expect(await within(allianceQuest.closest("li")!).findByText("Not in quest log")).toBeVisible();
    expect(dungeon.getByRole("link", { name: "Start of the chain" })).toHaveAttribute("href", "https://foreverchanges.pro/quest/999");
    expect(fetchLog.mock.calls.map(([url]) => url)).toEqual([
      "/api/wow-forever/quest-progress?group=group-a&player=Larry&view=dungeons",
      "/api/wow-forever/quest-progress?group=group-b&player=Xypher&view=dungeons",
    ]);
  });
});
