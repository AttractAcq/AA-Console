// Video revision: review comments on a rendered video become an edit of its
// storyboard, and the local worker renders the new version.
//
// Unlike the automatic critic, this may change words: a person asked for the
// change. Everything else a revision touches is still held to the storyboard
// contract (storyboard.ts), and the brief's previous storyboard is kept on the
// request so the change can be read back.

import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropicKeyForAgent, type RuntimeConfig } from "../../config.js";
import type { AgentRow } from "../../orchestration/registry.js";
import type { JobResult } from "../../orchestration/dispatch.js";
import type { AgentJobRow } from "../../queue.js";
import { appendEvent } from "../../queue.js";
import { ProviderError, runAgentLoop } from "../../tools/anthropic.js";
import { loadUsableProof } from "../proof.js";
import { VOICE_MENU } from "../../video/voices.js";
import {
  asStoryboard,
  SCENE_TEMPLATES,
  STORYBOARD_SCHEMA,
  storyboardColumns,
  storyboardFormat,
  storyboardProblems,
  type Storyboard,
} from "../brief/storyboard.js";
import { isStory, STORY_SCHEMA, storyColumns, storyProblems, type StoryStoryboard } from "../brief/story.js";
import { illustrationMenu } from "../../video/illustrations.js";

export interface RevisionComment { text: string; at_seconds?: number | null }
export interface SceneTiming { scene: number; start: number; end: number; headline?: string }

/** Which scene a timestamped comment is about. */
export function sceneAt(timings: SceneTiming[], seconds: number | null | undefined): number | null {
  if (seconds === null || seconds === undefined || !timings.length) return null;
  const hit = timings.find((t) => seconds >= t.start && seconds < t.end);
  return hit ? hit.scene : seconds >= timings.at(-1)!.end ? timings.at(-1)!.scene : null;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function commentList(comments: RevisionComment[], timings: SceneTiming[]): string {
  return comments.map((c, i) => {
    const scene = sceneAt(timings, c.at_seconds);
    const where = typeof c.at_seconds === "number"
      ? ` (at ${clock(c.at_seconds)}${scene ? `, scene ${scene}` : ""})` : " (whole video)";
    return `${i + 1}.${where} ${c.text.trim()}`;
  }).join("\n");
}

const REVISE_RULES = `Do what the comments ask, and nothing else:
- Change only the beats, words and settings the comments are about. Every other beat comes back exactly as it was.
- A timestamped comment is about the beat playing at that moment.
- If a comment asks for something the material cannot support (a figure, a claim, a testimonial you were not given), leave it out and say so in your notes.`;

export const REVISE_SYSTEM = `You revise the storyboard of a video, a 9:16 social video or a 16:9 VSL, after a person reviewed the rendered video and left comments. A motion designer re-renders exactly what you return. Keep its aspect.

${REVISE_RULES}
- Keep the storyboard rules: a hook first, a CTA on a logo_end_card last, voiceover lines that fit their scenes, only given figures, only cleared proof.

THE TEMPLATES
${Object.entries(SCENE_TEMPLATES).map(([id, what]) => `- ${id}: ${what}`).join("\n")}

THE VOICES
${VOICE_MENU}`;

/** For a version 2 story: the same rules, and it stays a story. */
export const REVISE_STORY_SYSTEM = `You revise an animated video story, a 9:16 social video or a 16:9 VSL, after a person reviewed the rendered video and left comments. A motion designer re-animates exactly what you return. Keep its aspect and keep it a story: the same hero, one world that carries on from beat to beat, ideas acted out by the cast.

${REVISE_RULES}
- Keep the story rules: a hook first, a CTA last, actors that carry over between beats, only actions each illustration can do, voiceover lines that fit their beats, only given figures, only cleared proof.
- A comment about how something looks is usually answered with a different illustration, action, size, place, mood or camera, not more words.

THE ILLUSTRATIONS (and their actions; every actor can also: none, bounce, shake, pulse, spin, grow, shrink, float, tilt, fall)
${illustrationMenu()}

THE VOICES
${VOICE_MENU}`;

const reviseToolFor = (schema: unknown) => ({
  name: "submit_revision",
  description: "Submit the revised storyboard. Call this exactly once (again only if a submission is sent back).",
  inputSchema: {
    type: "object",
    properties: {
      notes: { type: "string", description: "What you changed for each comment, and anything you could not do and why. A person reads this." },
      storyboard: schema,
    },
    required: ["notes", "storyboard"],
    additionalProperties: false,
  },
});
const reviseTool = reviseToolFor(STORYBOARD_SCHEMA);
const reviseStoryTool = reviseToolFor(STORY_SCHEMA);

export async function runVideoReviseJob(
  sb: SupabaseClient,
  runtime: RuntimeConfig,
  agent: AgentRow,
  job: AgentJobRow,
  deadlineAt: number,
): Promise<JobResult> {
  if (job.input_table !== "video_revision_requests" || !job.input_id || !job.client_id) {
    return { ok: false, retryable: false, failureMessage: "A revision job needs its revision request." };
  }
  const fail = async (message: string, retryable = false, usage?: JobResult["usage"]): Promise<JobResult> => {
    await sb.from("video_revision_requests").update({ status: "failed", notes: message, updated_at: new Date().toISOString() }).eq("id", job.input_id!);
    return { ok: false, retryable, failureMessage: message, usage };
  };

  const { data: request, error } = await sb.from("video_revision_requests")
    .select("id, client_id, asset_id, brief_id, comments, status").eq("id", job.input_id).maybeSingle();
  if (error) throw new Error(`Could not load the revision request: ${error.message}`);
  if (!request || request.client_id !== job.client_id) return { ok: false, retryable: false, failureMessage: "The revision request is unavailable." };
  if (!["queued", "revising"].includes(request.status as string)) return { ok: true, retryable: false };

  const [{ data: brief }, { data: asset }] = await Promise.all([
    sb.from("client_briefs").select("id, title, body, content_format, video_storyboard").eq("id", request.brief_id).maybeSingle(),
    sb.from("client_media_assets").select("id, storage_path").eq("id", request.asset_id).maybeSingle(),
  ]);
  if (!brief?.video_storyboard || !asset?.storage_path) return fail("The video or its storyboard is no longer available.");
  const previous = asStoryboard(brief.video_storyboard);
  // A story is revised as a story: its own prompt, schema and checks.
  const story = isStory(brief.video_storyboard);
  const tool = story ? reviseStoryTool : reviseTool;
  const problemsOf = (value: unknown) => story ? storyProblems(value as StoryStoryboard, ctx) : storyboardProblems(asStoryboard(value), ctx);

  // When each scene played in the version that was reviewed.
  let timings: SceneTiming[] = [];
  const sidecar = await sb.storage.from("client-media").download(`${asset.storage_path}.timeline.json`);
  if (sidecar.data) {
    try { timings = (JSON.parse(await sidecar.data.text()) as { scenes?: SceneTiming[] }).scenes ?? []; } catch { timings = []; }
  }

  await sb.from("video_revision_requests").update({ status: "revising", previous_storyboard: previous, updated_at: new Date().toISOString() }).eq("id", request.id);
  const comments = (request.comments as RevisionComment[]) ?? [];
  const proof = await loadUsableProof(sb, job.client_id);
  const prompt = `THE BRIEF
${brief.title}

${brief.body ?? ""}

THE STORYBOARD THAT WAS RENDERED
${JSON.stringify(previous, null, 2)}

${timings.length ? `WHEN EACH SCENE PLAYED\n${timings.map((t) => `Scene ${t.scene}: ${clock(t.start)}–${clock(t.end)}${t.headline ? ` "${t.headline}"` : ""}`).join("\n")}\n` : ""}
THE REVIEWER'S COMMENTS
${commentList(comments, timings)}

Call ${tool.name} once.`;

  const ctx = { sourceText: prompt, proof, contentFormat: storyboardFormat(brief.content_format as string | null, previous.aspect) };
  await appendEvent(sb, job.id, `Revising "${brief.title}" from ${comments.length} comment${comments.length === 1 ? "" : "s"}.`);
  let result;
  try {
    result = await runAgentLoop({
      apiKey: anthropicKeyForAgent(runtime, agent.agent_key),
      model: runtime.videoStoryboardModel ?? runtime.model,
      timeoutMs: runtime.providerTimeoutMs, deadlineAt,
      system: story ? REVISE_STORY_SYSTEM : REVISE_SYSTEM, prompt, submitTool: tool, enableWebSearch: false, effort: "high",
      validate: (submitted) => {
        const problems = problemsOf(submitted.storyboard);
        return problems.length ? problems.map((p) => `- ${p}`).join("\n") : null;
      },
    });
  } catch (error) {
    if (error instanceof ProviderError) return fail(error.message, error.retryable);
    throw error;
  }
  const usage = { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, costUsd: result.usage.costUsd };
  const revised = result.submitted.storyboard;
  const problems = problemsOf(revised);
  if (problems.length) return fail(`The revision did not meet the storyboard contract: ${problems.slice(0, 4).join(" ")}`, true, usage);

  const notes = String(result.submitted.notes ?? "").trim();
  const columns = story ? storyColumns(revised as StoryStoryboard) : storyboardColumns(asStoryboard(revised));
  const { error: applyError } = await sb.rpc("apply_video_revision_v1", {
    p_request_id: request.id, p_storyboard: revised, p_script: columns.script,
    p_frame_plan: columns.frame_plan, p_call_to_action: columns.call_to_action, p_notes: notes,
  });
  if (applyError) return fail(`Could not apply the revision: ${applyError.message}`, false, usage);

  await appendEvent(sb, job.id, `Revised the storyboard and queued the re-render. ${notes}`, "info", { cost_usd: usage.costUsd });
  return { ok: true, retryable: false, usage };
}
