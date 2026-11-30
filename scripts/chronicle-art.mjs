// Chronicle art queue: drafts a session hero image for each new chapter of the
// five Living Chronicles with Codex (ChatGPT subscription, per-campaign skill),
// then publishes automatically only after self-review AND independent A2A review pass
// (CHRONICLE_ART_AUTO_APPROVE=0 pauses automatic publishing).
//
//   node scripts/chronicle-art.mjs scan                       what would be drafted (spends nothing)
//   node scripts/chronicle-art.mjs run [--campaign id] [--chapter n] [--limit n] [--no-settle]
//   node scripts/chronicle-art.mjs review <campaign> <n>      independently review an existing draft
//   node scripts/chronicle-art.mjs list                       draft processing status
//   node scripts/chronicle-art.mjs approve <campaign> <n> [--force]
//   node scripts/chronicle-art.mjs reject  <campaign> <n> [--note "why"]
//   node scripts/chronicle-art.mjs retry   <campaign> <n>     forget a decision so it is redrafted
//
// Scheduled as the user-level task "SuwaneeGamers Chronicle Art" (see
// scripts/chronicle-art.cmd). It is NOT a content-scheduler job: that scheduler
// runs as LocalSystem under NSSM and cannot see the Codex login in ~/.codex.
//
// Gates, in order: the chapter is newer than the latest imaged one, its notes
// are real (length) and settled (unchanged since the last scan), Codex proposes a
// scene whose evidence quotes are verified verbatim against the notes, and no
// character the skill requires a portrait for is missing. Only then is an image
// generated, self-reviewed by Codex against the skill's rules, and parked in
// artwork-drafts/chronicle-queue/ (git-ignored, never served).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { runCodex, LimitError } from "./lib/chronicle-art-codex.mjs";
import { reviewDraft, autoPublishable, collectReviewedDraft, retryDue, scheduleRetry, pendingChapter } from "./lib/chronicle-art-review.mjs";
import { resolveArtRunner } from "./lib/chronicle-art-runner.mjs";
import {
  CAMPAIGNS,
  readChapters,
  readSessionImages,
  highestImaged,
  assessNotes,
  recentPublishedCasts,
  chooseScene,
  checkScene,
  verifyBrief,
  slugify,
  asciiFold,
} from "./lib/chronicle-art-notes.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const QUEUE = path.join(root, "artwork-drafts", "chronicle-queue");
const WORK = path.join(QUEUE, ".work");
const LEDGER = path.join(QUEUE, "queue.json");
const LOCK = path.join(QUEUE, ".lock");

const SETTLE_HOURS = Number(process.env.CHRONICLE_ART_SETTLE_HOURS ?? 12);
const DEFAULT_LIMIT = Number(process.env.CHRONICLE_ART_LIMIT ?? 2);
const AUTO_APPROVE = !["0", "false", "off"].includes(String(process.env.CHRONICLE_ART_AUTO_APPROVE ?? "1").toLowerCase());
const CODEX_HOME = process.env.CODEX_HOME?.trim() || path.join(os.homedir(), ".codex");

const stamp = () => new Date().toISOString();
const log = (message) => console.log(`[${stamp()}] ${message}`);

// --- ledger ------------------------------------------------------------------
function loadLedger() {
  try {
    return JSON.parse(fs.readFileSync(LEDGER, "utf8"));
  } catch {
    return { seen: {}, items: {} };
  }
}

function saveLedger(ledger) {
  fs.mkdirSync(QUEUE, { recursive: true });
  const tmp = `${LEDGER}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2));
  fs.renameSync(tmp, LEDGER);
}

function withLock(fn) {
  fs.mkdirSync(QUEUE, { recursive: true });
  try {
    const age = Date.now() - fs.statSync(LOCK).mtimeMs;
    if (age > 90 * 60_000) {
      // Two chapters with bounded generation/review can exceed 90 minutes.
      // Never steal the lock from a still-running queue process.
      const owner = Number(fs.readFileSync(LOCK, "utf8"));
      let alive = false;
      if (Number.isInteger(owner) && owner > 0) {
        try { process.kill(owner, 0); alive = true; }
        catch (error) { alive = error.code !== "ESRCH"; }
      }
      if (!alive) fs.rmSync(LOCK, { force: true });
    }
  } catch {
    // no lock
  }
  let fd;
  try {
    fd = fs.openSync(LOCK, "wx");
  } catch {
    throw new Error("another chronicle-art run is in progress (artwork-drafts/chronicle-queue/.lock)");
  }
  fs.writeSync(fd, String(process.pid));
  fs.closeSync(fd);
  const release = () => fs.rmSync(LOCK, { force: true });
  let result;
  try {
    result = fn();
  } catch (error) {
    release();
    throw error;
  }
  if (result && typeof result.then === "function") return result.finally(release);
  release();
  return result;
}

const itemKey = (campaign, key) => `${campaign.id}/${key}`;
const itemDir = (campaign, key) => path.join(QUEUE, campaign.id, `session-${key}`);

// --- skills ------------------------------------------------------------------
const skillDir = (campaign) => path.join(CODEX_HOME, "skills", campaign.skill);

/** Changes when portraits/rules change, so a "blocked" chapter is retried only then. */
function skillFingerprint(campaign) {
  const hash = crypto.createHash("sha256");
  for (const sub of ["assets", "references"]) {
    const dir = path.join(skillDir(campaign), sub);
    let names = [];
    try {
      names = fs.readdirSync(dir).sort();
    } catch {
      // missing
    }
    for (const name of names) {
      const stat = fs.statSync(path.join(dir, name));
      hash.update(`${sub}/${name}:${stat.size}:${Math.floor(stat.mtimeMs)}\n`);
    }
  }
  return hash.digest("hex").slice(0, 16);
}

function usablePortrait(campaign, name) {
  if (!name || /candidate|superseded|^\.|[\\/]/.test(name)) return null;
  const file = path.join(skillDir(campaign), "assets", name);
  return fs.existsSync(file) ? file : null;
}

// --- codex -------------------------------------------------------------------
function codexBin() {
  return resolveArtRunner({ override: process.env.CODEX_ART_BIN, localAppData: process.env.LOCALAPPDATA });
}

const BRIEF_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["moment", "action", "location", "evidence", "participants", "heldObjects",
    "conditions", "relativeHeights", "missingPortraits", "titleSlug"],
  properties: {
    moment: { type: "string" },
    action: { type: "string" },
    location: { type: "string" },
    evidence: { type: "array", items: { type: "string" } },
    participants: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "species", "doing", "referencePortrait"],
        properties: {
          name: { type: "string" },
          species: { type: "string" },
          doing: { type: "string" },
          referencePortrait: { type: ["string", "null"] },
        },
      },
    },
    heldObjects: { type: "array", items: { type: "string" } },
    conditions: { type: "string" },
    relativeHeights: { type: "string" },
    missingPortraits: { type: "array", items: { type: "string" } },
    titleSlug: { type: "string" },
  },
};

const SCENE_OPTIONS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["decline", "scenes"],
  properties: {
    decline: { type: ["string", "null"] },
    scenes: { type: "array", items: BRIEF_SCHEMA },
  },
};

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["passed", "summary", "failures", "regenerated"],
  properties: {
    passed: { type: "boolean" },
    summary: { type: "string" },
    failures: { type: "array", items: { type: "string" } },
    regenerated: { type: "boolean" },
  },
};


function findGeneratedImage(sessionId, startedMs) {
  const base = path.join(CODEX_HOME, "generated_images");
  const candidates = [];
  const dirs = sessionId ? [path.join(base, sessionId)] : [];
  for (const dir of dirs) {
    try {
      for (const name of fs.readdirSync(dir)) candidates.push(path.join(dir, name));
    } catch {
      // not created
    }
  }
  const images = candidates
    .filter((file) => /\.(png|webp|jpe?g)$/i.test(file))
    .map((file) => ({ file, mtime: fs.statSync(file).mtimeMs }))
    .filter((entry) => entry.mtime >= startedMs - 5000)
    .sort((a, b) => b.mtime - a.mtime);
  return images[0]?.file ?? null;
}

// --- prompts -----------------------------------------------------------------
function briefPrompt(campaign, chapter, chapterFile, recentCasts) {
  const recentNames = [...new Set(recentCasts.flat().map(person => person.name))];
  return [
    `Use the ${campaign.skill} skill. This is step 1 of 2 for ${campaign.name}, session ${chapter.number}: propose scene options only. Do NOT generate any image and do NOT edit any file.`,
    ``,
    `The complete notes for this one session are in ${path.relative(root, chapterFile)} (an exact extract of the canonical player notes). Read it completely, and read the skill's references/character-and-review-rules.md completely, before answering.`,
    ``,
    `Return TWO to FOUR distinct, visually strong moments explicitly documented in these notes, each as a complete candidate scene brief. The script will pick one to illustrate. Use different focal characters and different events where supported. Return one scene if the notes support only one.`,
    `Recent published artwork with known casts featured: ${recentNames.join(", ") || "no recorded cast"}. Look for documented actions by other characters as well. Keep the actual action owners and exclude unnecessary background characters.`,
    `- Prefer a documented moment with a minimal cast whose required approved portraits already exist in the skill's assets/. Inspect that directory before selecting the scene. If a candidate needs unavailable portraits, first look for another well-supported moment using available references; never invent or promote a portrait.`,
    `- evidence: at least two quotes copied VERBATIM from the notes (each at least 8 words, exact wording) that establish the moment, who acts, and the held objects. Do not paraphrase.`,
    `- participants: a closed list of only the characters in the frame, using the same canonical names as the skill. Include species, what each is doing, and referencePortrait set to the exact file name from the skill's assets/ folder (or null when none exists). Never use files marked candidate or superseded.`,
    `- missingPortraits: ONLY characters for whom the skill's rules require an approved portrait reference that does not exist in assets/. Use [] when the skill allows drawing the character from the notes' described appearance.`,
    `- Equipment and appearance must follow the timeline in the skill's rules for THIS session, not later sessions.`,
    `- decline: null when returning scenes. If the notes contain no moment documented well enough to draw faithfully, give a one-sentence reason and return an empty scenes array.`,
    `- titleSlug: 3-6 lowercase words naming the moment.`,
    ``,
    `Reply with JSON only, matching the provided schema.`,
  ].join("\n");
}

function imagePrompt(campaign, chapter, brief) {
  return [
    `Use the ${campaign.skill} skill. This is step 2 of 2 for ${campaign.name}, session ${chapter.number} (${chapter.title}). The scene has been chosen and verified against the notes; do not choose a different one.`,
    ``,
    `Generate exactly ONE image with the built-in image_gen tool, 16:9 landscape, painterly fantasy illustration in the established style of this campaign's chronicle art. No text, captions, logos or watermarks. Do NOT edit any repository file.`,
    ``,
    `Scene brief (JSON):`,
    JSON.stringify({ moment: brief.moment, action: brief.action, location: brief.location,
      participants: brief.participants, heldObjects: brief.heldObjects, conditions: brief.conditions,
      relativeHeights: brief.relativeHeights }, null, 2),
    ``,
    `The attached images are the approved portraits for the characters who have one; use each only for that character's face, coloration and stable physical design. State identities, species and relative heights explicitly in the image prompt. Keep the cast exactly the participants listed.`,
    ``,
    `After generating, inspect the actual bitmap against EVERY review gate in the skill's references/character-and-review-rules.md (documented moment, closed cast, recognisable identities, species and scale, action owner, session-correct equipment and conditions, no invented props, anatomy, no text). If it fails any gate, regenerate once with a focused correction and inspect again. Reply with JSON only: passed, a one-sentence summary, failures (gate names that still fail, [] if passed) and regenerated.`,
  ].join("\n");
}

// --- core steps --------------------------------------------------------------
async function draftChapter(campaign, chapter, ledger) {
  const key = itemKey(campaign, chapter.key);
  const dir = itemDir(campaign, chapter.key);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(WORK, { recursive: true });
  const prior = ledger.items[key] ?? {};
  const attempts = (prior.attempts ?? 0) + 1;
  const base = { hash: chapter.hash, title: chapter.title, attempts, retryCycles: prior.retryCycles ?? 0, updated: stamp() };

  const chapterFile = path.join(WORK, `${campaign.id}-${chapter.key}.txt`);
  // ASCII-folded: Codex's Windows shell turns curly quotes into "ƒ?o", which
  // would make its verbatim evidence quotes unverifiable.
  fs.writeFileSync(
    chapterFile,
    asciiFold(`${campaign.name} - session ${chapter.number}: ${chapter.title}\n\n${chapter.body}\n`),
  );

  const recentCasts = recentPublishedCasts(readSessionImages(root, campaign), ledger.items, campaign.id, chapter.number, chapterKey => {
    try {
      return JSON.parse(fs.readFileSync(path.join(itemDir(campaign, chapterKey), "brief.json"), "utf8"));
    } catch {
      return null;
    }
  });

  // Step 1: verify alternatives before drawing one for generation.
  log(`${key}: considering scenes from ${chapter.words} words of notes`);
  const step1 = runCodex({
    prompt: briefPrompt(campaign, chapter, chapterFile, recentCasts) + (prior.independentReview?.verdict === "needs-revision"
      ? `\nA previous draft failed independent review: ${JSON.stringify(prior.independentReview)}. Propose simpler documented compositions that avoid these defects; keep all evidence and portrait requirements.` : ""),
    schema: SCENE_OPTIONS_SCHEMA,
    timeoutMs: 12 * 60_000,
    tag: `${campaign.id}-${chapter.key}-brief`,
  });
  const options = step1.parsed.scenes.slice(0, 4).map(scene =>
    checkScene(scene, chapter.body, name => usablePortrait(campaign, name)));
  const eligible = options.filter(option => option.status === "eligible");
  if (!eligible.length) {
    const blocked = options.find(option => option.status === "blocked");
    if (blocked) return { ...base, ...blocked, skillFingerprint: skillFingerprint(campaign) };
    const reason = options.map(option => option.reason).join("; ") || step1.parsed.decline || "no scene proposed";
    return { ...base, status: "declined", reason };
  }
  const brief = chooseScene(eligible.map(option => option.brief), recentCasts);
  const { portraits } = eligible.find(option => option.brief === brief);
  fs.writeFileSync(path.join(dir, "brief.json"), JSON.stringify(brief, null, 2));
  log(`${key}: selected ${brief.titleSlug} from ${eligible.length} eligible scene(s); cast: ${brief.participants.map(person => person.name).join(", ")}`);

  // Each revision is generated in a new session, then independently reviewed.
  const result = await collectReviewedDraft({
    generate: async (revision, findings) => {
      log(`${key}: generating draft ${revision + 1} with ${portraits.length} portrait(s)`);
      const correction = findings ? `\nIndependent reviewer findings (fix these without changing the documented scene):\n${JSON.stringify(findings)}` : "";
      const step2 = runCodex({
        prompt: imagePrompt(campaign, chapter, brief) + correction,
        schema: REVIEW_SCHEMA, images: portraits,
        timeoutMs: 20 * 60_000, tag: `${campaign.id}-${chapter.key}-image-${revision}`,
      });
      const generated = findGeneratedImage(step2.sessionId, step2.started);
      if (!generated) throw new Error("Codex finished but no generated image was found");
      const draft = path.join(dir, `draft-${Date.now()}-${revision}.png`);
      fs.copyFileSync(generated, draft);
      return { draft: path.relative(root, draft).replaceAll("\\", "/"), selfReview: step2.parsed };
    },
    review: draft => reviewDraft({ campaignId: campaign.id, chapterKey: chapter.key, draft: path.resolve(root, draft) }),
    record: history => fs.writeFileSync(path.join(dir, "independent-reviews.json"), JSON.stringify(history, null, 2)),
  });
  fs.writeFileSync(path.join(dir, "review.json"), JSON.stringify(result.selfReview, null, 2));
  return {
    ...base, ...result, status: "drafted",
    slug: slugify(brief.titleSlug, `session-${chapter.key}`), moment: brief.moment, attempts,
  };
}

function eligible(campaign, chapter, ledger, { settle, explicit }) {
  const key = itemKey(campaign, chapter.key);
  const notes = assessNotes(chapter);
  if (!notes.real) return { ok: false, why: `notes not ready: ${notes.reason}` };
  const item = ledger.items[key];
  if (item) {
    if (["approved", "rejected"].includes(item.status)) return { ok: false, why: item.status };
    if (!explicit && item.hash === chapter.hash && !retryDue(item)) {
      return { ok: false, why: `automatic retry scheduled ${item.retryAfter}` };
    }
  }
  if (settle && !explicit) {
    const seen = ledger.seen[key];
    const ageHours = seen?.hash === chapter.hash ? (Date.now() - Date.parse(seen.since)) / 3_600_000 : 0;
    if (ageHours < SETTLE_HOURS) {
      return { ok: false, why: `notes still settling (unchanged ${ageHours.toFixed(1)}h of ${SETTLE_HOURS}h)` };
    }
  }
  return { ok: true, why: notes.reason };
}

function candidates(ledger, opts) {
  const out = [];
  for (const campaign of CAMPAIGNS) {
    if (opts.campaign && campaign.id !== opts.campaign) continue;
    let chapters;
    try {
      chapters = readChapters(root, campaign);
    } catch (error) {
      out.push({ campaign, error: `cannot read notes: ${error.message}` });
      continue;
    }
    const imaged = highestImaged(root, campaign);
    for (const chapter of chapters) {
      const pending = ledger.items[itemKey(campaign, chapter.key)];
      if (opts.chapter ? chapter.number !== opts.chapter : !pendingChapter(chapter.number, imaged, pending)) continue;
      // Record when this exact text was first seen so it can settle.
      const key = itemKey(campaign, chapter.key);
      if (ledger.seen[key]?.hash !== chapter.hash) ledger.seen[key] = { hash: chapter.hash, since: stamp() };
      out.push({ campaign, chapter, ...eligible(campaign, chapter, ledger, { settle: opts.settle, explicit: Boolean(opts.chapter) }) });
    }
  }
  return out;
}

function waitingCount(ledger) {
  return Object.values(ledger.items).filter((item) => item.status === "drafted").length;
}

// --- review page --------------------------------------------------------------
function writeReviewPage(ledger) {
  const escape = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const waiting = Object.entries(ledger.items).filter(([, item]) => item.status === "drafted");
  const cards = waiting.map(([key, item]) => {
    const [campaignId, chapterKey] = key.split("/");
    const flag = item.selfReview?.passed === false
      ? `<p class="warn">Codex self-review FAILED: ${escape(item.selfReview.failures.join(", "))}</p>`
      : `<p class="ok">Codex self-review passed${item.selfReview?.regenerated ? " (after one regeneration)" : ""}.</p>`;
    const independent = item.independentReview;
    const independentFlag = `<p class="${independent?.verdict === "pass" ? "ok" : "warn"}">Independent review: ${escape(independent?.verdict ?? "not reviewed")} — ${escape(independent?.summary ?? "Automatic retry pending")}</p><ul>${(independent?.findings ?? []).map(f => `<li>${escape(f)}</li>`).join("")}</ul>`;
    return `<section><h2>${escape(campaignId)} - session ${escape(chapterKey)}: ${escape(item.title)}</h2>
<img src="../../${escape(item.draft)}" alt="">
<p><b>Scene:</b> ${escape(item.moment)}</p>${flag}${independentFlag}
<p>Next automatic attempt: ${escape(item.retryAfter ?? "next scheduled run")}</p></section>`;
  });
  const html = `<!doctype html><meta charset="utf-8"><title>Chronicle art drafts</title>
<style>body{font:15px system-ui;background:#14110f;color:#eee;max-width:1100px;margin:2rem auto;padding:0 1rem}
section{border:1px solid #4a3f35;border-radius:8px;padding:1rem;margin:1.5rem 0}img{width:100%;border-radius:6px}
code{background:#000;padding:.15rem .4rem;border-radius:4px}.warn{color:#ffb4a8}.ok{color:#b6e3a3}</style>
<h1>Chronicle artwork automatic processing (${waiting.length})</h1><p>No human review required. Only verified artwork publishes; unresolved drafts retry automatically.</p>${cards.join("\n") || "<p>Nothing waiting.</p>"}`;
  fs.writeFileSync(path.join(QUEUE, "review.html"), html);
}

// --- commands ----------------------------------------------------------------
function parseArgs(argv) {
  const opts = { settle: true, force: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--campaign") opts.campaign = argv[++i];
    else if (arg === "--chapter") opts.chapter = Number(argv[++i]);
    else if (arg === "--limit") opts.limit = Number(argv[++i]);
    else if (arg === "--note") opts.note = argv[++i];
    else if (arg === "--no-settle") opts.settle = false;
    else if (arg === "--force") opts.force = true;
    else rest.push(arg);
  }
  return { opts, rest };
}

function cmdScan(opts) {
  const ledger = loadLedger();
  const found = candidates(ledger, opts);
  saveLedger(ledger);
  if (!found.length) console.log("No chapters newer than the latest imaged session.");
  for (const row of found) {
    if (row.error) console.log(`${row.campaign.id}: ${row.error}`);
    else console.log(`${row.campaign.id} session ${row.chapter.number} (${row.chapter.title}): ${row.ok ? "READY to draft - " : "skipped - "}${row.why}`);
  }
  console.log(`Unpublished drafts in automatic processing: ${waitingCount(ledger)}`);
}

async function cmdRun(opts) {
  await withLock(async () => {
    const ledger = loadLedger();
    const limit = opts.limit ?? DEFAULT_LIMIT;
    log(`Codex runner: ${codexBin()}`);
    const ready = candidates(ledger, opts).filter((row) => row.ok)
      .sort((a, b) => (ledger.items[itemKey(a.campaign, a.chapter.key)]?.updated ?? "").localeCompare(
        ledger.items[itemKey(b.campaign, b.chapter.key)]?.updated ?? ""));
    saveLedger(ledger);
    if (!ready.length) log("Nothing ready to draft.");
    let done = 0;
    for (const row of ready) {
      if (done >= limit) break;
      const key = itemKey(row.campaign, row.chapter.key);
      try {
        const prior = ledger.items[key];
        // Retry unavailable reviews on the existing bitmap, avoiding an unnecessary
        // generation. Visible defects or changed notes get a new scene/draft.
        if (prior?.status === "drafted" && prior.hash === row.chapter.hash
          && fs.existsSync(path.resolve(root, prior.draft ?? "missing-draft"))
          && prior.selfReview?.passed === true && prior.independentReview?.verdict !== "needs-revision") {
          ledger.items[key] = { ...prior, updated: stamp() };
          try {
            ledger.items[key].independentReview = await reviewDraft({ campaignId: row.campaign.id,
              chapterKey: row.chapter.key, draft: path.resolve(root, prior.draft) });
          } catch (error) {
            ledger.items[key].independentReview = { verdict: "unable-to-verify", summary: "Automatic review will retry.", findings: [error.message] };
          }
          if (ledger.items[key].independentReview.verdict === "needs-revision") {
            ledger.items[key] = await draftChapter(row.campaign, row.chapter, ledger);
          }
        } else ledger.items[key] = await draftChapter(row.campaign, row.chapter, ledger);
        log(`${key}: ${ledger.items[key].status}${ledger.items[key].reason ? ` - ${ledger.items[key].reason}` : ""}`);
        // Both reviews must pass, and the reviewed bitmap must still match.
        // Missing, failed, or unavailable reviews retry automatically after backoff.
        if (AUTO_APPROVE && ledger.items[key].status === "drafted" && autoPublishable(ledger.items[key], root)) {
          saveLedger(ledger);
          try {
            await publishDraft(ledger, row.campaign.id, row.chapter.number);
          } catch (error) {
            log(`${key}: auto-approve failed, left in the queue - ${error.message}`);
            process.exitCode = 1;
          }
        }
      } catch (error) {
        process.exitCode = 1;
        if (error instanceof LimitError) {
          log(`${key}: ${error.message}; stopping until the next run.`);
          saveLedger(ledger);
          break;
        }
        const prior = ledger.items[key] ?? {};
        ledger.items[key] = {
          status: "failed", hash: row.chapter.hash, title: row.chapter.title,
          retryCycles: prior.retryCycles ?? 0, attempts: (prior.attempts ?? 0) + 1, reason: error.message, updated: stamp(),
        };
        log(`${key}: failed - ${error.message}`);
      }
      if (ledger.items[key] && !["approved", "rejected"].includes(ledger.items[key].status)) {
        ledger.items[key] = scheduleRetry({ ...ledger.items[key],
          retryCycles: ledger.items[key].retryCycles ?? 0 });
        log(`${key}: unpublished; next automatic attempt ${ledger.items[key].retryAfter}`);
      }
      done += 1;
      saveLedger(ledger);
    }
    writeReviewPage(ledger);
    if (Object.values(ledger.items).some(item => item.status === "failed")) process.exitCode = 1;
    log(`Processed ${done}; ${waitingCount(ledger)} unpublished. Status: artwork-drafts/chronicle-queue/review.html`);
  });
}

function cmdList() {
  const ledger = loadLedger();
  for (const [key, item] of Object.entries(ledger.items)) {
    console.log(`${key}\t${item.status}\t${item.title ?? ""}\t${item.reason ?? item.moment ?? ""}`);
  }
}

function findItem(ledger, campaignId, number) {
  const campaign = CAMPAIGNS.find((c) => c.id === campaignId);
  if (!campaign) throw new Error(`unknown campaign "${campaignId}" (${CAMPAIGNS.map((c) => c.id).join(", ")})`);
  const key = itemKey(campaign, String(number).padStart(2, "0"));
  return { campaign, key, item: ledger.items[key] };
}

/** Publish one drafted image. The caller holds the queue lock and owns `ledger`. */
async function publishDraft(ledger, campaignId, number, opts = {}) {
  const { default: sharp } = await import("sharp");
  sharp.cache(false);
  {
    const { campaign, key, item } = findItem(ledger, campaignId, number);
    if (!item || item.status !== "drafted") throw new Error(`${key} is not a draft awaiting approval`);
    const chapterKey = key.split("/")[1];
    const chapter = readChapters(root, campaign).find((c) => c.key === chapterKey);
    if (!chapter) throw new Error(`${key}: chapter no longer exists in the notes`);
    const brief = JSON.parse(fs.readFileSync(path.join(itemDir(campaign, chapterKey), "brief.json"), "utf8"));
    if (chapter.hash !== item.hash && !opts.force) {
      const problems = verifyBrief(brief, chapter.body);
      if (problems.length) throw new Error(`notes changed since drafting and the scene no longer verifies (${problems[0]}). Use retry, or --force.`);
    }

    const imagesDir = path.join(root, "apps", "web", "media", "images", "chronicles", campaign.id);
    fs.mkdirSync(imagesDir, { recursive: true });
    let version = 1;
    let name;
    do {
      name = `session-${chapterKey}-${item.slug}-v${version++}.webp`;
    } while (fs.existsSync(path.join(imagesDir, name)));
    await sharp(path.join(root, item.draft))
      .resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(imagesDir, name));

    const mapFile = path.join(root, campaign.dir, "session-images.json");
    const map = JSON.parse(fs.readFileSync(mapFile, "utf8"));
    const url = `/media/images/chronicles/${campaign.id}/${name}`;
    map[chapterKey] = url;
    fs.writeFileSync(mapFile, `${JSON.stringify(map, null, 2)}\n`);

    const build = spawnSync(process.execPath, [path.join(root, campaign.dir, "build-chronicle.mjs")], { cwd: root, encoding: "utf8" });
    if (build.status !== 0) throw new Error(`chronicle build failed: ${build.stderr || build.stdout}`);
    const served = path.join(root, "content", "chronicles", campaign.served);
    fs.copyFileSync(path.join(root, campaign.dir, campaign.output), served);
    if (!fs.readFileSync(served, "utf8").includes(url)) throw new Error(`published chronicle does not reference ${url}`);

    ledger.items[key] = { ...item, status: "approved", published: url, approved: stamp(),
      publishedCast: brief.participants.map(({ name, referencePortrait }) => ({ name, referencePortrait })) };
    saveLedger(ledger);
    writeReviewPage(ledger);
    const audit = spawnSync(process.execPath, [path.join(root, "scripts", "audit-local-images.mjs")], { cwd: root, encoding: "utf8" });
    console.log(`Published ${url}\nChronicle: /campaigns/${campaign.id}/chronicle (content/chronicles/${campaign.served})`);
    console.log(audit.status === 0 ? "Image audit passed." : `Image audit FAILED:\n${audit.stdout}${audit.stderr}`);
  }
}

async function cmdReview(campaignId, number) {
  await withLock(async () => {
    const ledger = loadLedger();
    const { key, item } = findItem(ledger, campaignId, number);
    if (!item?.draft) throw new Error(`${key}: no draft to review`);
    const result = await reviewDraft({ campaignId, chapterKey: key.split("/")[1], draft: path.resolve(root, item.draft) });
    ledger.items[key] = { ...item, independentReview: result };
    saveLedger(ledger);
    writeReviewPage(ledger);
    console.log(JSON.stringify(result, null, 2));
  });
}

async function cmdApprove(campaignId, number, opts) {
  await withLock(async () => publishDraft(loadLedger(), campaignId, number, opts));
}

function cmdReject(campaignId, number, opts) {
  withLock(() => {
    const ledger = loadLedger();
    const { key, item } = findItem(ledger, campaignId, number);
    if (!item) throw new Error(`${key} is not in the queue`);
    ledger.items[key] = { ...item, status: "rejected", note: opts.note ?? "", rejected: stamp() };
    saveLedger(ledger);
    writeReviewPage(ledger);
    console.log(`${key} rejected. Use "retry ${campaignId} ${number}" to draft it again.`);
  });
}

function cmdRetry(campaignId, number) {
  withLock(() => {
    const ledger = loadLedger();
    const { key } = findItem(ledger, campaignId, number);
    delete ledger.items[key];
    saveLedger(ledger);
    writeReviewPage(ledger);
    console.log(`${key} cleared; it will be drafted on the next run.`);
  });
}

const [command, ...argv] = process.argv.slice(2);
const { opts, rest } = parseArgs(argv);
try {
  if (command === "scan") cmdScan(opts);
  else if (command === "run") await cmdRun(opts);
  else if (command === "list") cmdList();
  else if (command === "review") await cmdReview(rest[0], Number(rest[1]));
  else if (command === "approve") await cmdApprove(rest[0], Number(rest[1]), opts);
  else if (command === "reject") cmdReject(rest[0], Number(rest[1]), opts);
  else if (command === "retry") cmdRetry(rest[0], Number(rest[1]));
  else {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 11).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error(`[${stamp()}] ${error.message}`);
  process.exitCode = 1;
}
