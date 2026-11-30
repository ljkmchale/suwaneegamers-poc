import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Battlegrounds } from "@/app/(site)/wow-forever/Battlegrounds";

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

it("groups battlegrounds by zone and keeps their artwork and match details", () => {
  render(<Battlegrounds />);
  expect(screen.getAllByRole("heading", { level: 3 }).map(heading => heading.textContent)).toEqual([
    "Alterac Mountains", "Arathi Highlands", "Ashenvale / Northern Barrens", "Dustwallow Marsh",
  ]);
  const zone = within(screen.getByRole("region", { name: "Dustwallow Marsh" }));
  const island = zone.getByRole("article", { name: "Darkspear Islands" });
  expect(island.querySelector("img")).toHaveAttribute("src", "/media/images/wow-forever/battlegrounds/darkspear-islands.webp");
  expect(island).toHaveTextContent("15 vs. 15");
  expect(island).toHaveTextContent("Off the coast of Dustwallow Marsh");
  expect(island).toHaveTextContent("Hold capture points and bring the central flag");
  expect(island).toHaveTextContent("James Battlewing (Stormwind)");
});
