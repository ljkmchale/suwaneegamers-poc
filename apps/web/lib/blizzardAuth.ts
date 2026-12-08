import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import { contentDir } from "@/lib/contentFiles";
type BattleNet = { id: string; secret: string };

export function blizzardCredentials(): BattleNet | undefined {
  let id = process.env.BLIZZARD_CLIENT_ID;
  let secret = process.env.BLIZZARD_CLIENT_SECRET;
  if (!id || !secret) {
    try {
      // The app runs under apps/web; the developer credentials live in the workspace root.
      const envPath = join(/*turbopackIgnore: true*/ dirname(contentDir()), ".env.local");
      const file = parseEnv(readFileSync(/*turbopackIgnore: true*/ envPath, "utf8"));
      id ??= file.BLIZZARD_CLIENT_ID;
      secret ??= file.BLIZZARD_CLIENT_SECRET;
    } catch {
      return;
    }
  }
  if (id && secret) return { id, secret };
}

export async function getBlizzardToken(auth: BattleNet): Promise<string> {
  const response = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${auth.id}:${auth.secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Battle.net token request returned ${response.status}`);
  const payload = await response.json() as { access_token?: string };
  if (!payload.access_token) throw new Error("Battle.net token response was empty");
  return payload.access_token;
}
