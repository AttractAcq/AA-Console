// Automatic QA for a local video before anyone reviews it.
//
// The worker sends half-resolution stills of every scene, the stage's own
// layout problems (text that still overflows, or had to shrink hard) and the
// storyboard. The critic, Claude Opus 5.5 looking at the frames, either passes
// it or returns adjustments to how it is presented. It never touches the
// approved words: the worker applies only scene length, template within a
// compatible group, transition, sound cue, emphasis, captions and music
// (video-render/code-video/critic-patch.mjs).

import { anthropicKeyForAgent, type RuntimeConfig } from "../config.js";
import { runAgentLoop } from "../tools/anthropic.js";
import type Anthropic from "@anthropic-ai/sdk";

export interface CriticInput {
  storyboard: { scenes: Array<Record<string, unknown>> } & Record<string, unknown>;
  stills: Array<{ scene: number; template: string; jpegBase64: string }>;
  issues: Array<{ scene: number; kind: string; text: string; scale?: number }>;
  round: number;
}

export const CRITIC_SYSTEM = `You are the last check on a short social video before a client reviews it. You see one still from the end of every scene, the storyboard behind it, and any layout problems the renderer measured.

Judge it as a viewer scrolling a feed:
- Can every word on screen be read at phone size in the time the scene is on screen? Is anything cramped, clipped or shrunk too small?
- Does each scene's template suit its words, and do scenes vary enough to keep moving?
- Does the pacing work: hook fast, the explanation given time, the CTA held long enough to act on?
- Do sound cues and transitions fit the cut, and does the music suit the message?

You may only adjust presentation: a scene's length (1.5–12s, within half to one-and-a-half times its current length), its template within the same group (kinetic_type / headline_support / split_reveal; checklist / steps / problem_list / stat_stack), its transition, its sound cue, its emphasised words (words already in that scene), the caption style and the music settings. You cannot change any words. If text overflows, lengthen the scene or choose a template in the same group that gives the words more room.

If it is good, pass it. Do not adjust for the sake of it.`;

/** For a version 2 story: the same job, judged as a story that has to flow. */
export const STORY_CRITIC_SYSTEM = `You are the last check on a short animated video story before a client reviews it. You see one still from late in every beat, in order, the story behind them, and any layout problems the renderer measured.

Judge it as a viewer scrolling a feed:
- Does it flow as one story? Is the hero visible and readable from beat to beat, and does each still look like the same world moving on, not a new slide?
- Can every headline and label be read at phone size? Is anything cramped, clipped, shrunk too small, or covered by an illustration?
- Does each beat make its idea visible through what the actors do, and is what matters big enough to see?
- Does the pacing work: hook fast, the turn given time, the CTA held long enough to act on? Does the music suit the story?

You may only adjust presentation: a beat's length (1.5–12s, within half to one-and-a-half times its current length), its camera (hold, push_in, pull_out, drift), its sound cue, its emphasised words (words already in that headline), the caption style and the music settings. You cannot change any words, actors or actions. Leave template and transition_in empty.

If it is good, pass it. Do not adjust for the sake of it.`;

const criticTool = {
  name: "submit_qa",
  description: "Submit your verdict. Call this exactly once.",
  inputSchema: {
    type: "object",
    properties: {
      verdict: { type: "string", enum: ["pass", "adjust"], description: "pass: file it as is. adjust: apply your adjustments, then check again." },
      notes: { type: "string", description: "What you saw and why, in one to three sentences." },
      adjustments: {
        type: "object",
        properties: {
          scenes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                scene: { type: "integer", description: "1-based scene number." },
                seconds: { type: "number", description: "New length, or 0 to leave it." },
                template: { type: "string", description: "New template in the same group, or empty to leave it." },
                transition_in: { type: "string", description: "New transition, or empty to leave it." },
                camera: { type: "string", description: "For a story: new camera move, or empty to leave it." },
                sfx: { type: "string", description: "New sound cue, or empty to leave it." },
                emphasis: { type: "array", items: { type: "string" }, description: "Words to emphasise (from this scene), or empty to leave it." },
              },
              required: ["scene", "seconds", "template", "transition_in", "camera", "sfx", "emphasis"],
              additionalProperties: false,
            },
          },
          music: {
            type: "object",
            properties: {
              mood: { type: "string", description: "New mood, or empty." },
              energy: { type: "string", description: "low, medium, high, or empty." },
              bpm: { type: "number", description: "New tempo 70–150, or 0." },
              arc: { type: "string", description: "steady, build, drop_at_cta, or empty." },
            },
            required: ["mood", "energy", "bpm", "arc"],
            additionalProperties: false,
          },
          captions: { type: "string", description: "word_highlight, phrase, none, or empty to leave it." },
        },
        required: ["scenes", "music", "captions"],
        additionalProperties: false,
      },
    },
    required: ["verdict", "notes", "adjustments"],
    additionalProperties: false,
  },
};

/** Drop the "leave it" placeholders so the worker sees only real changes. */
export function cleanAdjustments(raw: unknown): Record<string, unknown> {
  const a = (raw ?? {}) as { scenes?: Array<Record<string, unknown>>; music?: Record<string, unknown>; captions?: string };
  const scenes = (a.scenes ?? []).map((s) => {
    const out: Record<string, unknown> = { scene: s.scene };
    if (typeof s.seconds === "number" && s.seconds > 0) out.seconds = s.seconds;
    for (const k of ["template", "transition_in", "camera", "sfx"]) if (typeof s[k] === "string" && s[k]) out[k] = s[k];
    if (Array.isArray(s.emphasis) && s.emphasis.length) out.emphasis = s.emphasis;
    return out;
  });
  const music: Record<string, unknown> = {};
  for (const k of ["mood", "energy", "arc"]) if (typeof a.music?.[k] === "string" && a.music[k]) music[k] = a.music[k];
  if (typeof a.music?.bpm === "number" && a.music.bpm > 0) music.bpm = a.music.bpm;
  return { scenes, music, ...(a.captions ? { captions: a.captions } : {}) };
}

export function criticPrompt(input: CriticInput): Anthropic.Messages.ContentBlockParam[] {
  const blocks: Anthropic.Messages.ContentBlockParam[] = [{
    type: "text",
    text: `Round ${input.round + 1}. The storyboard:\n${JSON.stringify(input.storyboard, null, 2)}\n\nLayout problems the renderer measured:\n${
      input.issues.length ? input.issues.map((i) => `- scene ${i.scene}: ${i.kind}${i.scale ? ` to ${Math.round(i.scale * 100)}%` : ""} — "${i.text}"`).join("\n") : "- none"
    }\n\nOne still per scene follows, in order.`,
  }];
  for (const still of input.stills) {
    blocks.push({ type: "text", text: `Scene ${still.scene} (${still.template}):` });
    blocks.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: still.jpegBase64 } });
  }
  blocks.push({ type: "text", text: `Call ${criticTool.name} once.` });
  return blocks;
}

/** A critic the worker can call. Null when no key is configured. */
export function makeVideoCritic(runtime: RuntimeConfig, deadlineAt: number) {
  const apiKey = anthropicKeyForAgent(runtime, "local_video_render");
  if (!apiKey) return null;
  const model = runtime.videoStoryboardModel ?? runtime.model;
  return async (input: CriticInput) => {
    const result = await runAgentLoop({
      apiKey, model, timeoutMs: runtime.providerTimeoutMs, deadlineAt,
      system: input.storyboard.version === 2 ? STORY_CRITIC_SYSTEM : CRITIC_SYSTEM, prompt: criticPrompt(input), submitTool: criticTool,
      enableWebSearch: false, effort: "high",
    });
    return {
      verdict: result.submitted.verdict === "adjust" ? "adjust" : "pass",
      notes: String(result.submitted.notes ?? ""),
      adjustments: cleanAdjustments(result.submitted.adjustments),
    };
  };
}
