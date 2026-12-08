import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuestDetails } from "../app/(site)/wow-forever/QuestDetails";
import { summarizeQuestProgress } from "@/lib/warcraftQuestProgress";

vi.mock("@/lib/warcraftQuestCatalog/areas.json", () => ({
  default: {
    Westfall: [[1, 0, 0, 0, "Treasure"], [2, 8, 4, 0, "Treasure"], [3, 2, 0, 0, "Other race"], [4, 0, 0, 1, "A repeatable quest"], [5, 0, 1, 0, "Other class"]],
    Skyborne: [[6, 4294967296, 0, 0, "New quest"]],
  },
}));
vi.mock("@/lib/warcraftQuestCatalog/chains.json", () => ({
  default: [{ name: "Treasure", ids: [1, 2], titles: ["Treasure", "Treasure"] }],
}));
vi.mock("@/lib/warcraftQuestCatalog/links.json", () => ({ default: {} }));

const completed = [
  { id: 1, name: "Treasure" },
  { id: 4, name: "A repeatable quest" },
  { id: 9, name: "An unassigned quest" },
];

afterEach(() => vi.unstubAllGlobals());

function toggleQuestLayer(container: HTMLElement, newState: "open" | "closed") {
  const panel = container.querySelector("[popover='auto']")!;
  fireEvent(panel, Object.assign(new Event("toggle"), { newState }));
}

describe("WoW Forever quest details", () => {
  it("keeps every completed ID while counting eligible nonrepeatable quests by area", () => {
    const profile = summarizeQuestProgress([...completed, completed[0]], 4, 3);
    expect(profile.completed).toBe(3);
    expect(profile.areas).toEqual([
      { name: "Westfall", completed: 1, total: 2, quests: [
        { ...completed[0], completed: true, chain: { id: 1, name: "Treasure", step: 1, total: 2 } },
        { id: 2, name: "Treasure", completed: false, chain: { id: 1, name: "Treasure", step: 2, total: 2 } },
        { ...completed[1], completed: true },
      ] },
    ]);
    expect(profile.unassigned).toEqual([{ ...completed[2], completed: true }]);
    expect(summarizeQuestProgress([], 95, 3).areas).toContainEqual({
      name: "Skyborne", completed: 0, total: 1, quests: [{ id: 6, name: "New quest", completed: false }],
    });
  });

  it("distinguishes a standalone quest from an Engineering chain and shows its other area", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      completed: 1,
      areas: [{ name: "Westfall", completed: 1, total: 2, quests: [
        { id: 92909, name: "Harvesting the Harvesters", completed: true },
        { id: 92910, name: "Harvesting the Harvesters", completed: false, skill: "Engineering",
          chain: { id: 92910, name: "Harvesting the Harvesters", step: 1, total: 2, skill: "Engineering", otherAreas: ["Loch Modan"] } },
        { id: 92745, name: "The State of the Mines", completed: false,
          chain: { id: 92742, name: "Toxic Soil", step: 3, total: 11, ordered: false },
          related: { before: [{ id: 92742, name: "Testing the Wells" }, { id: 92744, name: "Murloc Gills" }] } },
      ] }],
      unassigned: [],
    })));
    const { container } = render(<QuestDetails groupId="group-a" player="Larry" />);
    toggleQuestLayer(container, "open");
    const area = (await screen.findByText("Westfall")).closest("details")!;
    area.open = true;
    fireEvent(area, new Event("toggle"));
    expect(screen.getByRole("link", { name: "#92909" })).toHaveAttribute("href", "https://foreverchanges.pro/quest/92909");
    expect(screen.getByText("· Engineering")).toBeInTheDocument();
    expect(screen.getByText("Part 1 of 2")).toHaveTextContent("Unfinished");
    expect(screen.getByText("Also in Loch Modan")).toBeInTheDocument();
    expect(screen.getByText("Toxic Soil")).toBeInTheDocument();
    expect(screen.queryByText(/Part 3 of 11/)).toBeNull();
    expect(screen.getByRole("link", { name: "Murloc Gills" })).toHaveAttribute("href", "https://foreverchanges.pro/quest/92744");
  });

  it("loads the named roster character on opening and shows the percentage", async () => {
    const fetchProgress = vi.fn().mockResolvedValue(Response.json(summarizeQuestProgress(completed, 4, 3)));
    vi.stubGlobal("fetch", fetchProgress);
    const { container } = render(<QuestDetails groupId="group-a" player="Larry" />);
    expect(fetchProgress).not.toHaveBeenCalled();
    const trigger = screen.getByRole("button", { name: "Quest details" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelector("[popover='auto']")).toHaveAttribute("id", trigger.getAttribute("aria-controls"));
    toggleQuestLayer(container, "open");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(screen.getByText("1/2 · 50%")).toBeInTheDocument());
    expect(fetchProgress).toHaveBeenCalledWith("/api/wow-forever/quest-progress?group=group-a&player=Larry", { cache: "no-store" });
    const area = screen.getByText("Westfall").closest("details")!;
    area.open = true;
    fireEvent(area, new Event("toggle"));
    expect(screen.getAllByText("Treasure")).toHaveLength(1);
    expect(screen.getByText("Part 1 of 2")).toHaveTextContent("Completed");
    expect(screen.getByText("Part 2 of 2")).toHaveTextContent("Unfinished");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.change(screen.getByLabelText("Quest status"), { target: { value: "unfinished" } });
    expect(screen.queryByText("Part 1 of 2")).toBeNull();
    expect(screen.getByText("Part 2 of 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Quest status"), { target: { value: "all" } });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "unassigned" } });
    expect(screen.queryByText("Westfall")).toBeNull();
    expect(screen.getByText("Other completed quests (1)")).toBeInTheDocument();
    toggleQuestLayer(container, "closed");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the complete area on exact search without including quest title matches in other areas", async () => {
    const quests = Array.from({ length: 47 }, (_, index) => ({
      id: index + 1, name: `Local quest ${index + 1}`, completed: index < 31,
    }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      completed: 31,
      areas: [
        { name: "Redridge Mountains", completed: 0, total: 1,
          quests: [{ id: 100, name: "Report to Westfall", completed: false }] },
        { name: "Westfall", completed: 31, total: 47, quests },
      ],
      unassigned: [],
    })));
    const { container } = render(<QuestDetails groupId="group-a" player="Larry" />);
    toggleQuestLayer(container, "open");
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: " Westfall " } });
    expect(screen.queryByText("Redridge Mountains")).toBeNull();
    expect(screen.getByText("31/47 · 65%")).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(47);
    expect(screen.getByText("Local quest 47")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "unfinished" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(16);
    fireEvent.change(search, { target: { value: "Report to Westfall" } });
    expect(screen.getByText("Redridge Mountains")).toBeVisible();
    expect(screen.queryByText("Westfall")).toBeNull();
  });

  it("pages the area list and resets the page when the search or status changes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      completed: 0,
      areas: Array.from({ length: 17 }, (_, index) => ({
        name: `Area ${index + 1}`, completed: 0, total: 1,
        quests: [{ id: index + 1, name: `Quest ${index + 1}`, completed: false }],
      })),
      unassigned: [],
    })));
    const { container } = render(<QuestDetails groupId="group-a" player="Larry" />);
    toggleQuestLayer(container, "open");
    const search = await screen.findByRole("searchbox");
    const next = screen.getByRole("button", { name: "Next area page" });
    const previous = screen.getByRole("button", { name: "Previous area page" });
    expect(previous).toBeDisabled();
    expect(screen.getAllByText(/^Area \d+$/)).toHaveLength(8);
    fireEvent.click(next);
    fireEvent.click(next);
    expect(screen.getByText("Page 3 of 3")).toBeVisible();
    expect(screen.getByText("Area 17")).toBeVisible();
    expect(next).toBeDisabled();
    fireEvent.click(previous);
    expect(screen.getByText("Page 2 of 3")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "unfinished" } });
    expect(screen.getByText("Page 1 of 3")).toBeVisible();
    fireEvent.click(next);
    fireEvent.change(search, { target: { value: "Area 17" } });
    expect(screen.getByText("Quest 17")).toBeVisible();
    expect(screen.queryByRole("navigation", { name: "Quest area pages" })).toBeNull();
  });
});
