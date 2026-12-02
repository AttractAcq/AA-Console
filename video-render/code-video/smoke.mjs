import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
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
        if (key.endsWith(".timeline.json")) { objects.set(key, Buffer.from(bytes)); return {}; }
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

  // A storyboard brief renders as motion graphics: every template, half a
  // second each, through the real job path with a brand theme.
  const templates = ["kinetic_type", "headline_support", "big_number", "stat_stack", "checklist", "steps",
    "problem_list", "compare", "before_after", "phone_screen", "quote", "proof_photo", "split_reveal", "logo_end_card"];
  const transitions = ["cut", "slide_left", "slide_up", "mask_wipe", "zoom_through", "whip", "fade"];
  const storyboard = {
    version: 1, aspect: "9:16", target_seconds: 7,
    voice: { mode: "voiceover", pace: "brisk" },
    music: { mood: "confident", energy: "medium", bpm: 112, arc: "steady" },
    captions: "word_highlight",
    scenes: templates.map((template, i) => ({
      purpose: i === 0 ? "hook" : i === templates.length - 1 ? "cta" : "insight",
      template, transition_in: transitions[i % transitions.length], sfx: "none", seconds: 0.5,
      headline: template === "quote" ? "They sorted it in a week" : `Scene ${i + 1} headline`,
      support: "Support line", emphasis: ["headline"], voiceover: "Short voice line here.",
      items: template === "compare" ? ["Left | Right", "Old | New"] : template === "before_after" ? ["Before", "After"] : ["One", "Two", "Three"],
      stat_value: "R7,500", stat_label: "once-off", proof_ref: "", visual_note: "",
    })),
  };
  const theme = { css: ":root{--accent:#1f8a70;--band:#10231d;--bg:#f6f3ec}", businessName: "Smoke Test Co", ctaLine: "WhatsApp +27 00 000 0000" };
  const storyboardJob = { ...job, briefId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" };
  const storyboardBrief = { ...approvedSingle, id: storyboardJob.briefId, content_format: "reel", video_storyboard: storyboard };
  let filed;
  await runApprovedBriefJob({
    ...ports,
    job: storyboardJob,
    theme,
    images: {},
    async loadApprovedBrief() { return storyboardBrief; },
    async fileForReview({ key, receipt }) { filed = { key, receipt }; return filed; },
  });
  const motion = join(dir, "storyboard.mp4");
  await writeFile(motion, objects.get(filed.key));
  const { streams: motionStreams } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", motion], { encoding: "utf8" }));
  const motionVideo = motionStreams.find((stream) => stream.codec_type === "video");
  const motionAudio = motionStreams.find((stream) => stream.codec_type === "audio");
  assert.deepEqual([motionVideo.codec_name, motionVideo.width, motionVideo.height], ["h264", 1080, 1920]);
  // Narration lengthens a scene to fit its line, never shortens it.
  assert.ok(Number(motionVideo.nb_frames) >= templates.length * 15);
  assert.equal(motionAudio?.codec_name, "aac");
  // The soundtrack is normalised to about -14 LUFS for social playback.
  const meter = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", motion, "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" });
  const integrated = Number(/I:\s+(-?[\d.]+) LUFS\s*\n\s*Threshold/.exec(meter.stderr)?.[1]);
  assert.ok(Math.abs(integrated + 14) <= 1.5, `integrated loudness ${integrated} LUFS`);
  console.log(`Storyboard reel: ${templates.length} templates, narrated and scored, ${motionVideo.nb_frames} frames with AAC audio.`);

  // A version 2 story renders on the story stage: the trade story fixture,
  // with short lines so it stays quick, as a 16:9 VSL through the real job path.
  const story = JSON.parse(await readFile(new URL("./fixtures/trade-story.storyboard.json", import.meta.url), "utf8"));
  story.aspect = "16:9";
  story.scenes = story.scenes.map((scene) => ({ ...scene, seconds: 0.8, voiceover: scene.voiceover.split(" ").slice(0, 3).join(" ") }));
  const storyJob = { ...job, profile: "motion", briefId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" };
  let storyFiled;
  await runApprovedBriefJob({
    ...ports,
    job: storyJob,
    theme,
    images: {},
    async loadApprovedBrief() { return { ...approvedSingle, id: storyJob.briefId, content_format: "single", video_storyboard: story }; },
    async fileForReview({ key, receipt }) { storyFiled = { key, receipt }; return storyFiled; },
  });
  const storyFile = join(dir, "story.mp4");
  await writeFile(storyFile, objects.get(storyFiled.key));
  const { streams: storyStreams } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", storyFile], { encoding: "utf8" }));
  const storyVideo = storyStreams.find((stream) => stream.codec_type === "video");
  assert.deepEqual([storyVideo.codec_name, storyVideo.width, storyVideo.height], ["h264", 1920, 1080]);
  assert.ok(Number(storyVideo.nb_frames) >= story.scenes.length * 24);
  assert.equal(storyStreams.find((stream) => stream.codec_type === "audio")?.codec_name, "aac");
  console.log(`Story VSL: ${story.cast.length} cast, ${story.scenes.length} beats, ${storyVideo.nb_frames} frames at 1920 × 1080.`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
