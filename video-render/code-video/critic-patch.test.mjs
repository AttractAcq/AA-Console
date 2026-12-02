import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { applyPresentationAdjustments } from "./critic-patch.mjs";

const storyboard = JSON.parse(await readFile(new URL("./fixtures/all-templates.storyboard.json", import.meta.url), "utf8"));

test("applies presentation changes and reports them", () => {
  const { storyboard: out, applied } = applyPresentationAdjustments(storyboard, {
    scenes: [{ scene: 1, seconds: 4 }, { scene: 5, template: "checklist" }, { scene: 3, transition_in: "fade", sfx: "pop" },
      { scene: 2, emphasis: ["Storage", "invented"] }],
    music: { energy: "high", bpm: 128 },
    captions: "phrase",
  });
  assert.equal(out.scenes[0].seconds, 4);
  assert.equal(out.scenes[4].template, "checklist");
  assert.equal(out.scenes[2].transition_in, "fade");
  assert.equal(out.scenes[2].sfx, "pop");
  assert.deepEqual(out.scenes[1].emphasis, ["Storage"], "only words already in the scene");
  assert.equal(out.music.energy, "high");
  assert.equal(out.music.bpm, 128);
  assert.equal(out.captions, "phrase");
  assert.ok(applied.length >= 7);
});

test("never changes words, and refuses template swaps across groups and wild lengths", () => {
  const { storyboard: out, applied } = applyPresentationAdjustments(storyboard, {
    scenes: [
      { scene: 1, headline: "Something else", voiceover: "New words", items: ["x"] },
      { scene: 7, template: "kinetic_type" },
      { scene: 2, seconds: 30 },
      { scene: 1, transition_in: "whip" },
    ],
  });
  assert.equal(out.scenes[0].headline, storyboard.scenes[0].headline);
  assert.equal(out.scenes[0].voiceover, storyboard.scenes[0].voiceover);
  assert.equal(out.scenes[6].template, "big_number");
  assert.equal(out.scenes[1].seconds, storyboard.scenes[1].seconds);
  assert.equal(out.scenes[0].transition_in, "cut", "scene 1 always arrives on a cut");
  assert.deepEqual(applied, []);
});
