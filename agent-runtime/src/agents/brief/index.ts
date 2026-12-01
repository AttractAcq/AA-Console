// Brief agent. Turns ONE approved idea into a production brief.
//
// This is the downstream half of the boundary ideation must not cross:
// ideation decides what is worth saying, this decides how to say and
// produce it. v5's generate-production-brief is the one part of its
// downstream chain that worked (26 real briefs), so this is a port of a
// known-good idea rather than new ground.
//
// Triggered by approve_idea_and_generate_brief(), which flips the idea to
// briefed and enqueues this with the idea id.

import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropicKeyForAgent, type RuntimeConfig } from "../../config.js";
import type { AgentRow } from "../../orchestration/registry.js";
import type { JobResult } from "../../orchestration/dispatch.js";
import type { AgentJobRow } from "../../queue.js";
import { appendEvent } from "../../queue.js";
import { ProviderError, runAgentLoop } from "../../tools/anthropic.js";
import { advanceSlot, loadSlot, type SlotContext } from "../../engine/slot.js";
import { loadUpstreamRecords } from "../shared.js";
import { briefSubmitTool, composeBody, composeAvatarBody, composeEditorBody, briefColumns, fieldsFor, framePlanColumns } from "./fields.js";
import { isMultiFrame } from "../../content/format.js";
import { loadIdentity, identityWriterBlock } from "../identity.js";
import { loadUsableProof, loadSelectedBriefProof, renderProof, proofIdForRef } from "../proof.js";
import { completeMissingFinalReelCaption, reelBriefProblem, reelCopyProblem, reelPlannerNote } from "./shots.js";
import { brandConceptBlock, loadBrandProfile } from "../creative_build/brand.js";
import { loadCampaignBriefContext } from "./campaign-context.js";
import { runStoryboardBrief } from "./storyboard-brief.js";

export async function runBriefJob(
  sb: SupabaseClient,
  runtime: RuntimeConfig,
  agent: AgentRow,
  job: AgentJobRow,
  deadlineAt: number,
): Promise<JobResult> {
  if (!job.client_id) {
    return { ok: false, retryable: false, failureMessage: "Brief jobs require a client." };
  }
  if (job.input_table !== "client_ideas" || !job.input_id) {
    return {
      ok: false,
      retryable: false,
      failureMessage: "A brief needs an idea. Approve an idea on the Generation tab to create one.",
    };
  }

  const selectionGate = async (): Promise<JobResult | null> => {
    const { data, error } = await sb.rpc("brief_job_selection_current_v6", { p_job_id: job.id });
    if (error) return { ok: false, retryable: true,
      failureMessage: `Could not verify current idea selection: ${error.message}` };
    if (data !== true) return { ok: false, retryable: false,
      failureMessage: "The idea selection changed or lacks an exact human, policy, bot or cleared-proof decision." };
    return null;
  };
  const initialSelectionBlock = await selectionGate();
  if (initialSelectionBlock) return initialSelectionBlock;

  // The engine points this job at a slot, not at an idea: the slot is what
  // the tick knows about, and the idea is whatever the selector chose for it.
  // A person pressing the button still points it straight at an idea.
  let slot: SlotContext | null = null;
  try {
    slot = await loadSlot(sb, job);
  } catch (error) {
    return {
      ok: false,
      retryable: false,
      failureMessage: error instanceof Error ? error.message : String(error),
    };
  }
  if (slot && !slot.idea_id) {
    return {
      ok: false,
      retryable: false,
      failureMessage: "This slot has no chosen idea, so there is nothing to write a brief from.",
    };
  }
  const ideaId = slot?.idea_id ?? job.input_id;

  // A completed insert may outlive a crashed worker. Reuse it on retry and
  // avoid paying for another model call. The unique index is the final guard
  // if two attempts reach persistence concurrently.
  const persistedBriefId = async (): Promise<string | null> => {
    const { data, error } = await sb.from("client_briefs")
      .select("id, client_id, source_idea_id")
      .eq("job_id", job.id).is("repurpose_format", null).maybeSingle();
    if (error) throw new Error(`Failed to check existing brief: ${error.message}`);
    if (!data) return null;
    if (data.client_id !== job.client_id || data.source_idea_id !== ideaId) {
      throw new Error("Existing brief does not match this job's input.");
    }
    return String(data.id);
  };

  /** Tell the slot the brief exists. A hand run has no slot and skips it. */
  const handOff = async (briefId: string | null) => {
    if (!slot || !briefId) return;
    await advanceSlot(sb, slot.id, "building", {
      agentKey: agent.agent_key,
      jobId: job.id,
      briefId,
      note: "Brief written.",
    });
  };

  const existing = await persistedBriefId();
  if (existing) {
    // The brief survived a crashed worker. The slot may not have been told.
    await handOff(existing);
    return { ok: true, retryable: false };
  }

  const { data: idea, error: ideaError } = await sb
    .from("client_ideas")
    .select("id, title, body, media_type, content_territory, source_question, strategic_reason, content_format, target_platform, campaign_id, pillar_id, proof_id")
    .eq("id", ideaId)
    .maybeSingle();
  if (ideaError) throw new Error(`Failed to load idea: ${ideaError.message}`);
  if (!idea) {
    return { ok: false, retryable: false, failureMessage: "That idea no longer exists." };
  }
  const campaignContext = await loadCampaignBriefContext(sb, job.client_id, idea.campaign_id);
  if (campaignContext.blocker) return { ok: false, retryable: false, failureMessage: campaignContext.blocker };
  let pillarContext = "";
  if (idea.pillar_id) {
    const { data: pillar, error } = await sb.from("client_content_pillars")
      .select("id, client_id, name, premise, belongs, does_not_belong, active")
      .eq("id", idea.pillar_id).maybeSingle();
    if (error) throw new Error(`Could not load the idea's content pillar: ${error.message}`);
    if (!pillar || pillar.client_id !== job.client_id || !pillar.active)
      return { ok: false, retryable: false,
        failureMessage: "The idea's selected content pillar is missing, retired or belongs to another client." };
    pillarContext = `SELECTED CONTENT PILLAR — keep the brief inside this scope\n${pillar.name}: ${pillar.premise}\nBelongs: ${pillar.belongs}\nDoes not belong: ${pillar.does_not_belong}`;
  }

  // Per-idea retrieval, not the whole corpus — same discipline as
  // ideation, and the reason the architecture calls this "progressive
  // compute": briefs are deeper but there are far fewer of them.
  const records = await loadUpstreamRecords(sb, job.client_id, ["icp", "brand_strategy"]);
  const voice = records
    .filter((r) => ["language-patterns", "objections", "risk-and-fears"].includes(r.item_key))
    .map((r) => `**${r.title}**\n${r.body}`)
    .join("\n\n");
  const strategy = records
    .filter((r) => r.domain === "brand_strategy")
    .map((r) => `**${r.title}**\n${r.body}`)
    .join("\n\n");

  // Cleared, unexpired, strongest first — the filtering happens in the
  // database so what arrives is already safe to cite. The held count lets the
  // agent distinguish "no proof exists" from "proof exists, nobody cleared it".
  const [availableProof, { count: held }] = await Promise.all([
    loadUsableProof(sb, job.client_id),
    sb
      .from("client_proof_assets")
      .select("id", { count: "exact", head: true })
      .eq("client_id", job.client_id)
      .neq("usage_rights", "approved"),
  ]);
  let usable = availableProof;
  const jobProofId = typeof job.params?.proof_factory_source_id === "string" ? job.params.proof_factory_source_id : null;
  if (jobProofId && idea.proof_id && jobProofId !== idea.proof_id)
    return { ok: false, retryable: false, failureMessage: "The idea and job select different proof sources." };
  const pinnedProofId = jobProofId ?? idea.proof_id;
  if (pinnedProofId) {
    usable = await loadSelectedBriefProof(sb, job.client_id, pinnedProofId);
    if (!usable.length) {
      return { ok: false, retryable: false, failureMessage: "The selected proof is no longer cleared for production." };
    }
  }
  const proof = renderProof(usable, { held: held ?? 0 });

  // The real, checkable details. Without these the agent writes
  // "[NAMED PERSON]", which is harmless to a maker and becomes an invention
  // when the creative stages read this brief's body.
  const { data: client } = await sb
    .from("clients")
    .select("name")
    .eq("id", job.client_id)
    .maybeSingle();
  const identity = await loadIdentity(
    sb,
    job.client_id,
    (client?.name as string | undefined) ?? "this business",
  );

  // The shape the campaign or the ideation chose for this piece. A carousel
  // brief is a different brief, not an image brief with a note on it.
  const contentFormat = idea.content_format ?? "single";
  // Use the Reel shot schema for campaign Stories and single-video posts while retaining the idea's placement.
  const briefFormat = idea.media_type === "video" && ((contentFormat === "story" && job.params?.campaign_video_story === true)
    || (contentFormat === "single" && job.params?.campaign_video_single === true)) ? "reel" : contentFormat;
  const reelProblem = reelBriefProblem(briefFormat, idea.media_type);
  if (reelProblem) return { ok: false, retryable: false, failureMessage: reelProblem };
  const visualBrand = idea.media_type === "image" || idea.media_type === "video"
    ? await loadBrandProfile(sb, job.client_id) : null;

  // Every video is now made by the local video worker from a motion-graphics
  // storyboard. The AI-footage shot list below is no longer written for video.
  if (idea.media_type === "video") {
    const contextPrompt = `THE IDEA
Title: ${idea.title}
Core idea: ${idea.body ?? ""}
${idea.source_question ? `Answers this buyer question: ${idea.source_question}` : ""}
${idea.strategic_reason ? `Why it matters: ${idea.strategic_reason}` : ""}
${idea.content_territory ? `Content territory: ${idea.content_territory}` : ""}
${campaignContext.text ? `\n${campaignContext.text}\n` : ""}
${pillarContext ? `\n${pillarContext}\n` : ""}
BRAND STRATEGY — hold this point of view, respect what it says to avoid
${strategy || "(none on file)"}
${visualBrand?.mood ? `\nBRAND MOOD — let it set the pace, music and transitions\n${visualBrand.mood}\n` : ""}
BUYER LANGUAGE, OBJECTIONS AND FEARS — speak to these, in their words
${voice || "(none on file)"}

PROOF CLEARED FOR USE — the only proof this video may reference, cited by its reference
${proof}

${identityWriterBlock(identity)}`;
    return runStoryboardBrief({
      sb, runtime, agent, job, deadlineAt,
      idea: { id: idea.id, title: idea.title, body: idea.body, content_format: contentFormat,
        target_platform: idea.target_platform },
      contextPrompt,
      usableProof: usable,
      pinnedProofId,
      brandNeverDo: visualBrand?.never_do ?? null,
      selectionGate,
      persistedBriefId,
      handOff,
      slotPlatform: slot?.platform ?? null,
    });
  }

  const submitTool = briefSubmitTool(
    idea.media_type,
    usable.map((p) => p.ref_number ?? "").filter(Boolean),
    briefFormat,
  );

  const system = `You work for Attract Acquisition, a marketing agency. You write production briefs.

An editor or avatar who has never seen this client should be able to make the piece from your brief without asking a question.

WHAT A BRIEF CONTAINS
You submit it as fields, not as an essay. Every field is required. Where one does
not apply to this piece, say so in a few words rather than leaving it blank or
inventing content to fill it — an empty proof is a decision the maker needs to
know about, and a shot list on a still image is noise.

ABSOLUTE RULES
- Only reference proof you were actually given. If there is none on file, the piece must work without a claim — say so explicitly in the brief rather than leaving the maker to invent one.
- Respect the brand voice and anything the strategy says to avoid.
- Do not invent statistics, results, prices, timelines or customer quotes. A brief that requires an invented fact is a brief that will get one invented.
- Be concrete. "Make it engaging" tells a maker nothing. "Open on the founder holding the failed implant that was removed, no talking, three seconds" tells them everything.`;

  const prompt = `Write a production brief for this approved idea.

${idea.target_platform ? `DESTINATION\nThis piece is for ${idea.target_platform}. Keep its production direction suitable for that destination and its selected ${contentFormat} format.\n` : ""}

THE IDEA
Title: ${idea.title}
Core idea: ${idea.body ?? ""}
${idea.source_question ? `Answers this buyer question: ${idea.source_question}` : ""}
${idea.strategic_reason ? `Why it matters: ${idea.strategic_reason}` : ""}
${idea.content_territory ? `Content territory: ${idea.content_territory}` : ""}
${campaignContext.text ? `\n${campaignContext.text}\n` : ""}
${pillarContext ? `\n${pillarContext}\n` : ""}
${briefFormat === "reel"
    ? reelPlannerNote() + (contentFormat === "story" ? "\nProduce a short vertical Story with a clear opening and a CTA appropriate for Stories." : "")
    : `Format: ${idea.media_type}${idea.content_format && idea.content_format !== "single" ? ` — produced as a ${idea.content_format}, which is an ordered set of frames rather than one picture` : ""}`}

BRAND STRATEGY — hold this point of view, respect what it says to avoid
${strategy || "(none on file)"}
${visualBrand?.never_do ? `\nVISUAL BRAND EXCLUSIONS — these override any idea or shot suggestion\n${visualBrand.never_do}\n` : ""}
${idea.media_type === "image" ? `\nVISUAL BRAND FOR THIS IMAGE — apply these recorded colours, type and treatments\n${brandConceptBlock(visualBrand)}\n` : ""}
${briefFormat === "reel" && visualBrand ? `
VISUAL BRAND PROFILE — authoritative for the rendered reel
Primary: ${visualBrand.colour_primary ?? "unspecified"}; secondary: ${visualBrand.colour_secondary ?? "unspecified"}; accent: ${visualBrand.colour_accent ?? "unspecified"}; background: ${visualBrand.colour_background ?? "unspecified"}; text: ${visualBrand.colour_text ?? "unspecified"}.
Heading font: ${visualBrand.font_heading ?? "unspecified"}; body font: ${visualBrand.font_body ?? "unspecified"}.
Use only these recorded colours. Do not invent hex colours, typefaces, logo treatments or end-card rules. The video editor applies the caption treatment from this profile; describe the words and visual placement, not an unapproved font or palette.
` : ""}

BUYER LANGUAGE, OBJECTIONS AND FEARS — speak to these, in their words
${voice || "(none on file)"}

PROOF CLEARED FOR USE — the only proof this piece may reference, cited by its reference
${proof}

${identityWriterBlock(identity)}

THE FIELDS
${fieldsFor(idea.media_type, briefFormat).map(([name, description]) => `- ${name}: ${description}`).join("\n")}${
  isMultiFrame(briefFormat)
    ? `\n- frames: ${submitTool.inputSchema.properties.frames?.description ?? ""}`
    : ""
}

${briefFormat === "reel" ? "For every shot, describe only what the generator should show. Use blank screens, unmarked pages and unlettered props. Put all exact wording, headlines and CTAs in the editor caption script. For example, replace a handwritten quote in shot 6 with a hand sliding an unmarked sheet across a desk, then put the quote in SHOT 6 of the script." : ""}
Call ${submitTool.name} once when you are done.`;

  await appendEvent(sb, job.id, `Writing brief for "${idea.title}".`);

  let result;
  try {
    result = await runAgentLoop({
      apiKey: anthropicKeyForAgent(runtime, agent.agent_key),
      model: runtime.model,
      timeoutMs: runtime.providerTimeoutMs,
      deadlineAt,
      system,
      prompt,
      submitTool,
      enableWebSearch: false,
    });
  } catch (error) {
    if (error instanceof ProviderError) {
      return {
        ok: false,
        retryable: error.retryable,
        failureMessage: error.message,
        usage: error.usage
          ? {
              inputTokens: error.usage.inputTokens,
              outputTokens: error.usage.outputTokens,
              costUsd: error.usage.costUsd,
            }
          : undefined,
      };
    }
    throw error;
  }

  const usage = {
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    costUsd: result.usage.costUsd,
  };

  const submitted = briefFormat === "reel"
    ? completeMissingFinalReelCaption(result.submitted)
    : result.submitted;
  if (pinnedProofId && proofIdForRef(usable, submitted.proof_ref) !== pinnedProofId) {
    return { ok: false, retryable: true, failureMessage: "The brief must cite the selected proof source.", usage };
  }
  const title = String(submitted.title ?? "").trim() || idea.title;
  // Composed from the fields rather than written separately: two outputs would
  // be free to disagree, and the one an editor reads would be the unvalidated
  // one. The markdown is a view of the structure.
  const frames = framePlanColumns(submitted, briefFormat);
  if (frames.problem) {
    // Retryable: the plan is the whole difference between a carousel brief
    // and an image brief. Filing one without it produces exactly the brief
    // this is here to stop, and nothing downstream would notice.
    return { ok: false, retryable: true, failureMessage: frames.problem, usage };
  }
  const copyProblem = briefFormat === "reel"
    ? reelCopyProblem(submitted, visualBrand?.never_do ?? "", visualBrand
      ? [visualBrand.colour_primary, visualBrand.colour_secondary, visualBrand.colour_accent,
        visualBrand.colour_background, visualBrand.colour_text].filter((value): value is string => Boolean(value))
      : null) : null;
  if (copyProblem) return { ok: false, retryable: true, failureMessage: copyProblem, usage };

  const body = composeBody(idea.media_type, submitted, briefFormat);
  if (body.length < 200) {
    return {
      ok: false,
      retryable: true,
      failureMessage: "The brief came back too short to be usable.",
      usage,
    };
  }

  const finalSelectionBlock = await selectionGate();
  if (finalSelectionBlock) return { ...finalSelectionBlock, usage };
  const { error } = await sb.from("client_briefs").insert({
    client_id: job.client_id,
    source_idea_id: idea.id,
    title: title.slice(0, 300),
    body,
    avatar_brief: idea.media_type === "video" ? composeAvatarBody(submitted) : null,
    editor_brief: idea.media_type === "video" ? composeEditorBody(submitted) : null,
    ...briefColumns(idea.media_type, submitted, briefFormat),
    ...frames.columns,
    // The record, not just the prose. A brief that names its proof in words
    // cannot later answer "which proof produced revenue"; a foreign key can.
    proof_asset_id: proofIdForRef(usable, submitted.proof_ref),
    media_type: idea.media_type,
    // Carried from the idea rather than decided here. The campaign chose the
    // shape when it planned the piece; a brief that forgets it produces a
    // single image for something planned as a carousel.
    content_format: contentFormat,
    target_platform: idea.target_platform ?? slot?.platform ?? null,
    status: "draft",
    job_id: job.id,
  });
  if (error) {
    // Only accept a uniqueness conflict when the expected output exists.
    // Never overwrite an existing brief (including a human-edited one).
    if (error.code !== "23505" || !(await persistedBriefId())) {
      throw new Error(`Failed to write brief: ${error.message}`);
    }
  }

  await appendEvent(sb, job.id, `Wrote brief "${title}".`, "info", { cost_usd: usage.costUsd });
  await handOff(await persistedBriefId());
  return { ok: true, retryable: false, usage };
}
