import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { runApprovedBriefJob } from "./approved-job.mjs";

const job = {
  clientId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  briefId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  approvalDigest: "a".repeat(64), profile: "social",
};
const bytes = Buffer.from("mock render");
const receipt = { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };

function fixture() {
  let saved;
  const calls = [];
  const brief = { id: job.briefId, client_id: job.clientId, approval_digest: job.approvalDigest,
    status: "approved", media_type: "video", content_format: "reel",
    script: "SHOT 1: Book a call.", frame_plan: [{ duration_sec: 3 }] };
  const ports = {
    job,
    bucket: {
      async download() { return saved ? { data: new Blob([saved]) } : { error: { statusCode: "404" } }; },
      async upload(_key, data) { calls.push("upload"); saved = data; return {}; },
    },
    async loadApprovedBrief() { return { ...brief }; },
    async render({ output }) { calls.push("render"); await writeFile(output, bytes); return { receipt }; },
    async probe() { calls.push("probe"); return receipt; },
    async fileForReview(payload) { calls.push("file"); return payload; },
  };
  return { brief, calls, ports };
}

test("uploads verified bytes and reuses the same private render on retry", async () => {
  const { calls, ports } = fixture();
  const first = await runApprovedBriefJob(ports);
  const second = await runApprovedBriefJob(ports);
  assert.deepEqual(second, first);
  assert.ok(first.key.startsWith(job.clientId));
  assert.deepEqual(calls, ["render", "upload", "file", "probe", "file"]);
});

test("stops stale approvals before sending bytes or filing a review item", async () => {
  const { brief, calls, ports } = fixture();
  const render = ports.render;
  ports.render = async (args) => {
    const result = await render(args);
    brief.status = "draft";
    return result;
  };
  await assert.rejects(runApprovedBriefJob(ports), /approval is no longer current/);
  assert.deepEqual(calls, ["render"]);
});

test("renders a brief that an older producer already marked complete", async () => {
  const { brief, calls, ports } = fixture();
  brief.status = "complete";
  ports.loadApprovedBrief = async () => ({ ...brief });
  await runApprovedBriefJob(ports);
  assert.deepEqual(calls, ["render", "upload", "file"]);
});

test("renders a storyboard brief as motion graphics with the client's theme", async () => {
  const { brief, calls, ports } = fixture();
  const storyboard = { version: 1, aspect: "9:16", voice: { mode: "voiceover", pace: "brisk" }, captions: "word_highlight",
    scenes: [{ purpose: "hook", template: "kinetic_type", seconds: 2, headline: "Hook", voiceover: "A hook line." },
      { purpose: "cta", template: "logo_end_card", seconds: 2, headline: "Book a call.", voiceover: "" }] };
  ports.loadApprovedBrief = async () => ({ ...brief, video_storyboard: storyboard });
  let sentPlan;
  const render = ports.render;
  ports.render = async (args) => { sentPlan = JSON.parse(await (await import("node:fs/promises")).readFile(args.plan, "utf8")); return render(args); };
  const theme = { css: ":root{--accent:#123456}", businessName: "Test Co", ctaLine: null };
  await runApprovedBriefJob({ ...ports, theme, images: { "PRF-1": "data:image/webp;base64,AAAA" } });
  assert.deepEqual(sentPlan.storyboard, storyboard);
  assert.deepEqual(sentPlan.theme, theme);
  assert.equal(sentPlan.images["PRF-1"], "data:image/webp;base64,AAAA");
  assert.deepEqual(calls, ["render", "upload", "file"]);
});
