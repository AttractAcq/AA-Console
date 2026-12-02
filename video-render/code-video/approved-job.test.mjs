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
  // Its scene timings, then the MP4.
  assert.deepEqual(calls, ["render", "upload", "upload", "file"]);
});


test("automatic QA adjusts presentation only, then renders once", async () => {
  const { brief, calls, ports } = fixture();
  const storyboard = { version: 1, aspect: "9:16", voice: { mode: "captions_only", pace: "brisk" }, captions: "none",
    music: { mood: "confident", energy: "medium", bpm: 110, arc: "steady" },
    scenes: [{ purpose: "hook", template: "kinetic_type", seconds: 2, headline: "Hook line", voiceover: "" },
      { purpose: "cta", template: "logo_end_card", seconds: 2, headline: "Book a call.", voiceover: "" }] };
  ports.loadApprovedBrief = async () => ({ ...brief, video_storyboard: storyboard });
  let rendered;
  const render = ports.render;
  ports.render = async (args) => { rendered = JSON.parse(await (await import("node:fs/promises")).readFile(args.plan, "utf8")); return render(args); };
  const seen = [];
  const critic = async ({ storyboard: sb, issues, round }) => {
    seen.push({ round, seconds: sb.scenes[0].seconds, issues });
    return round === 0
      ? { verdict: "adjust", notes: "Hook too short", adjustments: { scenes: [{ scene: 1, seconds: 2.8, template: "headline_support", headline: "SNEAKY" }] } }
      : { verdict: "pass", notes: "Good" };
  };
  const stills = async () => ({ stills: [], issues: [{ scene: 1, kind: "shrunk", text: "Hook line", scale: 0.5 }] });
  await runApprovedBriefJob({ ...ports, critic, stills });
  assert.equal(seen.length, 2);
  assert.equal(seen[1].seconds, 2.8, "round two sees the adjusted storyboard");
  assert.equal(rendered.storyboard.scenes[0].template, "headline_support");
  assert.equal(rendered.storyboard.scenes[0].headline, "Hook line", "approved words never change");
  assert.equal(calls.filter((c) => c === "render").length, 1);
});

test("a failing critic never blocks the render", async () => {
  const { brief, ports } = fixture();
  const storyboard = { version: 1, aspect: "9:16", voice: { mode: "captions_only", pace: "brisk" }, captions: "none",
    music: { mood: "calm", energy: "low", bpm: 90, arc: "steady" },
    scenes: [{ purpose: "hook", template: "kinetic_type", seconds: 2, headline: "Hook", voiceover: "" },
      { purpose: "cta", template: "logo_end_card", seconds: 2, headline: "Book a call.", voiceover: "" }] };
  ports.loadApprovedBrief = async () => ({ ...brief, video_storyboard: storyboard });
  const result = await runApprovedBriefJob({ ...ports, critic: async () => { throw new Error("model unavailable"); }, stills: async () => ({ stills: [], issues: [] }) });
  assert.ok(result.key);
});

test("a retry checks the stored MP4 against the length its own attempt recorded", async () => {
  const { storedTimeline } = await import("./approved-job.mjs");
  const timeline = { width: 1080, height: 1920, fps: 30, totalFrames: 1200 };
  const sidecar = (body) => ({ async download(key) {
    if (!key.endsWith(".timeline.json")) throw new Error("only the sidecar is read");
    return body === null ? { error: { statusCode: "404" } } : { data: new Blob([body]) };
  } });
  // An earlier attempt rendered 45s; this attempt's QA made it 40s.
  assert.deepEqual(await storedTimeline(sidecar(JSON.stringify({ version: 1, seconds: 45 })), "k.mp4", timeline),
    { ...timeline, totalFrames: 1350 });
  // No sidecar, or an unreadable one: nothing recorded.
  assert.equal(await storedTimeline(sidecar(null), "k.mp4", timeline), null);
  assert.equal(await storedTimeline(sidecar("not json"), "k.mp4", timeline), null);
  assert.equal(await storedTimeline(sidecar(JSON.stringify({ seconds: -1 })), "k.mp4", timeline), null);
});

const STORY_ONE = { version: 1, aspect: "9:16", voice: { mode: "voiceover", pace: "brisk" }, captions: "word_highlight",
  scenes: [{ purpose: "hook", template: "kinetic_type", seconds: 2, headline: "Hook", voiceover: "A hook line." },
    { purpose: "cta", template: "logo_end_card", seconds: 2, headline: "Book a call.", voiceover: "" }] };
const silentVoice = async () => ({ audio: new Float32Array(12_000), sampling_rate: 24_000 });

/** A bucket that keeps each key apart, so a test can see what was stored, in what order. */
function keyedBucket(initial = {}) {
  const objects = new Map(Object.entries(initial));
  const log = [];
  return {
    objects, log,
    async download(key) { return objects.has(key) ? { data: new Blob([objects.get(key)]) } : { error: { statusCode: "404" } }; },
    async upload(key, data) { log.push(`upload ${key.endsWith(".timeline.json") ? "timings" : "mp4"}`); objects.set(key, data); return {}; },
    async remove(keys) { for (const key of keys) { log.push("remove mp4"); objects.delete(key); } return {}; },
  };
}

test("a story render stores its timings before its MP4", async () => {
  const { brief, ports } = fixture();
  const bucket = keyedBucket();
  ports.loadApprovedBrief = async () => ({ ...brief, video_storyboard: STORY_ONE });
  await runApprovedBriefJob({ ...ports, bucket, speak: silentVoice });
  assert.deepEqual(bucket.log, ["upload timings", "upload mp4"]);
});

test("a story MP4 an attempt stored without timings is cleared and rendered again", async () => {
  const { brief, calls, ports } = fixture();
  const key = `${job.clientId}/video/approved-briefs/${job.briefId}/${job.approvalDigest}/${job.profile}.mp4`;
  // An earlier attempt uploaded its MP4 and died before recording timings.
  const bucket = keyedBucket({ [key]: Buffer.from("orphaned render") });
  ports.loadApprovedBrief = async () => ({ ...brief, video_storyboard: STORY_ONE });
  const result = await runApprovedBriefJob({ ...ports, bucket, speak: silentVoice });
  assert.deepEqual(bucket.log, ["remove mp4", "upload timings", "upload mp4"]);
  assert.ok(calls.includes("render"));
  assert.equal(bucket.objects.get(key).toString(), "mock render");
  assert.equal(result.key, key);
});

test("a story MP4 with its timings is reused, not rendered again", async () => {
  const { brief, calls, ports } = fixture();
  const key = `${job.clientId}/video/approved-briefs/${job.briefId}/${job.approvalDigest}/${job.profile}.mp4`;
  const bucket = keyedBucket({ [key]: bytes, [`${key}.timeline.json`]: JSON.stringify({ version: 1, seconds: 4 }) });
  ports.loadApprovedBrief = async () => ({ ...brief, video_storyboard: STORY_ONE });
  await runApprovedBriefJob({ ...ports, bucket, speak: silentVoice });
  assert.deepEqual(bucket.log, []);
  assert.ok(!calls.includes("render"));
  assert.ok(calls.includes("probe"));
});
