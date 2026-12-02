import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RENDERABLE_STATUSES, scenePlanFromApprovedBrief } from "./approved-brief.mjs";
import { inspectRender } from "./receipt.mjs";
import { compileTimeline } from "./timeline.mjs";
import { compileAny } from "./stages.mjs";
import { narrateStoryboard, timeToNarration } from "./narrate.mjs";
import { mixSoundtrack, writeSoundtrack } from "./soundtrack.mjs";
import { resolveVoice } from "./voices.mjs";
import { applyPresentationAdjustments } from "./critic-patch.mjs";
import { storeVerifiedRender } from "./verified-file.mjs";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const sha256 = /^[\da-f]{64}$/i;

/**
 * Process one leased job. The caller persists and claims the job, loads the
 * current exact approval, and files the result in a transaction that rechecks
 * the same approval and deduplicates the originating module's review item.
 */
/**
 * The timeline an already-stored render was made with: this attempt's frame
 * size and rate, and the length the earlier attempt recorded in its sidecar.
 * Without a readable sidecar, this attempt's own timeline.
 */
export async function storedTimeline(bucket, key, timeline) {
  try {
    const stored = await bucket.download(`${key}.timeline.json`);
    if (!stored?.data || stored.error) return null;
    const seconds = Number(JSON.parse(await stored.data.text())?.seconds);
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    return { ...timeline, totalFrames: Math.round(seconds * timeline.fps) };
  } catch {
    return null;
  }
}

/** The scene timings stored beside a story render, written before the MP4. */
function sceneSidecar(timeline, qa) {
  return {
    version: 1,
    seconds: timeline.totalFrames / timeline.fps,
    scenes: timeline.scenes.map((s) => ({ scene: s.index + 1, start: s.start / timeline.fps, end: s.end / timeline.fps, headline: s.headline })),
    qa,
  };
}

export async function runApprovedBriefJob({
  job, bucket, loadApprovedBrief, fileForReview, render, probe = inspectRender,
  theme = null, images = {}, voice = null, speak = undefined, signal = undefined,
  critic = null, stills = null, maxCriticRounds = 2,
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
  // Voice first: the narration sets each scene's length and its word timings,
  // so the visuals land on the words.
  const narration = motion
    ? await narrateStoryboard(approved.video_storyboard, {
      voice: resolveVoice(approved.video_storyboard.voice?.voice_id, voice), speak, signal,
    })
    : [];
  let timed = motion ? timeToNarration(approved.video_storyboard, narration) : null;
  // Automatic QA before anyone sees it: stills of every scene and the stage's
  // own layout problems go to the critic, which may adjust presentation only.
  // A critic failure never blocks the render; the video is filed as written.
  const qa = { rounds: 0, applied: [], notes: [] };
  if (motion && critic && stills) {
    let base = approved.video_storyboard;
    for (let round = 0; round < maxCriticRounds; round += 1) {
      try {
        const shot = await stills({ storyboard: timed, profile: job.profile, theme, images, signal });
        const verdict = await critic({ storyboard: timed, stills: shot.stills, issues: shot.issues, round });
        qa.rounds += 1;
        if (verdict?.notes) qa.notes.push(verdict.notes);
        if (verdict?.verdict !== "adjust") break;
        const { storyboard: adjusted, applied } = applyPresentationAdjustments(base, verdict.adjustments, job.profile);
        if (!applied.length) break;
        qa.applied.push(...applied);
        base = adjusted;
        timed = timeToNarration(adjusted, narration);
      } catch (error) {
        if (signal?.aborted) throw error;
        qa.notes.push(`QA skipped: ${error instanceof Error ? error.message : String(error)}`);
        break;
      }
    }
  }
  const storyboard = motion
    ? { storyboard: timed, theme, images }
    : scenePlanFromApprovedBrief(approved, job.profile);
  const timeline = motion
    ? compileAny(timed, job.profile)
    : compileTimeline(storyboard, job.profile);
  const key = `${job.clientId}/video/approved-briefs/${job.briefId}/${job.approvalDigest}/${job.profile}.mp4`;
  const dir = await mkdtemp(join(tmpdir(), "aa-approved-video-"));
  try {
    const output = join(dir, "candidate.mp4");
    let existing = await bucket.download(key);
    let receipt;
    // A story render's timings are stored before its MP4, so a story MP4 with
    // no timings is one an attempt uploaded and then died before recording
    // (renders stored before that order changed). Nothing filed it: filing
    // comes last. It cannot be checked against this attempt's timeline (the
    // QA critic is a model and may adjust differently) and the key is
    // write-once, so remove it and render again rather than fail for good.
    const recorded = motion && existing.data && !existing.error
      ? await storedTimeline(bucket, key, timeline)
      : null;
    if (motion && existing.data && !existing.error && !recorded) {
      const removed = await bucket.remove([key]);
      if (removed?.error) throw new Error("Could not clear an unrecorded earlier render.", { cause: removed.error });
      existing = { error: { statusCode: "404" } };
    }
    if (existing.data && !existing.error) {
      // A retry finds the MP4 an earlier attempt stored. Check it against the
      // timings that attempt saved beside it.
      await writeFile(output, Buffer.from(await existing.data.arrayBuffer()), { mode: 0o600 });
      receipt = await probe(output, recorded ?? timeline, motion);
    } else {
      const status = String(existing.error?.statusCode ?? "");
      if (status !== "404") {
        throw new Error("Could not determine whether an exact private MP4 already exists.", { cause: existing.error });
      }
      const plan = join(dir, "storyboard.json");
      await writeFile(plan, JSON.stringify(storyboard), { mode: 0o600 });
      // A storyboard gets a soundtrack: narration, music bed and sound effects.
      const audio = motion ? await writeSoundtrack(join(dir, "soundtrack.wav"), mixSoundtrack(timeline, narration)) : undefined;
      ({ receipt } = await render({ plan, profile: job.profile, output, audio }));
      await currentBrief();
      if (motion) {
        // When each scene starts, so a reviewer's "at 0:12" maps to a scene,
        // and what automatic QA changed. Stored before the MP4, so every
        // stored story MP4 has the timings a retry checks it against.
        const sidecar = sceneSidecar(timeline, qa);
        const upload = await bucket.upload(`${key}.timeline.json`, Buffer.from(JSON.stringify(sidecar)), { contentType: "application/json", upsert: true });
        if (upload?.error) throw new Error("Could not store the render's scene timings.", { cause: upload.error });
      }
      await storeVerifiedRender({ bucket, key, bytes: await readFile(output), receipt });
    }
    await currentBrief();
    return await fileForReview({ job, key, receipt });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
