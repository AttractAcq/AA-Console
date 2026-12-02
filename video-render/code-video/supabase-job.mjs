import { createHash } from "node:crypto";
import { runApprovedBriefJob } from "./approved-job.mjs";
import { captureStills, renderVideo } from "./render.mjs";

/**
 * theme and images come from the agent runtime, which resolves the client's
 * brand with the same theme code as the page builder and embeds any cleared
 * proof photos the storyboard cites.
 */
export async function runSupabaseLocalVideoJob(sb, row, { signal, theme = null, images = {}, voice = null, critic = null } = {}) {
  const lease = { p_job_id: row.id, p_lease_owner: row.lease_owner };
  const bucket = sb.storage.from("client-media");
  const job = {
    clientId: row.client_id,
    briefId: row.input_id,
    profile: row.params?.profile,
    approvalDigest: row.params?.approval_digest,
  };

  async function loadApprovedBrief() {
    signal?.throwIfAborted();
    const request = sb.rpc("local_video_worker_input_v1", lease);
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error) throw new Error(`Could not load the approved local render input: ${error.message ?? error}`, { cause: error });
    return data;
  }

  return runApprovedBriefJob({
    job,
    bucket,
    theme,
    images,
    voice,
    signal,
    critic,
    stills: captureStills,
    loadApprovedBrief,
    render: (args) => renderVideo({ ...args, signal }),
    async fileForReview({ key, receipt }) {
      const snapshot = await loadApprovedBrief();
      if (!snapshot?.object_id) throw new Error("The approved private render is unavailable.");
      const { data: object, error: downloadError } = await bucket.download(key);
      if (downloadError || !object) {
        throw new Error("Could not verify the private render before filing.", { cause: downloadError });
      }
      const bytes = Buffer.from(await object.arrayBuffer());
      if (bytes.length !== receipt.bytes || createHash("sha256").update(bytes).digest("hex") !== receipt.sha256) {
        throw new Error("Private MP4 differs from the approved render receipt.");
      }

      signal?.throwIfAborted();
      const request = sb.rpc("file_local_video_worker_render_v1", {
        ...lease,
        p_sha256: receipt.sha256,
        p_file_bytes: receipt.bytes,
        p_width: receipt.width,
        p_height: receipt.height,
        p_fps: receipt.fps,
        p_frames: receipt.frames,
        p_object_id: snapshot.object_id,
        p_object_version: snapshot.object_version,
        p_object_updated_at: snapshot.object_updated_at,
      });
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      if (error || !data) {
        throw new Error(`Could not file the private render for review: ${error?.message ?? "no review item was returned"}`, { cause: error });
      }
      return data;
    },
  });
}
