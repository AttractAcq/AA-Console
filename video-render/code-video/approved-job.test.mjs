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
  let sentAudio;
  const render = ports.render;
  ports.render = async (args) => {
    const fs = await import("node:fs/promises");
    sentPlan = JSON.parse(await fs.readFile(args.plan, "utf8"));
    sentAudio = (await fs.readFile(args.audio)).subarray(0, 4).toString("ascii");
    return render(args);
  };
  const theme = { css: ":root{--accent:#123456}", businessName: "Test Co", ctaLine: null };
  // A fake voice: half a second of tone per call.
  const speak = async () => ({ audio: Float32Array.from({ length: 12_000 }, (_, i) => Math.sin(i / 10) * 0.5), sampling_rate: 24_000 });
  await runApprovedBriefJob({ ...ports, theme, images: { "PRF-1": "data:image/webp;base64,AAAA" }, speak, voice: "bm_george" });
  // The worker renders the storyboard as timed by its narration, with a soundtrack.
  assert.equal(sentPlan.storyboard.scenes[0].headline, "Hook");
  assert.ok(sentPlan.storyboard.scenes[0].words.length === 3);
  assert.equal(sentAudio, "RIFF");
  assert.deepEqual(sentPlan.theme, theme);
  assert.equal(sentPlan.images["PRF-1"], "data:image/webp;base64,AAAA");
  assert.deepEqual(calls, ["render", "upload", "file"]);
});
