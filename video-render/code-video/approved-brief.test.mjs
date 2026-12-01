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
