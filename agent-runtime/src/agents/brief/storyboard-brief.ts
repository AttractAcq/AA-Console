// The brief agent's video path: an approved idea becomes a motion-graphics
// storyboard for the local video worker.
//
// Two passes, both on the storyboard model (Claude Opus 5.5 by default):
//   1. A writer drafts the storyboard as a senior social video creative would.
//   2. A reviewer reads it cold, as the person who has to sit through it, and
//      either approves it or returns a corrected version with its reasons.
// Both submissions go through the same checks in code (storyboard.ts), and a
// failing submission is sent back to the model in the same conversation.

import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropicKeyForAgent, type RuntimeConfig } from "../../config.js";
import type { AgentRow } from "../../orchestration/registry.js";
import type { JobResult } from "../../orchestration/dispatch.js";
import type { AgentJobRow } from "../../queue.js";
import { appendEvent } from "../../queue.js";
import { ProviderError, runAgentLoop } from "../../tools/anthropic.js";
import type { ProofRecord } from "../proof.js";
import { proofIdForRef } from "../proof.js";
import { VOICE_MENU } from "../../video/voices.js";
import {
  asStoryboard,
  SCENE_TEMPLATES,
  STORYBOARD_SCHEMA,
  storyboardColumns,
  storyboardMarkdown,
  storyboardProblems,
  type Storyboard,
} from "./storyboard.js";

/** The brief fields a storyboard brief still carries in words. */
export const STORYBOARD_BRIEF_FIELDS = [
  ["hook", "The first thing the viewer sees and hears, in one line. It must match scene 1."],
  ["premise", "The idea restated in one line, so anyone reviewing knows what the video says."],
  ["argument", "How the video earns its claim, in order: what each scene does for the viewer."],
  ["proof", "The specific proof point this video uses. Empty if there is none on file — the video must then work without one."],
  ["visual_direction", "The overall motion feel in a sentence or two: pace, energy, what kind of graphics. Colours and fonts come from the brand automatically."],
  ["channel_intent", "Where this runs and how it will be watched (muted feed, sound-on Reels, Stories)."],
  ["production_notes", "Anything a reviewer should know that no other field covers. 'None' if nothing."],
] as const;

export interface StoryboardBriefInput {
  sb: SupabaseClient;
  runtime: RuntimeConfig;
  agent: AgentRow;
  job: AgentJobRow;
  deadlineAt: number;
  idea: { id: string; title: string; body: string | null; content_format: string | null; target_platform: string | null };
  /** The full context block the brief prompt already assembles: idea, campaign, pillar, strategy, voice, proof, identity. */
  contextPrompt: string;
  usableProof: ProofRecord[];
  pinnedProofId: string | null;
  brandNeverDo: string | null;
  selectionGate: () => Promise<JobResult | null>;
  persistedBriefId: () => Promise<string | null>;
  handOff: (briefId: string | null) => Promise<void>;
  slotPlatform: string | null;
  /** A Motion Design VSL: 16:9, longer, written for a viewer who chose to watch. */
  vsl?: { targetSeconds: number };
}

/** What changes when the video is a VSL rather than a social post. */
export const VSL_ADDENDUM = `THIS VIDEO IS A VSL (VIDEO SALES LETTER)
It is 16:9, plays on a landing page, in a sales email or on YouTube, and runs 20–120 seconds. The viewer pressed play, so the hook may take up to 6 seconds, but it still opens on their problem, never on the business.
- Structure: hook (the viewer's problem in their words) → what it costs them → the mechanism (why this works, shown) → proof → the offer → one CTA.
- Use the width: compare, split, stat_stack and steps read well side by side. Scenes may run up to 12 seconds where the mechanism or proof needs room.
- Calm or natural pace; the voiceover carries the argument and the screen makes each point concrete.
- Set aspect to 16:9.`;

export const STORYBOARD_SYSTEM = `You are a senior social video creative at Attract Acquisition. You write storyboards for short faceless videos: animated motion graphics, quick transitions, a voiceover, a music bed and sound effects. A motion designer renders exactly what you write, so every scene must be specific enough to build without a question.

HOW A GOOD SHORT VIDEO WORKS
- The first 1.5 seconds decide everything. Scene 1 is a hook: a claim, a contradiction, or the viewer's own situation in their own words. Never a logo, a greeting or the business name.
- One idea per scene. The voiceover says it; the screen punches it. The headline is not a transcript of the line — it is the 2–9 words the viewer must remember.
- Show, don't list. Choose the template that makes the idea visible: a number counting up, a list ticking off, a phone screen filling with notifications, a before wiping to an after. Use headline_support only when nothing more visual fits.
- Rhythm. Short scenes early (2–3s), a longer one where the mechanism or proof lands, then a clean CTA. Vary templates and transitions; don't repeat the same one three times running.
- Sound design follows the cut: a whoosh on slides, a pop on a reveal, a tick on each checklist item, a riser into the CTA. "none" is fine on quiet scenes.
- Write the voiceover to be said out loud: short sentences, contractions, the viewer's words. Read it at the chosen pace and check it fits the scene length.
- End on one action, on a logo_end_card, with the CTA as its headline.

THE VOICES (voice.voice_id; empty for the client's default)
${VOICE_MENU}
Choose one only when the brand or audience clearly calls for it; otherwise leave it empty.

THE TEMPLATES
${Object.entries(SCENE_TEMPLATES).map(([id, what]) => `- ${id}: ${what}`).join("\n")}

ABSOLUTE RULES
- Only use proof you were given, cited by its reference. A quote is copied verbatim from a cleared record.
- Only use figures you were given. Any price, count, percentage or rating not in the material is rejected automatically.
- Never invent a customer, result, timeline, guarantee or credential.
- Use the client's identity details exactly as given; never a placeholder.
- Respect the brand voice and anything the strategy or brand says never to do.`;

export const STORYBOARD_REVIEW_SYSTEM = `You review video storyboards for Attract Acquisition before a client sees them. You are the viewer: a busy person scrolling a feed with the sound off half the time.

Read the storyboard scene by scene and judge it:
- Would scene 1 stop you within 1.5 seconds? Is it about you, or about the business?
- Does every scene earn its seconds, or could it be cut?
- Does the screen show the idea, or just repeat the words? Is the template the most visual one available?
- Does the voiceover sound like a person talking? Does each line fit its scene?
- Is anything claimed that the material does not support?
- Is the CTA one clear action?

If it is already good, approve it unchanged. If not, return a corrected storyboard that fixes what you found and keeps what works. Do not rewrite for the sake of it.`;

function storyboardSubmitTool(proofRefs: string[]) {
  const refs = proofRefs.filter((r) => r.trim());
  return {
    name: "submit_storyboard_brief",
    description: "Submit the video brief and its storyboard. Call this exactly once (again only if a submission is sent back).",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short production title for this video." },
        ...Object.fromEntries(STORYBOARD_BRIEF_FIELDS.map(([name, description]) => [name, { type: "string", description }])),
        ...(refs.length
          ? { proof_ref: { type: "string", enum: [...refs, ""], description: "The proof record this video relies on, or empty if none." } }
          : {}),
        storyboard: STORYBOARD_SCHEMA,
      },
      required: ["title", ...STORYBOARD_BRIEF_FIELDS.map(([name]) => name), ...(refs.length ? ["proof_ref"] : []), "storyboard"],
      additionalProperties: false,
    },
  };
}

const reviewTool = {
  name: "submit_review",
  description: "Submit your review. Call this exactly once (again only if a submission is sent back).",
  inputSchema: {
    type: "object",
    properties: {
      verdict: { type: "string", enum: ["approve", "revise"], description: "approve: the storyboard is ready as written. revise: you are returning a corrected one." },
      notes: { type: "string", description: "What you changed and why, in two to four sentences a person can check. 'Approved as written' if nothing." },
      storyboard: STORYBOARD_SCHEMA,
    },
    required: ["verdict", "notes", "storyboard"],
    additionalProperties: false,
  },
};

function failure(error: unknown, usage?: { inputTokens: number; outputTokens: number; costUsd: number }): JobResult {
  if (error instanceof ProviderError) {
    const u = error.usage ?? usage;
    return {
      ok: false,
      retryable: error.retryable,
      failureMessage: error.message,
      usage: u ? { inputTokens: u.inputTokens, outputTokens: u.outputTokens, costUsd: u.costUsd } : undefined,
    };
  }
  throw error;
}

export async function runStoryboardBrief(input: StoryboardBriefInput): Promise<JobResult> {
  const { sb, runtime, agent, job, deadlineAt, idea } = input;
  const contentFormat = idea.content_format ?? "single";
  const model = runtime.videoStoryboardModel ?? runtime.model;
  const apiKey = anthropicKeyForAgent(runtime, agent.agent_key);
  const refs = input.usableProof.map((p) => p.ref_number ?? "").filter(Boolean);
  const submitTool = storyboardSubmitTool(refs);

  const format = input.vsl
    ? `A 16:9 video sales letter (VSL) of about ${input.vsl.targetSeconds} seconds.`
    : `A 9:16 ${contentFormat === "single" ? "feed video post" : contentFormat} for ${idea.target_platform ?? input.slotPlatform ?? "social media"}.`;
  const prompt = `Write the video brief and storyboard for this ${input.vsl ? "VSL request" : "approved idea"}.

FORMAT
${format}
${input.brandNeverDo ? `\nBRAND — NEVER DO\n${input.brandNeverDo}\n` : ""}
${input.contextPrompt}

THE FIELDS
${STORYBOARD_BRIEF_FIELDS.map(([name, description]) => `- ${name}: ${description}`).join("\n")}
- storyboard: the scenes, as described in your instructions.

Call ${submitTool.name} once when you are done.`;

  // Every figure must come from what the writer was given.
  const ctx = { sourceText: prompt, proof: input.usableProof, contentFormat: input.vsl ? "vsl" : contentFormat };
  const system = input.vsl ? `${STORYBOARD_SYSTEM}\n\n${VSL_ADDENDUM}` : STORYBOARD_SYSTEM;
  const reviewSystem = input.vsl
    ? `${STORYBOARD_REVIEW_SYSTEM}\n\nThis is a VSL: the viewer chose to watch on a landing page or YouTube. Judge it as a sales argument that must hold attention to the CTA, not as a feed post.`
    : STORYBOARD_REVIEW_SYSTEM;
  const check = (raw: unknown) => {
    const problems = storyboardProblems(asStoryboard(raw), ctx);
    return problems.length ? problems.map((p) => `- ${p}`).join("\n") : null;
  };

  await appendEvent(sb, job.id, `Writing video storyboard for "${idea.title}".`);

  let written;
  try {
    written = await runAgentLoop({
      apiKey, model, timeoutMs: runtime.providerTimeoutMs, deadlineAt,
      system, prompt, submitTool, enableWebSearch: false,
      effort: "high",
      validate: (submitted) => check(submitted.storyboard),
    });
  } catch (error) {
    return failure(error);
  }
  let usage = { inputTokens: written.usage.inputTokens, outputTokens: written.usage.outputTokens, costUsd: written.usage.costUsd };
  const submitted = written.submitted;
  let storyboard = asStoryboard(submitted.storyboard);
  const writerProblems = storyboardProblems(storyboard, ctx);
  if (writerProblems.length) {
    return { ok: false, retryable: true, usage, failureMessage: `The storyboard did not meet the contract: ${writerProblems.slice(0, 4).join(" ")}` };
  }

  // The review pass. A failed review is not fatal: the writer's storyboard
  // already passed every check, so it stands and the event log says so.
  let reviewNote = "";
  try {
    const reviewed = await runAgentLoop({
      apiKey, model, timeoutMs: runtime.providerTimeoutMs, deadlineAt,
      system: reviewSystem,
      prompt: `${prompt}\n\nTHE STORYBOARD TO REVIEW\n${JSON.stringify(storyboard, null, 2)}\n\nCall ${reviewTool.name} once.`,
      submitTool: reviewTool, enableWebSearch: false, effort: "high",
      validate: (r) => check(r.storyboard),
    });
    usage = {
      inputTokens: usage.inputTokens + reviewed.usage.inputTokens,
      outputTokens: usage.outputTokens + reviewed.usage.outputTokens,
      costUsd: usage.costUsd + reviewed.usage.costUsd,
    };
    const revised = asStoryboard(reviewed.submitted.storyboard);
    reviewNote = String(reviewed.submitted.notes ?? "").trim();
    if (reviewed.submitted.verdict === "revise" && storyboardProblems(revised, ctx).length === 0) {
      storyboard = revised;
    }
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    reviewNote = `Review pass did not complete (${error.message}); the writer's storyboard stands.`;
  }

  if (input.pinnedProofId && proofIdForRef(input.usableProof, submitted.proof_ref) !== input.pinnedProofId) {
    return { ok: false, retryable: true, failureMessage: "The brief must cite the selected proof source.", usage };
  }

  const field = (name: string) => String(submitted[name] ?? "").trim();
  const board = storyboardMarkdown(storyboard);
  const body = [
    ...STORYBOARD_BRIEF_FIELDS.map(([name]) => [name, field(name)] as const)
      .filter(([, value]) => value)
      .map(([name, value]) => `## ${name.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())}\n\n${value}`),
    `## Storyboard\n\n${board}`,
    reviewNote ? `## Review\n\n${reviewNote}` : "",
  ].filter(Boolean).join("\n\n");
  const columns = storyboardColumns(storyboard);
  const title = field("title") || idea.title;

  const finalSelectionBlock = await input.selectionGate();
  if (finalSelectionBlock) return { ...finalSelectionBlock, usage };
  const { error } = await sb.from("client_briefs").insert({
    client_id: job.client_id,
    source_idea_id: idea.id,
    title: title.slice(0, 300),
    body,
    avatar_brief: null,
    editor_brief: `# Motion brief\n\nRendered by the local video worker from the storyboard below.\n\n${board}`,
    hook: field("hook") || null,
    premise: field("premise") || null,
    argument: field("argument") || null,
    proof: field("proof") || null,
    visual_direction: field("visual_direction") || null,
    channel_intent: field("channel_intent") || null,
    ...columns,
    production_method: "code_video",
    proof_asset_id: proofIdForRef(input.usableProof, submitted.proof_ref),
    media_type: "video",
    content_format: contentFormat,
    target_platform: idea.target_platform ?? input.slotPlatform ?? null,
    status: "draft",
    job_id: job.id,
  });
  if (error) {
    if (error.code !== "23505" || !(await input.persistedBriefId())) {
      throw new Error(`Failed to write brief: ${error.message}`);
    }
  }

  await appendEvent(sb, job.id, `Wrote video storyboard "${title}" (${storyboard.scenes.length} scenes).${reviewNote ? ` Review: ${reviewNote}` : ""}`, "info", { cost_usd: usage.costUsd });
  await input.handOff(await input.persistedBriefId());
  return { ok: true, retryable: false, usage };
}
