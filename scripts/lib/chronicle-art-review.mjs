import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const imageHash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
export const REVIEW_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["verdict", "summary", "findings"],
  properties: {
    verdict: { type: "string", enum: ["pass", "needs-revision", "unable-to-verify"] },
    summary: { type: "string" },
    findings: { type: "array", items: { type: "string" } },
  },
};

export function validateReview(value) {
  if (!value || !["pass", "needs-revision", "unable-to-verify"].includes(value.verdict)
    || typeof value.summary !== "string" || !value.summary.trim()
    || !Array.isArray(value.findings) || value.findings.some(f => typeof f !== "string" || !f.trim())
    || (value.verdict === "pass" ? value.findings.length !== 0 : value.findings.length === 0)) {
    throw new Error("Invalid independent review result");
  }
  return value;
}

export function autoPublishable(item, base = root) {
  try {
    const review = validateReview(item.independentReview);
    return item.selfReview?.passed === true && review.verdict === "pass"
      && review.imageSha256 === imageHash(path.resolve(base, item.draft));
  } catch { return false; }
}

// Spend at most one bounded attempt per scheduled day, backing off to weekly
// for persistent failures. Nothing requires a human approval to become eligible.
export function retryDue(item, now = Date.now()) {
  const retryTime = Date.parse(item?.retryAfter);
  return !Number.isFinite(retryTime) || retryTime <= now;
}

export function pendingChapter(number, highestPublished, item) {
  return number > highestPublished || Boolean(item && !["approved", "rejected"].includes(item.status));
}

export function scheduleRetry(item, now = Date.now()) {
  const retryCycles = (item.retryCycles ?? 0) + 1;
  const days = Math.min(7, 2 ** Math.min(retryCycles - 1, 3));
  return { ...item, retryCycles, retryAfter: new Date(now + days * 86400000).toISOString() };
}

export async function collectReviewedDraft({ generate, review, record = () => {} }) {
  const reviewHistory = [];
  let latest;
  for (let revision = 0; revision <= 1; revision++) {
    const generated = await generate(revision, latest?.independentReview);
    let independentReview;
    try { independentReview = validateReview(await review(generated.draft)); }
    catch (error) {
      independentReview = { verdict: "unable-to-verify", summary: "Independent review could not complete.", findings: [error.message] };
    }
    latest = { ...generated, independentReview };
    reviewHistory.push(latest);
    await record(reviewHistory);
    if (independentReview.verdict !== "needs-revision") break;
  }
  return { ...latest, reviewHistory };
}

// A fresh, authenticated loopback worker per review: no public endpoint, persistent
// daemon, shared model conversation, or website deployment is necessary.
export async function reviewDraft(data, { workerPath = path.join(root, "scripts/chronicle-art-reviewer.mjs") } = {}) {
  const token = crypto.randomBytes(32).toString("hex");
  const child = spawn(process.execPath, [workerPath], {
    cwd: root, windowsHide: true, stdio: ["ignore", "ignore", "pipe", "ipc"],
    env: { ...process.env, CHRONICLE_REVIEW_TOKEN: token },
  });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-1000); });
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Reviewer startup timed out")), 15000);
      child.once("message", message => { clearTimeout(timer); resolve(message.port); });
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("exit", () => { clearTimeout(timer); reject(new Error(`Reviewer exited before startup: ${stderr}`)); });
    });
    const base = `http://127.0.0.1:${port}`;
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const cardResponse = await fetch(`${base}/.well-known/agent-card.json`, { headers, signal: AbortSignal.timeout(10000) });
    if (!cardResponse.ok) throw new Error("Reviewer discovery failed");
    const card = await cardResponse.json();
    if (card.protocolVersion !== "0.3.0" || card.url !== `${base}/a2a`
      || !card.skills?.some(skill => skill.id === "chronicle-art-review")) throw new Error("Unexpected reviewer Agent Card");
    const id = crypto.randomUUID();
    const response = await fetch(card.url, {
      method: "POST", headers, signal: AbortSignal.timeout(13 * 60_000),
      body: JSON.stringify({ jsonrpc: "2.0", id, method: "message/send", params: {
        message: { kind: "message", role: "user", messageId: crypto.randomUUID(), parts: [{ kind: "data", data }] },
        configuration: { blocking: true },
      } }),
    });
    const envelope = await response.json();
    if (!response.ok || envelope.id !== id || envelope.error || envelope.result?.status?.state !== "completed") {
      throw new Error(envelope.error?.message ?? "Independent A2A review did not complete");
    }
    const result = envelope.result.artifacts?.[0]?.parts?.[0]?.data;
    validateReview(result);
    if (result.imageSha256 !== imageHash(data.draft)) throw new Error("Reviewer result belongs to a different bitmap");
    return { ...result, taskId: envelope.result.id, protocolVersion: card.protocolVersion };
  } finally {
    child.kill();
  }
}
