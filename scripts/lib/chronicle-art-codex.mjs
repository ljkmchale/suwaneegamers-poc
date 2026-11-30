import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { resolveArtRunner } from "./chronicle-art-runner.mjs";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WORK = path.join(root, "artwork-drafts", "chronicle-queue", ".work");
const MODEL = process.env.CODEX_ART_MODEL?.trim();
const CODEX_HOME = process.env.CODEX_HOME?.trim() || path.join(os.homedir(), ".codex");
export class LimitError extends Error {}
const codexBin = () => resolveArtRunner({ override: process.env.CODEX_ART_BIN, localAppData: process.env.LOCALAPPDATA });
export function runCodex({ prompt, schema, images = [], timeoutMs, tag }) {
  fs.mkdirSync(WORK, { recursive: true });
  const schemaFile = path.join(WORK, `${tag}.schema.json`);
  const outFile = path.join(WORK, `${tag}.out.json`);
  fs.writeFileSync(schemaFile, JSON.stringify(schema));
  fs.rmSync(outFile, { force: true });
  const args = [
    "exec", ...(MODEL ? ["-m", MODEL] : []),
    // The elevated Windows sandbox from the user's config cannot start from a
    // scheduled task; the unelevated one still confines the run read-only.
    "-c", 'windows.sandbox="unelevated"',
    "--sandbox", "read-only",
    "--skip-git-repo-check",
    "-C", root,
    "--output-schema", schemaFile,
    "-o", outFile,
    ...images.flatMap((image) => ["-i", image]),
  ];
  const started = Date.now();
  const result = spawnSync(codexBin(), args, {
    input: prompt,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CODEX_HOME },
    windowsHide: true,
  });
  const transcript = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  fs.writeFileSync(path.join(WORK, `${tag}.log`), transcript);
  if (/usage limit|rate.?limit|quota|too many requests|429/i.test(transcript) && !fs.existsSync(outFile)) {
    throw new LimitError("Codex reports the ChatGPT plan limit is reached");
  }
  if (result.error || result.status !== 0 || !fs.existsSync(outFile)) {
    const detail = result.error?.message ?? transcript.split("\n").filter((l) => /error/i.test(l)).slice(-3).join(" | ");
    throw new Error(`codex exec failed (${result.status ?? "no exit"}): ${detail || "no output"}`.slice(0, 600));
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(outFile, "utf8"));
  } catch {
    throw new Error("codex returned a message that is not valid JSON");
  }
  const sessionId = /session id:\s*([0-9a-f-]{20,})/i.exec(transcript)?.[1] ?? null;
  return { parsed, sessionId, started };
}

