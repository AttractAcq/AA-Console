import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runApprovedBriefJob } from "./approved-job.mjs";
import { renderVideo } from "./render.mjs";

const dir = await mkdtemp(join(tmpdir(), "code-video-smoke-"));
try {
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=navy:s=640x360",
    "-frames:v", "1", "-threads", "1", join(dir, "screen.png")]);
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.2",
    join(dir, "audio.wav")]);
  const plan = join(dir, "scenes.json");
  await writeFile(plan, JSON.stringify({
    version: 1,
    scenes: [
      {
        id: "screen", title: "Check your schedule", duration: 0.5, asset: "screen.png",
        captions: [{ text: "Your next watch", from: 0, to: 0.5 }],
        camera: [{ at: 0, x: 0.5, y: 0.5, scale: 1 }, { at: 0.4, x: 0.3, y: 0.4, scale: 1.5 }],
        highlights: [{ x: 0.25, y: 0.3, width: 0.3, height: 0.15, from: 0.1, to: 0.45 }],
      },
      { id: "outro", title: "Ready for the next watch", duration: 0.5 },
    ],
  }));
  const brief = join(dir, "approved-brief.json");
  await writeFile(brief, JSON.stringify({
    approved_brief: {
      status: "approved", media_type: "video", content_format: "story",
      script: "SHOT 1: Check the schedule.\nSHOT 2: See your next watch.",
      frame_plan: [{ duration_sec: 0.5 }, { duration_sec: 0.5 }],
      call_to_action: "See your next watch.",
    },
    stills: { 1: "screen.png" },
  }));
  for (const [profile, width, height] of [["social", 1080, 1920], ["motion", 1920, 1080]]) {
    const output = join(dir, `${profile}.mp4`);
    const { receipt } = await renderVideo({ plan: profile === "social" ? brief : plan,
      profile, output, audio: join(dir, "audio.wav") });
    const bytes = await readFile(output);
    assert.equal(receipt.sha256, createHash("sha256").update(bytes).digest("hex"));
    assert.equal(receipt.bytes, bytes.length);
    assert.equal(receipt.renderer, "local-html-ffmpeg");
    const { streams } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", output], { encoding: "utf8" }));
    const video = streams.find((stream) => stream.codec_type === "video");
    const audio = streams.find((stream) => stream.codec_type === "audio");
    assert.deepEqual([video.codec_name, video.width, video.height, video.avg_frame_rate,
      Number(video.nb_frames), Number(video.duration)], ["h264", width, height, "30/1", 30, 1]);
    assert.equal(audio.codec_name, "aac");
    assert.ok(Number(audio.duration) >= 0.96);
    console.log(`${profile}: ${width} × ${height}, H.264 + AAC, 30 frames.`);
  }
  const job = {
    clientId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    briefId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    approvalDigest: "a".repeat(64),
    profile: "social",
  };
  const source = JSON.parse(await readFile(brief, "utf8")).approved_brief;
  const approvedSingle = {
    ...source, id: job.briefId, client_id: job.clientId,
    approval_digest: job.approvalDigest, content_format: "single",
  };
  const objects = new Map();
  let renders = 0;
  let uploads = 0;
  const ports = {
    job,
    bucket: {
      async download(key) {
        const bytes = objects.get(key);
        return bytes ? { data: new Blob([bytes]) } : { error: { statusCode: "404" } };
      },
      async upload(key, bytes, options) {
        assert.equal(options.upsert, false);
        assert.equal(options.contentType, "video/mp4");
        assert.equal(objects.has(key), false);
        uploads++;
        objects.set(key, Buffer.from(bytes));
        return {};
      },
    },
    async loadApprovedBrief() { return approvedSingle; },
    async render(args) {
      renders++;
      return renderVideo(args);
    },
    async fileForReview({ key, receipt }) {
      assert.equal(key, `${job.clientId}/video/approved-briefs/${job.briefId}/${job.approvalDigest}/social.mp4`);
      const bytes = objects.get(key);
      assert.equal(receipt.sha256, createHash("sha256").update(bytes).digest("hex"));
      assert.equal(receipt.bytes, bytes.length);
      return { key, receipt };
    },
  };
  const first = await runApprovedBriefJob(ports);
  assert.deepEqual(await runApprovedBriefJob(ports), first);
  assert.equal(renders, 1);
  assert.equal(uploads, 1);
  console.log("Approved Single video: rendered once, verified stored bytes, and reused the MP4 on retry.");
} finally {
  await rm(dir, { recursive: true, force: true });
}
