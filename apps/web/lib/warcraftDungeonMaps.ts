const mapBase = "https://foreverwowmap.com";
const atlasIds: Readonly<Record<string, string | undefined>> = {
  "the-stockade": "stockade",
  "the-drowned-city": "drowned-city",
  "dire-maul": "dire-maul-north",
};

export function warcraftDungeonMap(dungeonId: string) {
  const atlasId = encodeURIComponent(atlasIds[dungeonId] ?? dungeonId);
  return {
    image: `${mapBase}/instances/${atlasId}.webp`,
    // The Dire Maul viewer includes all three wings. Its card shows North.
    href: dungeonId === "dire-maul"
      ? "https://azerothcompass.com/en/wow-forever/dungeons/dire-maul/#maps"
      : `${mapBase}/#d=${atlasId}`,
  };
}
