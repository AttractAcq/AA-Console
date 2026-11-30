import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { storeVerifiedRender } from "./verified-file.mjs";

const bytes = Buffer.from("exact render");
const receipt = { bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };

test("verifies the readback even after an ambiguous upload response", async () => {
  const bucket = {
    async upload(key, data, options) {
      assert.equal(key, "private/draft.mp4");
      assert.deepEqual(data, bytes);
      assert.equal(options.upsert, false);
      return { error: { message: "response lost" } };
    },
    async download() { return { data: new Blob([bytes]) }; },
  };
  assert.deepEqual(await storeVerifiedRender({ bucket, key: "private/draft.mp4", bytes, receipt }), bytes);
});

test("refuses corrupt local files and occupied keys with different bytes", async () => {
  await assert.rejects(storeVerifiedRender({ bucket: {}, key: "draft.mp4", bytes: Buffer.alloc(2), receipt }), /Local MP4/);
  const bucket = { async upload() { return { error: { message: "exists" } }; },
    async download() { return { data: new Blob([Buffer.alloc(bytes.length)]) }; } };
  await assert.rejects(storeVerifiedRender({ bucket, key: "draft.mp4", bytes, receipt }), /Private MP4 differs/);
});
