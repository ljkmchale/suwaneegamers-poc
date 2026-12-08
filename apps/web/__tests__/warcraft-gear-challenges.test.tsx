import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GearChallenge } from "../app/(site)/wow-forever/GearChallenge";
import { recommendWarcraftGear } from "../lib/warcraftGearChallenges";

afterEach(() => vi.unstubAllGlobals());

function toggleGearPanel(newState: "open" | "closed") {
  const panel = screen.getByRole("region", { name: "Gear Challenge" });
  fireEvent(panel, Object.assign(new Event("toggle"), { newState }));
}

it("offers a hunter a usable ranged upgrade and rejects higher level, faction and class mismatches", () => {
  const plausible = {
    id: 20, name: "Upgrade Bow", type: 14, ranged: 1, dps: 16, level: 19, itemLevel: 24,
    sources: [{ kind: "drop", target: "Lord Serpentis", zone: "Wailing Caverns" }],
  };
  const build = { classId: 3, level: 20, faction: 1, talent: "marksmanship" };
  const current = [{
    item: { id: 10 }, name: "Current Bow", slot: { type: "RANGED" },
    weapon: { dps: { value: 12 } }, stats: [{ value: 3 }],
  }];
  expect(recommendWarcraftGear(build, current, [
    { ...plausible, id: 26, name: "Lower-Level Bow", level: 17 },
    plausible,
    { ...plausible, id: 21, name: "High-Level Bow", level: 21, dps: 90 },
    { ...plausible, id: 22, name: "Horde Bow", faction: 2, dps: 90 },
    { ...plausible, id: 23, name: "Priest Bow", classes: [5], dps: 90 },
    { ...plausible, id: 24, name: "High-Power Wand", ranged: 5, dps: 90 },
    { ...plausible, id: 25, name: "Plate Gloves", type: 7, armor: 4, stats: { 1: 100 } },
  ])).toEqual([{
    slot: "Ranged", current: "Current Bow", item: "Upgrade Bow", itemId: 20,
    gains: ["+4 Weapon DPS"], source: "defeating Lord Serpentis in Wailing Caverns for a chance at the drop",
    requiredLevel: 19, itemLevel: 24, targetLevel: undefined, equippedKey: '["RANGED",10]',
  }]);
});

it("keeps same-name equipment separate with an ID or name and its slot", () => {
  const challenges = recommendWarcraftGear({ classId: 3, level: 30, faction: 1, talent: "marksmanship" }, [
    { item: { id: 10 }, name: "Old Ring", slot: { type: "FINGER_1" } },
    { name: "Old Ring", slot: { type: "FINGER_2" } },
  ], [{
    id: 20, name: "Upgrade Ring", type: 11, level: 20, stats: { 1: 4 },
    sources: [{ kind: "drop", target: "Lord Serpentis", zone: "Wailing Caverns" }],
  }]);
  expect(challenges.map(challenge => challenge.equippedKey)).toEqual(['["FINGER_1",10]', '["FINGER_2","old ring"]']);
});

it("keeps the player’s idea first and cycles different gear slots without refetching", async () => {
  const fetchGear = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    build: "Marksmanship Hunter",
    characterLevel: 30,
    equippedItems: [{ key: "old-cloak", name: "Old Cloak", slot: "Back" }],
    challenges: [
      { slot: "Ranged", current: "Precision Bow", item: "Glass Shooter", itemId: 9456, itemLevel: 35, requiredLevel: 30, source: "defeating Dark Iron Ambassador", gains: ["+7 Weapon DPS"] },
      { slot: "Chest", current: "Scouting Tunic", item: "Garb of Fallen Felbark", itemId: 273038, itemLevel: 30, requiredLevel: 26, source: "defeating Fel Ancient", gains: ["+9 Agility"] },
    ],
  }) });
  vi.stubGlobal("fetch", fetchGear);
  render(<GearChallenge groupId="group-a" player="Larry" />);

  const next = () => fireEvent.click(screen.getByRole("button", { name: "Next Challenge" }));
  expect(fetchGear).not.toHaveBeenCalled();
  toggleGearPanel("open");
  await screen.findByRole("option", { name: "Old Cloak · Back" });
  fireEvent.change(screen.getByLabelText("Gear to upgrade"), { target: { value: "old-cloak" } });
  fireEvent.change(screen.getByLabelText("Gear to get"), { target: { value: "New Cloak" } });
  fireEvent.change(screen.getByLabelText("How to get it"), { target: { value: "defeating the last boss." } });
  expect(screen.getByText(/^Upgrade/)).toHaveTextContent("Upgrade Old Cloak by getting New Cloak by defeating the last boss.");
  next();
  expect(await screen.findByText("Glass Shooter")).toBeInTheDocument();
  expect(screen.getByText(/^Upgrade/)).toHaveTextContent("Upgrade Precision Bow by getting Glass Shooter by defeating Dark Iron Ambassador.");
  next();
  expect(screen.getByText("Garb of Fallen Felbark")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Your Idea" }));
  expect(screen.getByLabelText("Gear to upgrade")).toHaveValue("old-cloak");
  expect(screen.getByLabelText("Gear to get")).toHaveValue("New Cloak");
  expect(screen.getByLabelText("How to get it")).toHaveValue("defeating the last boss.");
  expect(fetchGear).toHaveBeenCalledTimes(1);
});

it("scans equipped gear, fills the selected upgrade and clears it for another lookup", async () => {
  const fetchGear = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    build: "Protection Paladin",
    characterLevel: 36,
    equippedItems: [
      { key: "debt-collector", name: "Debt Collector", slot: "Main hand", upgrade: {
        slot: "Main hand", current: "Debt Collector", item: "Ironspine's Fist", itemId: 7687,
        requiredLevel: 30, itemLevel: 35, source: "defeating Ironspine in Scarlet Monastery", gains: ["+7 Strength"],
      } },
      { key: "old-ring", name: "Old Ring", slot: "Ring 1" },
    ],
    challenges: [{
      slot: "Chest", current: "Golemguard Chest", item: "Ironspine's Ribcage", itemId: 7688,
      requiredLevel: 30, itemLevel: 35, source: "defeating Ironspine in Scarlet Monastery", gains: ["+11 Stamina"],
    }],
  }) });
  vi.stubGlobal("fetch", fetchGear);
  render(<GearChallenge groupId="group-a" player="Chip" />);

  const trigger = screen.getByRole("button", { name: "Gear Challenge" });
  const panel = screen.getByRole("region", { name: "Gear Challenge" });
  expect(panel).toHaveAttribute("popover", "auto");
  expect(panel).toHaveAttribute("id", trigger.getAttribute("aria-controls"));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  toggleGearPanel("open");
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  await screen.findByRole("option", { name: "Debt Collector · Main hand" });
  const picker = screen.getByLabelText("Gear to upgrade");
  expect(picker).toHaveValue("");
  fireEvent.change(picker, { target: { value: "debt-collector" } });
  await waitFor(() => expect(screen.getByLabelText("Gear to get")).toHaveValue("Ironspine's Fist"));
  expect(screen.getByLabelText("How to get it")).toHaveValue("defeating Ironspine in Scarlet Monastery");
  expect(screen.getByText(/^Upgrade/)).toHaveTextContent(
    "Upgrade Debt Collector by getting Ironspine's Fist by defeating Ironspine in Scarlet Monastery.",
  );
  expect(screen.getByText("Item level 35 · Requires character level 30")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(picker).toHaveValue("");
  expect(picker).toHaveFocus();
  fireEvent.change(picker, { target: { value: "old-ring" } });
  expect(screen.getByLabelText("Gear to get")).toHaveValue("");
  expect(screen.getByText("No relevant upgrade found in the gear catalog for this item.")).toBeInTheDocument();
  fireEvent.change(picker, { target: { value: "debt-collector" } });

  fireEvent.click(screen.getByRole("button", { name: "Next Challenge" }));
  expect(screen.getByText(/^Upgrade/)).toHaveTextContent("Upgrade Golemguard Chest by getting Ironspine's Ribcage");
  toggleGearPanel("closed");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  toggleGearPanel("open");
  expect(screen.getByLabelText("Gear to upgrade")).toHaveValue("");
  expect(fetchGear).toHaveBeenCalledTimes(1);
});
