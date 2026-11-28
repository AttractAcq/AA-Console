import assert from "node:assert/strict";
import { test } from "node:test";
import { compileTimeline } from "./timeline.mjs";

const scene = {
  id: "intro", title: "Keep your schedule in view", duration: 1.25, asset: "screen.png",
  captions: [{ text: "Open your dashboard", from: 0, to: 1 }],
  camera: [{ at: 0, x: 0.5, y: 0.5, scale: 1 }, { at: 1, x: 0.2, y: 0.3, scale: 2 }],
  highlights: [{ x: 0.2, y: 0.3, width: 0.25, height: 0.1, from: 0.3, to: 1 }],
};

test("both profiles share frame counts, cuts and overlays", () => {
  const plan = { version: 1, scenes: [scene, { id: "outro", title: "Start here", duration: 1 }] };
  const social = compileTimeline(plan, "social");
  const motion = compileTimeline(plan, "motion");
  assert.deepEqual([social.width, social.height, motion.width, motion.height], [1080, 1920, 1920, 1080]);
  assert.deepEqual(social.scenes, motion.scenes);
  assert.equal(motion.totalFrames, 68);
  assert.equal(motion.scenes[1].start, 38);
  assert.equal(motion.scenes[0].highlights[0].from, 9);
});

test("rejects unsafe image paths and overlays outside their scene", () => {
  for (const asset of ["../screen.png", "https://example.com/screen.png", "screen.svg"]) {
    assert.throws(() => compileTimeline({ version: 1, scenes: [{ ...scene, asset }] }, "social"), /local/);
  }
  const captions = [{ from: 1, to: 2, text: "Late caption" }];
  assert.throws(() => compileTimeline({ version: 1, scenes: [{ ...scene, captions }] }, "motion"), /Caption end/);
});
