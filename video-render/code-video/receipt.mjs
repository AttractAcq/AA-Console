import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

export function validateRenderStreams(streams, timeline, expectsAudio) {
  const video = streams.find((stream) => stream.codec_type === "video");
  const audio = streams.find((stream) => stream.codec_type === "audio");
  const seconds = timeline.totalFrames / timeline.fps;
  if (streams.length !== (expectsAudio ? 2 : 1)
    || video?.codec_name !== "h264"
    || video.width !== timeline.width || video.height !== timeline.height
    || video.avg_frame_rate !== `${timeline.fps}/1`
    || Number(video.nb_frames) !== timeline.totalFrames
    || !Number.isFinite(Number(video.duration))
    || Math.abs(Number(video.duration) - seconds) > 1 / timeline.fps
    || (expectsAudio && (audio?.codec_name !== "aac"
      || !Number.isFinite(Number(audio.duration))
      || Math.abs(Number(audio.duration) - seconds) > 2 / timeline.fps))) {
    throw new Error("The MP4 does not match the storyboard's dimensions, frames or audio.");
  }
}

export async function inspectRender(path, timeline, expectsAudio) {
  const { stdout } = await run(process.env.FFPROBE_PATH ?? "ffprobe",
    ["-v", "error", "-show_streams", "-of", "json", path], { timeout: 30_000 });
  validateRenderStreams(JSON.parse(stdout).streams, timeline, expectsAudio);
  const file = await stat(path);
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return {
    renderer: "local-html-ffmpeg",
    sha256: digest.digest("hex"),
    bytes: file.size,
    width: timeline.width,
    height: timeline.height,
    fps: timeline.fps,
    frames: timeline.totalFrames,
  };
}
