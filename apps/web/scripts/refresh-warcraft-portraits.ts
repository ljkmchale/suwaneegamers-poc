import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { readContent, writeContent } from "@/lib/contentFiles";
import type { WarcraftHub, WarcraftPlayer } from "@/lib/wowForever";

const document = "wow-forever.json";
const armoryOrigin = "https://worldofwarcraft.blizzard.com";
const armoryPath = "/en-us/forever/us/armory/character/";
const imagePath = "/media/images/wow-forever/characters";
const imageDirectory = path.join(import.meta.dirname, "..", imagePath);

type ArmoryCharacter = {
  slug?: string;
  name?: string;
  surname?: string;
  render?: { foreground?: { url?: string } };
};

function slugify(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "-");
}

async function fetchOfficial(url: URL) {
  const response = await fetch(url, {
    redirect: "error",
    cache: "no-store",
    headers: { "Cache-Control": "no-cache" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Blizzard returned HTTP ${response.status}`);
  return response;
}

async function fetchPortrait(player: WarcraftPlayer) {
  const slug = slugify(player.character);
  const armory = new URL(player.armoryUrl || armoryPath + encodeURIComponent(slug), armoryOrigin);
  if (armory.origin !== armoryOrigin || !armory.pathname.startsWith(armoryPath)) {
    throw new Error("Expected an official Blizzard Forever US Armory profile");
  }
  const html = await (await fetchOfficial(armory)).text();
  const modelJson = html.match(/<script id="model">\s*(?:window\.)?model\s*=\s*([\s\S]*?)\s*;?\s*<\/script>/)?.[1];
  if (!modelJson) throw new Error("Armory profile data unavailable");
  const model = JSON.parse(modelJson) as {
    reactMounts?: { id: string; initialState?: { character?: ArmoryCharacter } }[];
  };
  const character = model.reactMounts?.find(mount => mount.id === "character-profile-mount")?.initialState?.character;
  if (!character?.name || character.slug?.toLowerCase() !== slug
      || slugify([character.name, character.surname].filter(Boolean).join(" ")) !== slug) {
    throw new Error("Armory character identity could not be confirmed");
  }
  const source = new URL(character.render?.foreground?.url ?? "");
  if (source.origin !== "https://render.worldofwarcraft.com"
      || !/^\/forever-us\/character\/(?:\d+\/)?\d+\/\d+-main-raw\.png$/.test(source.pathname)) {
    throw new Error("Character-specific Blizzard render unavailable");
  }
  const response = await fetchOfficial(source);
  const raw = Buffer.from(await response.arrayBuffer());
  const trimmed = await sharp(raw).trim().png().toBuffer({ resolveWithObject: true });
  if (trimmed.info.channels !== 4 || trimmed.info.height < 100 || trimmed.info.width < 50) {
    throw new Error("Blizzard render has unexpected dimensions or transparency");
  }
  const portrait = await sharp(trimmed.data)
    .resize(312, 382, { fit: "contain", background: "#00000000" })
    .extend({ top: 44, bottom: 44, left: 36, right: 36, background: "#00000000" })
    .webp({ quality: 90 })
    .toBuffer();
  const hash = createHash("sha256").update(portrait).digest("hex").slice(0, 16);
  return { filename: `${slug.replace(/[^a-z0-9-]/g, "")}-armory-${hash}.webp`, portrait };
}

async function refreshPortraits() {
  const initial = readContent<WarcraftHub>(document);
  const players = initial.groups?.flatMap(group => group.players) ?? initial.players;
  const named = players.filter(player => player.character.trim());
  const results = await Promise.allSettled(named.map(async player => {
    const { filename, portrait } = await fetchPortrait(player);
    const file = path.join(imageDirectory, filename);
    const existing = await readFile(file).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (!existing?.equals(portrait)) {
      const temporary = path.join(imageDirectory, `.${randomUUID()}.tmp`);
      try {
        await mkdir(imageDirectory, { recursive: true });
        await writeFile(temporary, portrait);
        await rename(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
    }
    return `${imagePath}/${filename}`;
  }));

  // Merge into the current document after network I/O so concurrent edits to
  // ownership, stats, or other fields survive the refresh.
  const current = readContent<WarcraftHub>(document);
  const targets = [...current.players, ...current.groups?.flatMap(group => group.players) ?? []];
  let changed = false;
  for (const [index, result] of results.entries()) {
    const player = named[index];
    if (result.status === "rejected") {
      console.warn(`${player.character}: pending · ${String(result.reason)}`);
      process.exitCode = 1;
      continue;
    }
    const matches = targets.filter(target =>
      slugify(target.character) === slugify(player.character)
      && target.armoryUrl === player.armoryUrl && target.image === player.image);
    for (const target of matches) {
      if (target.image === result.value) continue;
      target.image = result.value;
      changed = true;
    }
    console.log(`${player.character}: ${matches.length ? result.value : "roster entry changed during refresh"}`);
  }
  if (changed) writeContent(document, current);
}

refreshPortraits().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
