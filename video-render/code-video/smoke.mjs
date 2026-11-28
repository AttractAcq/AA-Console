import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  for (const [profile, width, height] of [["social", 1080, 1920], ["motion", 1920, 1080]]) {
    const output = join(dir, `${profile}.mp4`);
    await renderVideo({ plan, profile, output, audio: join(dir, "audio.wav") });
    const { streams } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", output], { encoding: "utf8" }));
    const video = streams.find((stream) => stream.codec_type === "video");
    const audio = streams.find((stream) => stream.codec_type === "audio");
    assert.deepEqual([video.codec_name, video.width, video.height, video.avg_frame_rate,
      Number(video.nb_frames), Number(video.duration)], ["h264", width, height, "30/1", 30, 1]);
    assert.equal(audio.codec_name, "aac");
    assert.ok(Number(audio.duration) >= 0.96);
    console.log(`${profile}: ${width} × ${height}, H.264 + AAC, 30 frames.`);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
