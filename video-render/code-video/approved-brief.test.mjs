import test from "node:test";
import assert from "node:assert/strict";
import { scenePlanFromApprovedBrief } from "./approved-brief.mjs";
import { compileTimeline } from "./timeline.mjs";

const brief = {
  status: "approved",
  media_type: "video",
  content_format: "reel",
  script: "SHOT 1: Keep the proof you already own.\r\nSHOT 2: Book a call.",
  frame_plan: ['{"duration_sec":3}', { duration_sec: 4 }],
  call_to_action: "Book a call.",
};

test("renders the same approved storyboard for all supported placement formats", () => {
  for (const content_format of ["single", "reel", "story"]) {
    const plan = scenePlanFromApprovedBrief({ ...brief, content_format }, "social", { 1: "proof.png" });
    assert.equal(plan.scenes[0].asset, "proof.png");
    assert.equal(plan.scenes[1].captions[0].text, brief.call_to_action);
    assert.equal(compileTimeline(plan, "social").totalFrames, 7 * 30);
    assert.equal(compileTimeline(plan, "motion").width, 1920);
  }
});

test("rejects draft input, mismatched approvals and unsafe or invalid renderer input", () => {
  assert.throws(() => scenePlanFromApprovedBrief({ ...brief, status: "draft" }, "social"), /approved video brief/);
  assert.throws(() => scenePlanFromApprovedBrief({ ...brief, script: brief.script.replace("SHOT 2", "SHOT 3") }, "social"), /shot 2/);
  assert.throws(() => scenePlanFromApprovedBrief({ ...brief, call_to_action: "Buy now" }, "social"), /call to action/);
  assert.throws(() => scenePlanFromApprovedBrief(brief, "social", { 1: "../proof.png" }), /local PNG/);
});

test("renders briefs another producer moved on, and still refuses drafts", () => {
  for (const status of ["approved", "in_production", "complete"]) {
    assert.equal(scenePlanFromApprovedBrief({ ...brief, status }, "social").scenes.length, 2);
  }
  for (const status of ["draft", "rejected", "archived"]) {
    assert.throws(() => scenePlanFromApprovedBrief({ ...brief, status }, "social"), /approved video brief/);
  }
});

test("turns a trailing END CARD line into a final end-card scene (AA-0019 shape)", () => {
  const cta = "Grab the one-page scope sheet — WhatsApp +27671434792";
  const plan = scenePlanFromApprovedBrief({
    ...brief,
    status: "complete",
    script: "SHOT 1: Storage almost full. Years of jobs in there.\nSHOT 2: All of that before we shoot anything new.\n\nEND CARD: " + cta,
    frame_plan: [{ duration_sec: 3 }, { duration_sec: 4 }],
    call_to_action: cta,
  }, "social");
  assert.deepEqual(plan.scenes.map((s) => s.id), ["shot-1", "shot-2", "end-card"]);
  assert.equal(plan.scenes.at(-1).captions[0].text, cta);
  assert.equal(compileTimeline(plan, "social").totalFrames, (3 + 4 + 3) * 30);
});

test("an END CARD does not stand in for a missing shot caption", () => {
  assert.throws(() => scenePlanFromApprovedBrief({
    ...brief,
    script: "SHOT 1: Keep the proof you already own.\nEND CARD: Book a call.",
  }, "social"), /caption count/);
});
