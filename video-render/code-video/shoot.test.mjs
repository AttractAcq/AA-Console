import assert from "node:assert/strict";
import test from "node:test";
import { shoot } from "./render.mjs";

const flaky = (failures, message = "Protocol error (Page.captureScreenshot): Unable to capture screenshot") => {
  let calls = 0;
  return { get calls() { return calls; }, async screenshot() { calls += 1; if (calls <= failures) throw new Error(message); return Buffer.from("jpeg"); } };
};

test("retries a transient Chromium capture failure", async () => {
  const page = flaky(2);
  assert.deepEqual(await shoot(page, {}, { delayMs: 1 }), Buffer.from("jpeg"));
  assert.equal(page.calls, 3);
});

test("gives up after the last attempt, and never retries other errors", async () => {
  await assert.rejects(shoot(flaky(3), {}, { delayMs: 1 }), /Unable to capture screenshot/);
  const page = flaky(1, "Target closed");
  await assert.rejects(shoot(page, {}, { delayMs: 1 }), /Target closed/);
  assert.equal(page.calls, 1);
});

test("retries a capture that ran out of time on a busy host", async () => {
  const page = flaky(1, "page.screenshot: Timeout 30000ms exceeded.\nCall log:\n  - taking page screenshot");
  assert.deepEqual(await shoot(page, {}, { delayMs: 1 }), Buffer.from("jpeg"));
  assert.equal(page.calls, 2);
});

test("gives each capture a longer timeout than Playwright's default", async () => {
  let seen;
  await shoot({ async screenshot(options) { seen = options; return Buffer.from("jpeg"); } }, { type: "jpeg" });
  assert.equal(seen.timeout, 60_000);
  assert.equal(seen.type, "jpeg");
});
