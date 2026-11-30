import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createReviewerServer, reviewInput } from "../chronicle-art-reviewer.mjs";
import { autoPublishable, imageHash, validateReview, reviewDraft, collectReviewedDraft, retryDue, scheduleRetry, pendingChapter } from "../lib/chronicle-art-review.mjs";

test("unresolved artwork retries unattended with bounded backoff, including legacy drafts", () => {
  const now = Date.parse("2026-11-20T12:00:00Z");
  let item = { status: "drafted" };
  assert.equal(retryDue(item, now), true);
  assert.equal(retryDue({ retryAfter: "invalid" }, now), true);
  for (const days of [1, 2, 4, 7, 7]) {
    item = scheduleRetry(item, now);
    assert.equal(Date.parse(item.retryAfter) - now, days * 86400000);
    assert.equal(retryDue(item, now), false);
    assert.equal(retryDue(item, Date.parse(item.retryAfter)), true);
  }
});

test("newer published artwork never strands older unresolved sessions", () => {
  for (const status of ["drafted", "failed", "blocked", "declined"]) {
    assert.equal(pendingChapter(37, 38, { status }), true);
  }
  for (const item of [undefined, { status: "approved" }, { status: "rejected" }]) {
    assert.equal(pendingChapter(37, 38, item), false);
  }
  assert.equal(pendingChapter(39, 38), true);
});

test("review findings reach one revision, and an exhausted failure stays held", async () => {
  let generations = 0, reviews = 0, saved = 0;
  const result = await collectReviewedDraft({
    generate: (revision, previous) => {
      generations++;
      if (revision === 1) assert.deepEqual(previous.findings, ["Reverse whip hand"]);
      return { draft: `draft-${revision}.png`, selfReview: { passed: true } };
    },
    review: () => { reviews++; return { verdict: "needs-revision", summary: "Wrong hand", findings: ["Reverse whip hand"] }; },
    record: history => { saved = history.length; },
  });
  assert.equal(generations, 2);
  assert.equal(reviews, 2);
  assert.equal(saved, 2);
  assert.equal(result.independentReview.verdict, "needs-revision");
  assert.equal(autoPublishable(result), false);
});

test("successful first review stops; unavailable review holds without regeneration", async () => {
  for (const unavailable of [false, true]) {
    let generations = 0;
    const result = await collectReviewedDraft({
      generate: () => { generations++; return { draft: "fixture.png", selfReview: { passed: true } }; },
      review: () => {
        if (unavailable) throw new Error("Reviewer offline");
        return { verdict: "pass", summary: "All gates pass", findings: [] };
      },
    });
    assert.equal(generations, 1);
    assert.equal(result.independentReview.verdict, unavailable ? "unable-to-verify" : "pass");
  }
});

test("publishing requires both reviews and the identical bitmap", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "art-review-"));
  try {
    const draft = path.join(directory, "draft.png");
    fs.writeFileSync(draft, "original bitmap");
    const item = { draft, selfReview: { passed: true }, independentReview: {
      verdict: "pass", summary: "All gates pass", findings: [], imageSha256: imageHash(draft),
    } };
    assert.equal(autoPublishable(item), true);
    assert.equal(autoPublishable({ ...item, independentReview: undefined }), false);
    assert.equal(autoPublishable({ ...item, selfReview: { passed: false } }), false);
    assert.equal(autoPublishable({ ...item, independentReview: { ...item.independentReview, findings: ["Wrong hand"] } }), false);
    assert.equal(autoPublishable({ ...item, independentReview: { verdict: "needs-revision", summary: "Bad hand", findings: ["Reverse grip"] } }), false);
    fs.writeFileSync(draft, "replacement bitmap");
    assert.equal(autoPublishable(item), false);
    assert.equal(autoPublishable({}), false);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});

test("review verdicts fail closed on malformed or contradictory output", () => {
  for (const result of [null, {}, { verdict: "pass", summary: "ok", findings: ["wrong face"] },
    { verdict: "needs-revision", summary: "bad", findings: [] },
    { verdict: "unable-to-verify", summary: "unknown", findings: [42] }]) {
    assert.throws(() => validateReview(result));
  }
});

test("review input cannot select another campaign's draft", () => {
  assert.throws(() => reviewInput({ campaignId: "unknown", chapterKey: "01" }));
  assert.throws(() => reviewInput({ campaignId: "heroes-of-emberstran", chapterKey: "../01" }));
  assert.throws(() => reviewInput({ campaignId: "heroes-of-emberstran", chapterKey: "37", draft: path.resolve("package.json") }));
});

test("A2A discovery, authentication, review artifact, task lookup and RPC errors", async () => {
  let calls = 0;
  const server = createReviewerServer({ token: "test-secret", review: async data => {
    calls++;
    assert.equal(data.campaignId, "test");
    return { verdict: "needs-revision", summary: "Grip needs repair", findings: ["Right hand is reversed"] };
  } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { authorization: "Bearer test-secret", "content-type": "application/json" };
  const rpc = async (method, params) => (await fetch(`${base}/a2a`, {
    method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: "test", method, params }),
  })).json();
  try {
    assert.equal((await fetch(`${base}/.well-known/agent-card.json`)).status, 401);
    const card = await (await fetch(`${base}/.well-known/agent-card.json`, { headers })).json();
    assert.equal(card.protocolVersion, "0.3.0");
    assert.equal(card.url, `${base}/a2a`);
    const result = await rpc("message/send", { message: { kind: "message", role: "user", messageId: "m1", parts: [{ kind: "data", data: { campaignId: "test" } }] } });
    assert.equal(result.result.status.state, "completed");
    assert.equal(result.result.artifacts[0].parts[0].data.verdict, "needs-revision");
    assert.equal((await rpc("tasks/get", { id: result.result.id })).result.id, result.result.id);
    assert.equal((await rpc("tasks/get", { id: "missing" })).error.code, -32001);
    assert.equal((await rpc("message/send", {})).error.code, -32602);
    assert.equal((await rpc("publish", {})).error.code, -32601);
    assert.equal(calls, 1);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test("client uses a separate worker and returns a hash-bound review", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "art-review-client-"));
  try {
    const draft = path.join(directory, "draft.png");
    fs.writeFileSync(draft, "test image");
    const worker = path.join(directory, "worker.mjs");
    const moduleUrl = new URL("../chronicle-art-reviewer.mjs", import.meta.url).href;
    const hashUrl = new URL("../lib/chronicle-art-review.mjs", import.meta.url).href;
    fs.writeFileSync(worker, `import { createReviewerServer } from ${JSON.stringify(moduleUrl)};
      import { imageHash } from ${JSON.stringify(hashUrl)};
      const server = createReviewerServer({ token: process.env.CHRONICLE_REVIEW_TOKEN,
        review: data => ({ verdict: "pass", summary: "Verified fixture", findings: [], imageSha256: imageHash(data.draft) }) });
      server.listen(0, "127.0.0.1", () => process.send({ port: server.address().port }));`);
    const review = await reviewDraft({ draft }, { workerPath: worker });
    assert.equal(review.verdict, "pass");
    assert.equal(review.imageSha256, imageHash(draft));
    assert.ok(review.taskId);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
