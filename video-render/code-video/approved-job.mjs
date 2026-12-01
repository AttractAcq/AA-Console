import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RENDERABLE_STATUSES, scenePlanFromApprovedBrief } from "./approved-brief.mjs";
import { inspectRender } from "./receipt.mjs";
import { compileTimeline } from "./timeline.mjs";
import { compileStoryboard } from "./storyboard.mjs";
import { storeVerifiedRender } from "./verified-file.mjs";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const sha256 = /^[\da-f]{64}$/i;

/**
 * Process one leased job. The caller persists and claims the job, loads the
 * current exact approval, and files the result in a transaction that rechecks
 * the same approval and deduplicates the originating module's review item.
 */
export async function runApprovedBriefJob({
  job, bucket, loadApprovedBrief, fileForReview, render, probe = inspectRender,
  theme = null, images = {},
}) {
  if (!uuid.test(job.clientId) || !uuid.test(job.briefId) || !sha256.test(job.approvalDigest)
    || !["social", "motion"].includes(job.profile)) {
    throw new Error("The render job has an invalid approved brief identity.");
  }
  async function currentBrief() {
    const brief = await loadApprovedBrief(job);
    if (!brief || brief.id !== job.briefId || brief.client_id !== job.clientId
      || !RENDERABLE_STATUSES.has(brief.status) || brief.approval_digest !== job.approvalDigest) {
      throw new Error("The job's exact brief approval is no longer current.");
    }
    return brief;
  }
  // A brief with a storyboard renders as motion graphics in the client's
  // theme. An older brief without one keeps the caption renderer.
  const approved = await currentBrief();
  const motion = approved.video_storyboard && typeof approved.video_storyboard === "object";
  const storyboard = motion
    ? { storyboard: approved.video_storyboard, theme, images }
    : scenePlanFromApprovedBrief(approved, job.profile);
  const timeline = motion
    ? compileStoryboard(approved.video_storyboard, job.profile)
    : compileTimeline(storyboard, job.profile);
  const key = `${job.clientId}/video/approved-briefs/${job.briefId}/${job.approvalDigest}/${job.profile}.mp4`;
  const dir = await mkdtemp(join(tmpdir(), "aa-approved-video-"));
  try {
    const output = join(dir, "candidate.mp4");
    const existing = await bucket.download(key);
    let receipt;
    if (existing.data && !existing.error) {
      await writeFile(output, Buffer.from(await existing.data.arrayBuffer()), { mode: 0o600 });
      receipt = await probe(output, timeline, false);
    } else {
      const status = String(existing.error?.statusCode ?? "");
      if (status !== "404") {
        throw new Error("Could not determine whether an exact private MP4 already exists.", { cause: existing.error });
      }
      const plan = join(dir, "storyboard.json");
      await writeFile(plan, JSON.stringify(storyboard), { mode: 0o600 });
      ({ receipt } = await render({ plan, profile: job.profile, output }));
      await currentBrief();
      await storeVerifiedRender({ bucket, key, bytes: await readFile(output), receipt });
    }
    await currentBrief();
    return await fileForReview({ job, key, receipt });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
