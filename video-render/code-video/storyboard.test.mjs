import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { compileStoryboard, estimateWordTimes, FPS } from "./storyboard.mjs";
import { sceneMarkup, mountSceneStage } from "./scene-stage.mjs";

const fixture = JSON.parse(await readFile(new URL("./fixtures/all-templates.storyboard.json", import.meta.url), "utf8"));

test("compiles every template into a frame-accurate timeline", () => {
  const t = compileStoryboard(fixture, "social");
  assert.equal(t.version, 2);
  assert.deepEqual([t.width, t.height, t.fps, t.aspect], [1080, 1920, FPS, "9:16"]);
  assert.equal(t.scenes.length, 14);
  assert.equal(new Set(t.scenes.map((s) => s.template)).size, 14);
  assert.equal(t.totalFrames, Math.round(54 * FPS));
  t.scenes.forEach((s, i) => {
    assert.equal(s.end - s.start, s.frames);
    if (i) assert.equal(s.start, t.scenes[i - 1].end);
  });
  assert.equal(t.scenes[0].transition, "cut");
  assert.equal(t.scenes.at(-1).tone, "accent");
  assert.equal(t.scenes[0].tone, "dark");
});

test("renders landscape for the motion profile", () => {
  const t = compileStoryboard(fixture, "motion");
  assert.deepEqual([t.width, t.height, t.aspect], [1920, 1080, "16:9"]);
});

test("times every voiceover word inside its scene, in order", () => {
  const words = estimateWordTimes("Your phone's nearly full. Years of jobs in there.", 3);
  assert.equal(words.length, 9);
  assert.ok(words[0].at >= 0.1);
  assert.ok(words.at(-1).end <= 3);
  words.forEach((w, i) => { assert.ok(w.end > w.at); if (i) assert.ok(w.at >= words[i - 1].end - 1e-9); });
});

test("captions follow the voice: none when the video is captions-only", () => {
  const silent = compileStoryboard({ ...fixture, voice: { mode: "captions_only", pace: "brisk" } }, "social");
  assert.equal(silent.captions, "none");
  assert.ok(silent.scenes.every((s) => s.words.length === 0));
});

test("refuses unknown templates, bad lengths and empty storyboards", () => {
  const bad = (patch) => ({ ...fixture, scenes: [{ ...fixture.scenes[0], ...patch }] });
  assert.throws(() => compileStoryboard(bad({ template: "hologram" }), "social"), /unknown template/);
  assert.throws(() => compileStoryboard(bad({ seconds: 0 }), "social"), /length/);
  assert.throws(() => compileStoryboard(bad({ headline: "" }), "social"), /no headline/);
  assert.throws(() => compileStoryboard({ ...fixture, scenes: [] }, "social"), /1–20 scenes/);
  assert.throws(() => compileStoryboard(fixture, "square"), /profile/);
});

test("the stage never fetches and sets text without markup", () => {
  assert.match(sceneMarkup, /default-src 'none'; img-src data:; font-src data:/);
  const source = mountSceneStage.toString();
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  assert.doesNotMatch(source, /Math\.random|Date\.now|setTimeout|requestAnimationFrame/);
});
