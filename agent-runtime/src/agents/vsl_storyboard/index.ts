// VSL storyboard: a Motion Design request becomes a 16:9 video brief.
//
// A person describes the VSL they want (request_vsl_v1). This writes its
// storyboard with the same writer and contract as every social video
// (brief/storyboard-brief.ts) in VSL mode, files it as a draft video brief,
// and links it to the request. A person approves the brief, and the local
// worker renders it on the 16:9 motion profile.
//
// A brief needs a source idea. A VSL has none of its own, so this files one
// holder idea, already briefed, as the service role: the idea is the request
// itself, not something an ideation round chose.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { RuntimeConfig } from "../../config.js";
import type { AgentRow } from "../../orchestration/registry.js";
import type { JobResult } from "../../orchestration/dispatch.js";
import type { AgentJobRow } from "../../queue.js";
import { appendEvent } from "../../queue.js";
import { loadUpstreamRecords } from "../shared.js";
import { loadIdentity, identityWriterBlock } from "../identity.js";
import { loadUsableProof, renderProof } from "../proof.js";
import { loadBrandProfile } from "../creative_build/brand.js";
import { runStoryboardBrief } from "../brief/storyboard-brief.js";

interface VslRequest {
  id: string;
  client_id: string;
  prompt: string;
  target_seconds: number;
  status: "queued" | "writing" | "written" | "failed";
  idea_id: string | null;
  brief_id: string | null;
}

/** The holder idea's title: the request's first sentence, trimmed to fit. */
export function vslTitle(prompt: string): string {
  const first = prompt.trim().split(/(?<=[.!?])\s+|\n/)[0]!.trim();
  return (first.length > 90 ? `${first.slice(0, 87).trimEnd()}…` : first) || "VSL";
}

export async function runVslStoryboardJob(
  sb: SupabaseClient,
  runtime: RuntimeConfig,
  agent: AgentRow,
  job: AgentJobRow,
  deadlineAt: number,
): Promise<JobResult> {
  if (job.input_table !== "vsl_requests" || !job.input_id || !job.client_id) {
    return { ok: false, retryable: false, failureMessage: "A VSL storyboard job needs its request." };
  }
  const { data: row, error: rowError } = await sb.from("vsl_requests")
    .select("id, client_id, prompt, target_seconds, status, idea_id, brief_id")
    .eq("id", job.input_id).eq("client_id", job.client_id).maybeSingle();
  if (rowError) throw new Error(`Could not load the VSL request: ${rowError.message}`);
  const request = row as VslRequest | null;
  if (!request) return { ok: false, retryable: false, failureMessage: "That VSL request no longer exists." };
  if (request.brief_id) return { ok: true, retryable: false };

  const fail = async (message: string) => {
    await sb.from("vsl_requests").update({ status: "failed", error: message, updated_at: new Date().toISOString() })
      .eq("id", request.id);
  };

  // The holder idea, filed once. A retry reuses it.
  let ideaId = request.idea_id;
  const title = vslTitle(request.prompt);
  if (!ideaId) {
    const { data: idea, error } = await sb.from("client_ideas").insert({
      client_id: request.client_id, source: "manual", status: "briefed", title,
      body: request.prompt, media_type: "video", content_format: "single", job_id: job.id,
    }).select("id").single();
    if (error) throw new Error(`Could not file the VSL's idea: ${error.message}`);
    ideaId = String(idea.id);
  }
  await sb.from("vsl_requests").update({ status: "writing", idea_id: ideaId, error: null, updated_at: new Date().toISOString() })
    .eq("id", request.id);

  const persistedBriefId = async (): Promise<string | null> => {
    const { data, error } = await sb.from("client_briefs").select("id, client_id, source_idea_id")
      .eq("job_id", job.id).maybeSingle();
    if (error) throw new Error(`Failed to check existing brief: ${error.message}`);
    if (!data) return null;
    if (data.client_id !== request.client_id || data.source_idea_id !== ideaId) {
      throw new Error("Existing brief does not match this VSL request.");
    }
    return String(data.id);
  };
  const handOff = async (briefId: string | null) => {
    if (!briefId) return;
    const { error } = await sb.from("vsl_requests")
      .update({ status: "written", brief_id: briefId, error: null, updated_at: new Date().toISOString() })
      .eq("id", request.id);
    if (error) throw new Error(`Could not link the VSL brief: ${error.message}`);
  };

  const existing = await persistedBriefId();
  if (existing) {
    await handOff(existing);
    return { ok: true, retryable: false };
  }

  const [records, proof, brand, client, rules] = await Promise.all([
    loadUpstreamRecords(sb, request.client_id, ["icp", "brand_strategy"]),
    loadUsableProof(sb, request.client_id),
    loadBrandProfile(sb, request.client_id),
    sb.from("clients").select("name").eq("id", request.client_id).maybeSingle(),
    sb.from("client_brand_profiles").select("video_rulebook_notes").eq("client_id", request.client_id).maybeSingle(),
  ]);
  const voice = records.filter((r) => ["language-patterns", "objections", "risk-and-fears"].includes(r.item_key))
    .map((r) => `**${r.title}**\n${r.body}`).join("\n\n");
  const strategy = records.filter((r) => r.domain === "brand_strategy")
    .map((r) => `**${r.title}**\n${r.body}`).join("\n\n");
  const identity = await loadIdentity(sb, request.client_id, (client.data?.name as string | undefined) ?? "this business");
  const rulebook = String(rules.data?.video_rulebook_notes ?? "").trim();

  const contextPrompt = `THE REQUEST — what the person asked this VSL to do
${request.prompt.trim()}

BRAND STRATEGY — hold this point of view, respect what it says to avoid
${strategy || "(none on file)"}
${brand?.mood ? `\nBRAND MOOD — let it set the pace, music and transitions\n${brand.mood}\n` : ""}
${rulebook ? `\nTHIS CLIENT'S VIDEO RULES — follow them in every scene\n${rulebook}\n` : ""}
BUYER LANGUAGE, OBJECTIONS AND FEARS — speak to these, in their words
${voice || "(none on file)"}

PROOF CLEARED FOR USE — the only proof this video may reference, cited by its reference
${renderProof(proof, { held: 0 })}

${identityWriterBlock(identity)}`;

  await appendEvent(sb, job.id, `Writing a ${request.target_seconds}s VSL storyboard: "${title}".`);
  let result: JobResult;
  try {
    result = await runStoryboardBrief({
      sb, runtime, agent, job, deadlineAt,
      idea: { id: ideaId, title, body: request.prompt, content_format: "single", target_platform: null },
      contextPrompt,
      usableProof: proof,
      pinnedProofId: null,
      brandNeverDo: brand?.never_do ?? null,
      selectionGate: async () => null,
      persistedBriefId,
      handOff,
      slotPlatform: null,
      vsl: { targetSeconds: request.target_seconds },
    });
  } catch (error) {
    // The queue retries a thrown job. On its last attempt the request is
    // marked failed, so the Console stops showing it as being written.
    const message = error instanceof Error ? error.message : String(error);
    if (job.attempts >= job.max_attempts) await fail(message);
    else await sb.from("vsl_requests").update({ error: message, updated_at: new Date().toISOString() }).eq("id", request.id);
    throw error;
  }
  if (!result.ok && (!result.retryable || job.attempts >= job.max_attempts)) {
    await fail(result.failureMessage ?? "The VSL storyboard could not be written.");
  }
  return result;
}
