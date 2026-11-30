import test from "node:test";
import assert from "node:assert/strict";
import { validateRenderStreams } from "./receipt.mjs";

const timeline = { width: 1080, height: 1920, fps: 30, totalFrames: 30 };
const video = { codec_type: "video", codec_name: "h264", width: 1080, height: 1920,
  avg_frame_rate: "30/1", nb_frames: "30", duration: "1.0" };
const audio = { codec_type: "audio", codec_name: "aac", duration: "1.0" };

test("checks silent and mixed MP4s against the exact storyboard timeline", () => {
  assert.doesNotThrow(() => validateRenderStreams([video], timeline, false));
  assert.doesNotThrow(() => validateRenderStreams([video, audio], timeline, true));
  assert.throws(() => validateRenderStreams([{ ...video, nb_frames: "29" }], timeline, false), /does not match/);
  assert.throws(() => validateRenderStreams([video, { ...audio, duration: "0.2" }], timeline, true), /does not match/);
  assert.throws(() => validateRenderStreams([video], timeline, true), /does not match/);
});
