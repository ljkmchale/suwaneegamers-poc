import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RosterCard } from "@/app/(site)/wow-forever/RosterCard";
import { warcraftRoster, type WarcraftGroup, type WarcraftPlayer } from "@/lib/wowForever";

vi.mock("@/lib/contentFiles", () => ({}));

const player = (name: string, extra: Partial<WarcraftPlayer> = {}): WarcraftPlayer =>
  ({ name, character: name, className: "Mage", level: "20", ...extra });

describe("WoW roster alternates", () => {
  it("shows a useful empty state when a player has no alternates", () => {
    render(<RosterCard name="Larry" count={0} alternates={null}><p>Primary character</p></RosterCard>);
    fireEvent.click(screen.getByRole("button", { name: "Alts for Larry" }));
    const layer = screen.getByRole("region", { name: "Alts for Larry" });
    expect(layer).toHaveTextContent("No alternate characters added yet.");
  });

  it("shows five alternates together and leaves other visible characters accessible", () => {
    const alternates = Array.from({ length: 5 }, (_, index) => player(`Alternate ${index + 1}`, { ownerProfileId: "larry-profile" }));
    const group: WarcraftGroup = {
      id: "group-a", name: "Group A", discordUrl: "", nights: [],
      members: { "larry-profile": "Larry", "ty-profile": "Ty" },
      players: [
        player("Larry"), player("Chip"), ...alternates,
        player("Hidden alt", { ownerProfileId: "larry-profile", hidden: true }),
        player("Ty", { hidden: true }), player("Visible alt", { ownerProfileId: "ty-profile" }),
      ],
    };
    const { cards } = warcraftRoster(group);
    expect(cards.map(card => card.player.name)).toEqual(["Larry", "Chip", "Visible alt"]);
    expect(cards[0].alternates.map(alt => alt.player)).toEqual(alternates);

    render(<RosterCard name="Larry" count={alternates.length} alternates={alternates.map(alt => <p key={alt.name}>{alt.name}</p>)}>
      <p>Primary character</p>
    </RosterCard>);
    const button = screen.getByRole("button", { name: "Alts 5 for Larry" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Alternate 5")).not.toBeVisible();
    fireEvent.click(button);
    const layer = screen.getByRole("region", { name: "Alts for Larry" });
    expect(button).toHaveAttribute("aria-expanded", "true");
    for (const alt of alternates) expect(within(layer).getByText(alt.name)).toBeVisible();
    const primary = screen.getByText("Primary character");
    expect(primary).toBeVisible();
    expect(layer).not.toContainElement(primary);
    fireEvent.click(primary);
    expect(layer).toBeVisible();
    fireEvent.click(button);
    expect(screen.getByText("Alternate 5")).not.toBeVisible();
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("shows Group B characters under the matching Group A owner and keeps unassigned alts separate", () => {
    const main: WarcraftGroup = { id: "group-a", name: "Group A", discordUrl: "", nights: [],
      members: { "larry-profile": "Larry", "chip-profile": "Chip" }, players: [player("Larry"), player("Chip")] };
    const existingAlt = player("Legacy roster name");
    const ownedAlt = player("New alt", { ownerProfileId: "larry-profile" });
    const chipAlt = player("Chip's alt", { ownerProfileId: "chip-profile" });
    const unownedAlt = player("Xikar");
    const alts: WarcraftGroup = { id: "group-b", name: "Group B", discordUrl: "", nights: [],
      members: { "larry-profile": existingAlt.name }, players: [
        existingAlt, ownedAlt, chipAlt, unownedAlt,
        player("Placeholder", { character: "" }), player("Hidden", { hidden: true }),
      ] };

    const { cards, unassigned } = warcraftRoster(main, alts);
    expect(cards.map(card => card.player.name)).toEqual(["Larry", "Chip"]);
    expect(cards[0].alternates).toEqual([{ player: existingAlt, group: alts }, { player: ownedAlt, group: alts }]);
    expect(cards[1].alternates).toEqual([{ player: chipAlt, group: alts }]);
    expect(unassigned).toEqual([{ player: unownedAlt, group: alts }]);
    expect(warcraftRoster({ ...main, id: "group-c" }, alts).cards[0].alternates).toEqual([]);

    render(<>{cards.map(({ player: main, alternates }) =>
      <RosterCard
        key={main.name}
        name={main.name}
        count={alternates.length}
        alternates={alternates.map(({ player: alt }) => <p key={alt.name}>{alt.character}</p>)}
      ><p>{main.character}</p></RosterCard>
    )}</>);
    fireEvent.click(screen.getByRole("button", { name: "Alts 2 for Larry" }));
    fireEvent.click(screen.getByRole("button", { name: "Alts 1 for Chip" }));
    const larryLayer = screen.getByRole("region", { name: "Alts for Larry" });
    const chipLayer = screen.getByRole("region", { name: "Alts for Chip" });
    expect(within(larryLayer).getAllByRole("paragraph").map(item => item.textContent)).toEqual([existingAlt.character, ownedAlt.character]);
    expect(within(chipLayer).getAllByRole("paragraph").map(item => item.textContent)).toEqual([chipAlt.character]);
  });
});
