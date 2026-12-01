import { createHash } from "node:crypto";

/**
 * Publish a render only into private storage, with a byte-verified receipt.
 * An existing object is accepted only when it matches the expected receipt.
 * The caller binds the key and final filing operation to a current approval.
 */
export async function storeVerifiedRender({ bucket, key, bytes, receipt }) {
  const matches = (value) => value.length === receipt.bytes
    && createHash("sha256").update(value).digest("hex") === receipt.sha256;
  if (!matches(bytes)) throw new Error("Local MP4 differs from its render receipt.");

  const uploaded = await bucket.upload(key, bytes, { contentType: "video/mp4", upsert: false });
  // A worker may have uploaded the exact file before losing its response.
  // Reading it back resolves both a completed upload and a same-key retry.
  const readback = await bucket.download(key);
  if (readback.error || !readback.data) {
    throw new Error("Could not read the private MP4 after upload.", {
      cause: readback.error ?? uploaded.error,
    });
  }
  const stored = Buffer.from(await readback.data.arrayBuffer());
  if (!matches(stored)) throw new Error("Private MP4 differs from its render receipt.");
  return stored;
}
