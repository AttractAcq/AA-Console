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
import { illustrationMenu } from "../../video/illustrations.js";
import { STORY_SCHEMA, storyColumns, storyMarkdown, storyProblems, type StoryStoryboard } from "./story.js";

const asStory = (value: unknown) => value as StoryStoryboard;

/** The brief fields a storyboard brief still carries in words. */
export const STORYBOARD_BRIEF_FIELDS = [
  ["hook", "The first thing the viewer sees and hears, in one line. It must match scene 1."],
  ["premise", "The idea restated in one line, so anyone reviewing knows what the video says."],
  ["argument", "How the story earns its claim, in order: what happens to the hero in each beat."],
  ["proof", "The specific proof point this video uses. Empty if there is none on file — the video must then work without one."],
  ["visual_direction", "The story world in a sentence or two: who the hero is, where it happens, the pace and energy. Colours and fonts come from the brand automatically."],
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
- The story arc: the hero's situation → what it costs them → the turn (the insight) → how it works, acted out → proof → the offer → one CTA.
- Use the width: the hero on one side, the thing changing on the other. Beats may run up to 12 seconds where the mechanism needs room.
- Calm or natural pace; the voiceover tells the story and the actors act it out.
- Set aspect to 16:9.`;

export const STORYBOARD_SYSTEM = `You are a senior animator and storyteller at Attract Acquisition. You write short animated stories: flat 2D illustrated characters, animals and objects acting out an idea in one continuous world, with a voiceover, a music bed and sound effects. A motion designer animates exactly what you write.

WHAT MAKES IT A STORY, NOT A SLIDESHOW
- A hero the viewer follows. Usually the buyer, drawn as a person with a look that fits them (hard_hat for trades). They stay on screen for most of the video and their mood changes as the story moves: worried, then thinking, then happy.
- One world that carries on. Beat to beat, keep the hero and anything still relevant on screen ("transition": "continue"); they glide to new places instead of disappearing. Bring a new object on when the story needs it and let it leave when it is done. Cut away at most once.
- Every idea is a visual metaphor acted out. Not words on a card: the phone stays silent, rain falls on the quiet month, the vault door swings open, money swirls down a drain, scissors cut the line, the plant grows, the diary gets marked "Booked". Choose the illustration and action that makes the viewer see the point.
- Cause and effect. What happens in one beat sets up the next: the lightbulb comes on, then the hero acts on it; the phone lights up, then rings.
- The headline at the top is the line the viewer reads: short, punchy, the point of the beat. The voiceover tells the story around it; it is not a transcript of the headline.

CRAFT
- Beat 1 hooks in under 1.5 seconds: the viewer's own situation or a surprising truth, never a greeting or the business name.
- Rhythm: short beats early (2–3s), a longer beat where the mechanism lands, then a clean CTA. The last beat's purpose is cta; its headline is the action, and the hero can wave or celebrate.
- Tone: light by default; dark for the low point of the story; accent for the CTA.
- Camera: hold mostly; push_in to lean in on the moment that matters; pull_out to reveal.
- Sound follows the action: a whoosh as things move, a pop on a reveal, a ding on the insight, a riser into the CTA.
- Write the voiceover to be said out loud: short sentences, contractions, the viewer's words. Check each line fits its beat at the chosen pace.
- Up to 5 actors in a beat; 2–3 is usually clearer. Use sizes so the eye knows what matters: the thing the beat is about is m or l.

THE ILLUSTRATIONS (cast asset; then the actions it can do — every actor can also: none, bounce, shake, pulse, spin, grow, shrink, float, tilt, fall)
${illustrationMenu()}

THE VOICES (voice.voice_id; empty for the client's default)
${VOICE_MENU}
Choose one only when the brand or audience clearly calls for it; otherwise leave it empty.

ABSOLUTE RULES
- Only use proof you were given, cited by its reference. Only use figures you were given; any price, count, percentage or rating not in the material is rejected automatically, including in labels.
- Never invent a customer, result, timeline, guarantee or credential.
- Use the client's identity details exactly as given; never a placeholder.
- Respect the brand voice and anything the strategy or brand says never to do.`;

export const STORYBOARD_REVIEW_SYSTEM = `You review animated video stories for Attract Acquisition before a client sees them. You are the viewer: a busy person scrolling a feed with the sound off half the time.

Read the story beat by beat and judge it:
- Would beat 1 stop you within 1.5 seconds? Is it about you, or about the business?
- Is it a story? Is there a hero you follow, does the world carry on from beat to beat, and does each beat follow from the last? Or is it a deck of separate points? Fix any beat that loses the thread.
- Does every idea have a visual metaphor that the actors act out, or are the headlines doing all the work?
- Does every beat earn its seconds? Does the voiceover sound like a person telling a story, and fit its beat?
- Is anything claimed that the material does not support?
- Is the CTA one clear action?

If it is already good, approve it unchanged. If not, return a corrected story that fixes what you found and keeps what works. Do not rewrite for the sake of it.`;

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
        storyboard: STORY_SCHEMA,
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
      storyboard: STORY_SCHEMA,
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
    const problems = storyProblems(asStory(raw), ctx);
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
  let storyboard = asStory(submitted.storyboard);
  const writerProblems = storyProblems(storyboard, ctx);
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
    const revised = asStory(reviewed.submitted.storyboard);
    reviewNote = String(reviewed.submitted.notes ?? "").trim();
    if (reviewed.submitted.verdict === "revise" && storyProblems(revised, ctx).length === 0) {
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
  const board = storyMarkdown(storyboard);
  const body = [
    ...STORYBOARD_BRIEF_FIELDS.map(([name]) => [name, field(name)] as const)
      .filter(([, value]) => value)
      .map(([name, value]) => `## ${name.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())}\n\n${value}`),
    `## Storyboard\n\n${board}`,
    reviewNote ? `## Review\n\n${reviewNote}` : "",
  ].filter(Boolean).join("\n\n");
  const columns = storyColumns(storyboard);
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
