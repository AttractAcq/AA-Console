// Creative build: an approved brief becomes an actual asset.
//
// Two stages, deliberately separate.
//
// Stage one writes the CONCEPT — what the asset actually is. A brief says
// what the business needs; a renderer needs to be told what to draw. Handing
// a business brief straight to an image model produces something that looks
// like a stock photo of the industry, because that is all the brief
// described. So the concept is written first, stored, and is the thing worth
// editing and re-running.
//
// Stage two renders it. For text briefs there is nothing to render — the
// concept IS the deliverable — so stage one writes the copy and stops.
//
// Campaign video Stories also use the Phase 1 opening-stills path.
// Those are human work, and creative_generations rejects media_type video.
// A Phase 1 reel (F6/F7) is the exception: its opening stills are queued as
// an image generation, one still per shot, and rendered here. The reel
// itself stays a video. Motion is video_build's job and is not called here.

import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropicKeyForAgent, type RuntimeConfig } from "../../config.js";
import type { AgentRow } from "../../orchestration/registry.js";
import type { JobResult } from "../../orchestration/dispatch.js";
import type { AgentJobRow } from "../../queue.js";
import { handOffToSlot } from "../../engine/slot.js";
import { appendEvent } from "../../queue.js";
import { HardBudgetHold, IMAGE_MODEL, hardBudget, imageUsageUsd } from "../../orchestration/hard-budget.js";
import { ProviderError, runAgentLoop } from "../../tools/anthropic.js";
import { OpenAiError, runStructuredCompletion } from "../../tools/openai.js";
import { estimateCostUsd } from "../../usage/cost.js";
import { PRIVATE_OBJECT_CACHE_CONTROL_SECONDS } from "../../storage/signed-url-policy.js";
import { renderContext, renderUpstream } from "../shared.js";
import { loadUsableProof, renderProof, loadSelectedBriefProof } from "../proof.js";
import { loadConceptContext } from "./context.js";
import { remakeBlock, conceptProblem, recruitmentConceptProblem, briefRequestsCard, TREATMENTS } from "./concept.js";
import {
  framePrompt,
  renderFrames,
  MAX_FRAMES,
  MIN_FRAMES,
  framePath,
  frameAskInstruction,
  requiredFrameCount,
  NO_FRAME_ASK,
  framesConceptProblem,
  buildRoute,
  normaliseFrames,
  positionFromPath,
  type FrameConcept,
} from "./frames.js";
import type { FrameAsk } from "./frames.js";
import {
  carriedFrameDestination,
  frameRemakeBrief,
  frameRemakeFromParams,
  frameRemakeProblem,
  framesToCarry,
  remadeSet,
} from "./frameRemake.js";
import type { BusinessContext } from "../shared.js";
import { QUALITIES, RenderError, SIZES, estimateImageCostUsd, renderImage, textOnlyImageUsage, type ReferenceImage, type RenderedImage } from "./render.js";
import { attestCreativeAssetBytes } from "../../creative/attest-asset-route.js";
import { reusableFramedRenderAsset, reusableGeneratedAsset } from "./generatedAsset.js";
import { compositionNote, frameVerdict, isNearlyBlank, measureComposition } from "./screen.js";

class RecruitmentApprovalHold extends Error {}

/** Review ambiguous compositions; prevent an almost-empty frame being filed. */
export async function noteComposition(
  sb: SupabaseClient,
  jobId: string,
  bytes: Buffer,
  label: string,
): Promise<void> {
  let measured;
  try {
    measured = await measureComposition(bytes);
  } catch {
    // A file the decoder cannot open cannot be previewed or reviewed as an
    // image, even if the provider returned a successful response.
    throw new RenderError("The generated frame is not a readable image. Rebuild this frame.", false);
  }
  const blank = isNearlyBlank(measured);
  await appendEvent(sb, jobId, `${label}: ${compositionNote(measured)}`,
    blank || frameVerdict(measured) === "card_led" || frameVerdict(measured) === "dark_review" ? "warn" : "info",
    {
      creative_stage: "render",
      flat_light_fraction: Number(measured.flatLightFraction.toFixed(4)),
      flat_dark_fraction: Number(measured.flatDarkFraction.toFixed(4)),
      mean_luminance: Number(measured.meanLuminance.toFixed(1)),
      composition: frameVerdict(measured),
      nearly_blank: blank,
    }).catch(() => {});
  if (blank) throw new RenderError("The generated frame is nearly blank. Rebuild this frame.", false);
}
import { placeLogo } from "./logo.js";
import { brandConceptBlock, brandRenderBlock, loadBrandProfile, type BrandProfile } from "./brand.js";

const BUCKET = "client-media";

interface BriefRow {
  id: string;
  client_id: string;
  title: string;
  body: string | null;
  visual_direction: string | null;
  media_type: "image" | "text" | "video";
  brief_ref: string | null;
  proof_asset_id: string | null;
  excluded_artwork_proof_id: string | null;
  /** 'client' or 'recruitment'. A hiring ad is a different deliverable. */
  purpose: string | null;
  recruitment_role: string | null;
  /** 'single', 'carousel', 'story' or 'reel'. Carousel, story and reel are frames. */
  content_format: "single" | "carousel" | "story" | "reel";
  /** F6/F7 on a Phase 1 reel. Null on a still. */
  format_code: string | null;
  /** How many frames the brief asks for, or null to leave it to the agent. */
  frame_count: number | null;
  /** An ordered line per frame saying what it is for, or null. */
  frame_plan: string[] | null;
}

/**
 * The image-concept tool, at module scope so the schema can be tested.
 *
 * Sent to OpenAI as `strict: true` json_schema. Every key in `properties`
 * must also appear in `required` — OpenAI 400s otherwise, naming the first
 * missing key. PR #51 added `background` and `visual_treatment` to
 * properties and left this list as it was; every Bot image rebuild then
 * failed with Missing 'background'.
 */
export const IMAGE_CONCEPT_TOOL = {
  name: "submit_concept",
  description: "Submit the creative concept for this asset. Call once.",
  inputSchema: {
    type: "object",
    properties: {
      headline: { type: "string", description: "The largest words on the asset. Empty string if it carries no text." },
      subhead: { type: "string", description: "Supporting line, or an empty string." },
      call_to_action: { type: "string", description: "The action asked for, or an empty string." },
      subject: { type: "string", description: "Who or what is literally in frame: normally a person, place, object or scene. A card surface only when the approved brief explicitly requests a typography card." },
      background: {
        type: "string",
        description:
          "What fills the frame behind and around any text: normally a real setting or scene drawn from the ICP or topic. A flat card surface is allowed only when the approved brief explicitly requests a typography card.",
      },
      visual_treatment: {
        type: "string",
        enum: [...TREATMENTS],
        description: "How the imagery is made. Use textured_graphic for a typography card only when the approved brief explicitly requests one.",
      },
      composition: { type: "string", description: "Layout, crop, where the text sits over the imagery, where the eye goes first." },
      art_direction: { type: "string", description: "Palette, lighting, mood, texture, photographic or graphic treatment." },
      avoid: { type: "string", description: "What must not appear: cliches for this sector, anything off-brand, anything unprovable." },
      rationale: { type: "string", description: "Why this concept serves the brief. For the operator, not the renderer." },
    },
    required: [
      "headline",
      "subhead",
      "call_to_action",
      "subject",
      "background",
      "visual_treatment",
      "composition",
      "art_direction",
      "avoid",
      "rationale",
    ],
    additionalProperties: false,
  },
};


/**
 * The concept tool for a carousel or a story.
 *
 * Built per run so the frame count can be stated in the description, and
 * the per-frame shape is the single-image shape plus the one field that
 * decides whether a frame set is any good: what job this frame does. Five
 * frames each restating the same point is the commonest way these fail, and
 * a plan that never says what each frame is for invites exactly that.
 *
 * No maxItems on the array — a strict schema rejects it. The count is
 * checked in framePlanProblem instead, the same way campaignIdeas does.
 */
export function framesConceptTool(format: string, ask: FrameAsk = NO_FRAME_ASK) {
  const isReel = format === "reel";
  const required = requiredFrameCount(ask);
  const howMany =
    required === null
      ? `Between ${MIN_FRAMES} and ${MAX_FRAMES} frames`
      : `Exactly ${required} frames`;
  return {
    name: "submit_frames",
    description: `Submit the ${format} as an ordered set of frames. Call once. ${howMany}, numbered from 1 with no gaps.`,
    inputSchema: {
      type: "object",
      properties: {
        frames: {
          type: "array",
          description: `The frames in the order they run. Frame 1 earns the swipe or the tap.`,
          items: {
            type: "object",
            properties: {
              position: { type: "number", description: "1 for the first frame, counting up with no gaps." },
              purpose: { type: "string", description: "What this frame does that no other frame does. If two frames share a purpose, one of them should not exist." },
              headline: { type: "string", description: "The largest words on this frame. Empty string if it carries no text." },
              subhead: { type: "string", description: "Supporting line on this frame, or an empty string." },
              call_to_action: { type: "string", description: "The action asked for. Usually empty except on the last frame." },
              subject: { type: "string", description: "Who or what is literally in this frame. Normally a depicted subject; a card only if the approved brief explicitly requests one." },
              background: { type: "string", description: "What fills the frame behind the text. Normally a real setting; a card surface only if explicitly commissioned." },
              visual_treatment: { type: "string", enum: [...TREATMENTS], description: "How this frame's imagery is made. The same across the set unless there is a reason." },
              composition: { type: "string", description: "Layout and crop for this frame." },
              art_direction: { type: "string", description: "Palette, lighting, texture. Consistent across the set: these run together." },
              avoid: { type: "string", description: "What must not appear in this frame." },
            },
            required: ["position", "purpose", "headline", "subhead", "call_to_action", "subject", "background", "visual_treatment", "composition", "art_direction", "avoid"],
            additionalProperties: false,
          },
        },
        rationale: { type: "string", description: "Why this set and this order. For the operator, not the renderer." },
        ...(isReel ? {
          cast_anchor: {
            type: "string",
            description: "One precise, fictional lead-person appearance reused verbatim in every shot: complexion, age, hair, facial features, build and wardrobe. Name stable props and location cues too. Do not write only 'same person'.",
          },
        } : {}),
      },
      required: isReel ? ["frames", "rationale", "cast_anchor"] : ["frames", "rationale"],
      additionalProperties: false,
    },
  };
}

/**
 * The concept tool for replacing one frame of an existing set.
 *
 * One frame, not a set: asking for the whole thing back and using a single
 * element of it would pay reasoning cost for nine frames nobody asked to
 * change, and invite the model to quietly rewrite them.
 *
 * The shape is the per-frame shape of submit_frames, so the result drops
 * into the same render path and faces the same conceptProblem check.
 */
export function frameRemakeTool(position: number, total: number) {
  const frameProps = framesConceptTool("carousel").inputSchema.properties.frames.items;
  return {
    name: "submit_frame",
    description: `Submit the replacement for frame ${position} of ${total}. Call once, with that one frame.`,
    inputSchema: {
      type: "object",
      properties: {
        frame: { ...frameProps, description: `The replacement frame. Its position is ${position}.` },
        rationale: { type: "string", description: "Why this replacement answers what was wrong. For the operator." },
      },
      required: ["frame", "rationale"],
      additionalProperties: false,
    },
  };
}

export const TEXT_CONCEPT_TOOL = {
  name: "submit_copy",
  description: "Submit the finished copy for this brief. Call once.",
  inputSchema: {
    type: "object",
    properties: {
      headline: { type: "string", description: "The opening line." },
      body: { type: "string", description: "The full copy, ready to publish, in the client's voice." },
      call_to_action: { type: "string", description: "The action asked for." },
      rationale: { type: "string", description: "Why this lands, for the operator." },
    },
    required: ["headline", "body", "call_to_action", "rationale"],
    additionalProperties: false,
  },
};

const SYSTEM = `You are the creative director for Attract Acquisition, a marketing agency.

You are given an approved brief and the client's own intelligence. You decide what the asset actually is.

WHAT YOU ARE DOING
A brief states what the business needs. A renderer needs to be told what to make. Your job is that translation, and it is the whole reason this step exists — an image model handed a business brief produces a stock photo of the industry, because that is all it was given.

IMAGE-LED BY DEFAULT
For a static image, show a real scene, photograph, object or place. Set the brief's words over that image. A paid Meta static should have a visual subject even when its headline is strong.

A typography card is appropriate only when the approved brief explicitly requests one. In that case honour the brief and use the textured_graphic treatment, describing the card's actual surface and layout in subject and background. Otherwise text sits ON imagery; it does not replace it.

For image-led briefs, draw the imagery from something real in the material you were given — where the buyer is, what their problem physically looks like, the place the work happens, the object at the centre of it. The ICP and the location are the two richest sources and are usually ignored.

RULES
- Be specific and literal about what is in frame. "Professional imagery" is not a concept. "A dentist in her forties, mid-conversation with a patient, natural window light from camera left" is.
- The rules below are about what you must not INVENT. They are not a reason to show nothing: an empty frame is not the safe answer, it is the wrong deliverable.
- Only reference proof or claims that appear in what you were given. Never invent a statistic, a testimonial, or a credential — this asset goes in front of the public.
- Respect the brand voice. If it says never to say something, never say it.
- Say what to avoid, including the visual cliche this sector is drowning in.
- Write for the buyer described in the ICP, not for a marketing audience.

NEVER WRITE A PLACEHOLDER INTO TEXT THAT WILL BE RENDERED
Anything you put in headline, subhead or call_to_action is set as literal type on the image. A renderer handed "[the practice's phone number]" or "practice name as it appears on the door" does not leave a gap — it invents a plausible name and a plausible number, and the result looks finished and is false.
So: only write words you were actually given. If a phone number, address, price, URL or handle is not in the material above, do not refer to it at all — leave that element out. The business name you may use is the one named in the brief and nowhere else.`;

export interface Identity {
  phone: string | null;
  website: string | null;
  instagram: string | null;
  address: string | null;
  hasLogo: boolean;
}

/**
 * Each detail is either given verbatim or explicitly forbidden. There is no
 * third state: a renderer told nothing about a phone number will invent a
 * plausible one, which is how the first live build put a fabricated WhatsApp
 * number on a real practice's advertising.
 */
function identityLines(identity: Identity): string[] {
  const rule = (label: string, value: string | null, ban: string) =>
    value
      ? `${label} is exactly "${value}". Render it verbatim, character for character, or leave it out. Never alter or substitute it.`
      : ban;

  return [
    rule("The contact number", identity.phone, "No contact number is on file. Do NOT render a phone or WhatsApp number of any kind."),
    rule("The website", identity.website, "No website is on file. Do NOT render a URL or domain."),
    rule("The Instagram handle", identity.instagram, "No social handle is on file. Do NOT render one."),
    rule("The address", identity.address, "No address is on file. Do NOT render a street, suburb or city."),
    // A diffusion model approximates a wordmark, and an approximated logo is
    // still the wrong mark, so the real file is placed afterwards.
    identity.hasLogo
      ? "A real logo will be placed into this image afterwards. Leave a clean empty area at the foot, roughly 15% of the height, with nothing in it — no lettering, no shape, no placeholder mark."
      : "Do NOT draw a logo, wordmark, monogram, badge or emblem of any kind.",
  ];
}

function composePrompt(
  concept: Record<string, unknown>,
  brief: BriefRow,
  clientName: string,
  identity: Identity,
  brand: BrandProfile | null,
): string {
  const s = (k: string) => String(concept[k] ?? "").trim();
  const text = [s("headline"), s("subhead"), s("call_to_action")].filter(Boolean);

  return [
    `Create a finished, production-ready marketing image.`,
    briefRequestsCard(brief)
      ? `The approved brief explicitly calls for a typography card. Render that deliberate type layout; use no incidental photograph.`
      : `Make this image-led: show the real scene or subject as the main visual, with any words over it. Do not let a text panel replace the image.`,
    ...(brief.visual_direction ? [`Approved visual direction: ${brief.visual_direction}`] : []),
    ``,
    `SUBJECT`,
    s("subject"),
    ``,
    `BACKGROUND — THE FRAME MUST NOT BE EMPTY`,
    s("background"),
    ``,
    `TREATMENT`,
    s("visual_treatment").replace(/_/g, " "),
    ``,
    `COMPOSITION`,
    s("composition"),
    ``,
    `ART DIRECTION`,
    s("art_direction"),
    ``,
    // After art_direction on purpose: the concept's own words come first, and
    // the brand's literal values follow so they win any disagreement.
    brandRenderBlock(brand),
    text.length
      ? `\nTEXT ON THE IMAGE — render these words exactly, spelled correctly, in this hierarchy:\n${text.map((t, i) => `${i + 1}. ${t}`).join("\n")}`
      : `\nNo text on the image.`,
    ``,
    `DO NOT INCLUDE`,
    s("avoid") || "Stock-photo cliche, watermarks, distorted hands or faces, unreadable lettering.",
    ``,
    // The concept stage is told not to emit placeholders, but a renderer
    // will invent an identity from nothing if the composition implies one —
    // it produced a fabricated practice name, logo and phone number before
    // this block existed. The asset goes in front of the public, so the ban
    // is repeated where the pixels are actually made.
    `IDENTITY — THIS IS A REAL BUSINESS, DO NOT INVENT ANY PART OF IT`,
    `The business is "${clientName}". That is the only name that may appear.`,
    ...identityLines(identity),
    `Do NOT invent or render any detail not listed above — no other business name, no price, no review score, no email.`,
    `Blank space is correct; an invented detail is a false claim on a real company's advertising.`,
    ``,
    `This is a paid marketing asset for ${clientName}. It must look deliberate, not generated.`,
  ].join("\n");
}

const RECRUITMENT_ROLE_LABEL: Record<string, string> = {
  editor: "Editor",
  smm: "Social Media Manager",
  avatar: "Avatar — the face in front of camera",
};

/**
 * What a hiring ad has to do that a client ad does not.
 *
 * The first three AA generated read as advertising for AA's services: good
 * lines, aimed at the wrong reader, with nothing anywhere saying a job was
 * open. The agent had never been told which kind of asset it was making.
 */
function recruitmentBlock(roleLabel: string): string {
  return `THIS IS A JOB AD, NOT A CLIENT AD
Attract Acquisition is hiring. The role is: ${roleLabel}.

The reader is a person deciding whether to apply for a job, not a business deciding whether to buy. An ad that could be mistaken for AA selling its services has failed, however well written it is.

So the words on the image must say, plainly and early, that a job is open and which one. "We're hiring an editor" is the shape of it. Put that in the headline or immediately under it — not in the small print, and not implied.

Everything else still applies: no invented rate, no invented start date, no contact details. The apply route is a button, not words on the image.

`;
}

export async function runCreativeBuildJob(
  sb: SupabaseClient,
  config: RuntimeConfig,
  agent: AgentRow,
  job: AgentJobRow,
  deadlineAt: number,
): Promise<JobResult> {
  if (!job.client_id) {
    return { ok: false, retryable: false, failureMessage: "A creative build needs a client." };
  }
  const params = (job.params ?? {}) as Record<string, unknown>;
  const renderId = typeof params.render_id === "string" ? params.render_id : null;
  // A rebuild of one frame of an existing set, rather than a build of a new
  // one. It carries the old set's concept, so it has to be detected before
  // anything decides the concept is already written and re-renders all of it.
  const remake = frameRemakeFromParams(params);
  if (!renderId) {
    return { ok: false, retryable: false, failureMessage: "No render to produce." };
  }

  const { data: render, error: renderError } = await sb
    .from("creative_renders")
    .select("id, client_id, job_id, generation_id, quality, size, reference_path")
    .eq("id", renderId)
    .maybeSingle();
  if (renderError) throw new Error(`Could not load the render: ${renderError.message}`);
  if (!render) {
    return { ok: false, retryable: false, failureMessage: "That render no longer exists." };
  }

  const generationId = render.generation_id as string;
  const { data: generation, error: genError } = await sb
    .from("creative_generations")
    .select("id, client_id, brief_id, media_type, quality, size, concept, stage, reference_path, remake_feedback")
    .eq("id", generationId)
    .maybeSingle();
  if (genError) throw new Error(`Could not load the generation: ${genError.message}`);
  if (!generation) {
    return { ok: false, retryable: false, failureMessage: "That build no longer exists." };
  }

  // The render carries its own settings, so a re-render at a different
  // quality does not rewrite the generation the earlier ones used.
  const renderQuality = String(render.quality);
  const renderSize = String(render.size);
  const renderReference = render.reference_path as string | null;

  // The one difference between a first build and a re-render.
  const existingConcept = generation.concept as Record<string, unknown> | null;
  // A frame remake carries the old set's concept so the replacement can be
  // written against its siblings — but it is context, not the answer. Reusing
  // it would re-render every frame of a set we are replacing one frame of.
  const needsConcept =
    Boolean(remake) || !existingConcept || Object.keys(existingConcept).length === 0;

  const { data: brief, error: briefError } = await sb
    .from("client_briefs")
    .select("id, client_id, title, body, visual_direction, media_type, brief_ref, proof_asset_id, excluded_artwork_proof_id, purpose, recruitment_role, content_format, format_code, frame_count, frame_plan")
    .eq("id", generation.brief_id)
    .maybeSingle();
  if (briefError) throw new Error(`Could not load the brief: ${briefError.message}`);
  if (!brief) return { ok: false, retryable: false, failureMessage: "That brief no longer exists." };

  const typed = brief as BriefRow;
  // Independent artwork has no verified renderer ceiling. Stop before even
  // loading the proof library, a reference file, or a cached concept.
  if (typed.excluded_artwork_proof_id) {
    if (job.hard_budget_required && job.max_attempts === 1 && job.attempts === 1 && job.lease_owner &&
        render.job_id === job.id && render.client_id === job.client_id && generation.client_id === job.client_id &&
        typed.client_id === job.client_id && typed.media_type === "image" && generation.media_type === "image" &&
        typed.purpose === "client" && typed.content_format === "single" && !typed.proof_asset_id &&
        !remake && !renderReference && !generation.reference_path && config.imageModel === "gpt-image-2" &&
        config.openaiApiKey) {
      return runReviewedImageAttempt(sb, config, job, typed, renderId, generationId);
    }
    throw new HardBudgetHold("Independent artwork is held until the renderer has a verified per-call spending ceiling.");
  }
  // Read the persisted route before any concept, renderer or provider side effect.
  if (job.hard_budget_required) {
    if (!hardBudgetCreativeRoute(job, render, generation, typed, Boolean(remake), config.imageModel)) {
      throw new HardBudgetHold("Only a same-client single text draft or a text-prompted image, carousel or story build has a reviewed creative budget bound.");
    }
    config = { ...config, conceptProvider: "anthropic" };
  }
  const cardRequested = briefRequestsCard(typed);
  // Video is rendered by the local video worker from the brief's storyboard,
  // never from generated stills here.
  if (typed.media_type === "video") {
    return { ok: false, retryable: false, failureMessage: "Video is rendered by the local video worker from the brief's storyboard." };
  }

  const isImage = typed.media_type === "image";
  const isFramed = buildRoute(typed.media_type, typed.content_format) === "frames";
  // What the operator asked of the set. Null in both halves is the state
  // every brief written before 113 is in, and it means what it always meant:
  // the agent decides.
  const frameAsk: FrameAsk = { count: typed.frame_count, plan: typed.frame_plan };

  // The set being rebuilt part of. Loaded before the concept, because the
  // replacement frame has to be written against the frames it will sit
  // between — and because a remake naming a frame that does not exist should
  // fail before anything is paid for.
  let sourceFrames: { position: number; storage_path: string; caption: string | null }[] = [];
  if (remake) {
    const { data: rows, error: framesError } = await sb
      .from("client_media_frames")
      .select("position, storage_path, caption")
      .eq("asset_id", remake.sourceAssetId)
      .order("position");
    if (framesError) throw new Error(`Could not load the frames: ${framesError.message}`);
    sourceFrames = (rows ?? []) as typeof sourceFrames;
    const problem = frameRemakeProblem(sourceFrames, remake.position);
    if (problem) return { ok: false, retryable: false, failureMessage: problem };
  }
  // A recruitment brief used to arrive looking exactly like a client campaign
  // brief, so the agent wrote a good ad for the wrong job.
  const isRecruitment = typed.purpose === "recruitment";
  const roleLabel = RECRUITMENT_ROLE_LABEL[String(typed.recruitment_role ?? "")] ?? "this role";

  // Check the renderer before writing a concept. An image build that cannot
  // render is worth failing for free rather than after paying for the
  // expensive half — which is exactly what it used to do.
  if (isImage && !config.openaiApiKey) {
    const message =
      "No image renderer is configured. Set OPENAI_API_KEY on the runtime to enable AI image builds.";
    await sb
      .from("creative_generations")
      .update({ stage: "failed", error: message, updated_at: new Date().toISOString() })
      .eq("id", generationId);
    if (!isRecruitment) {
      await sb.from("client_briefs").update({ status: "approved" }).eq("id", typed.id);
    }
    return { ok: false, retryable: false, failureMessage: message };
  }
  if (config.conceptProvider === "openai" && !config.openaiApiKey) {
    const message =
      "The creative concept is set to run on OpenAI but no OPENAI_API_KEY is configured. Set the key, or set CREATIVE_CONCEPT_PROVIDER=anthropic.";
    await sb
      .from("creative_generations")
      .update({ stage: "failed", error: message, updated_at: new Date().toISOString() })
      .eq("id", generationId);
    if (!isRecruitment) {
      await sb.from("client_briefs").update({ status: "approved" }).eq("id", typed.id);
    }
    return { ok: false, retryable: false, failureMessage: message };
  }
  const fail = async (message: string) => {
    await sb
      .from("creative_renders")
      .update({ status: "failed", error: message, updated_at: new Date().toISOString() })
      .eq("id", renderId);
    await sb
      .from("creative_generations")
      .update({ stage: "failed", error: message, updated_at: new Date().toISOString() })
      .eq("id", generationId);
    // Hand the brief back only if nothing has ever come out of it. A
    // re-render failing must not undo a build that already produced an
    // asset and moved the brief on.
    const { count } = await sb
      .from("creative_renders")
      .select("id", { count: "exact", head: true })
      .eq("generation_id", generationId)
      .eq("status", "done");
    if (!count && !isRecruitment) {
      await sb.from("client_briefs").update({ status: "approved" }).eq("id", typed.id);
    }
  };

  const checkRecruitmentSignoff = async () => {
    if (!isRecruitment) return;
    const { data, error } = await sb.rpc("recruitment_brief_signoff_current_v6", {
      p_brief_id: typed.id,
    });
    if (error || data !== true) {
      throw new RecruitmentApprovalHold(
        "Recruitment production is held: the exact brief Inbox signoff is missing or stale.",
      );
    }
  };

  try {
    await checkRecruitmentSignoff();
  } catch (error) {
    if (!(error instanceof RecruitmentApprovalHold)) throw error;
    await fail(error.message);
    return { ok: false, retryable: false, failureMessage: error.message };
  }

  // A previous attempt may have filed the complete set, then failed while
  // attesting bytes or saving its final status. Recover that exact asset
  // before another concept or frame call can change files under review.
  if (isFramed) {
    const existingAssetId = await reusableFramedRenderAsset(
      sb, String(job.client_id), typed.id, renderId,
      "image", typed.content_format,
    );
    if (existingAssetId) {
      await attestCreativeAssetBytes(sb, String(job.client_id), existingAssetId);
      await sb.from("creative_renders").update({
        status: "done", asset_id: existingAssetId, error: null,
        updated_at: new Date().toISOString(),
      }).eq("id", renderId);
      await sb.from("creative_generations").update({
        stage: "done", asset_id: existingAssetId, error: null,
        updated_at: new Date().toISOString(),
      }).eq("id", generationId);
      await markBriefComplete(sb, typed.id);
      await appendEvent(sb, job.id, "Verified the existing framed asset after a partial render attempt; no new image was generated.");
      if (!remake) await handOffToSlot(sb, job, "creative_build");
      return { ok: true, retryable: false };
    }
  }

  // ---- stage one: the concept -------------------------------------------
  await appendEvent(
    sb,
    job.id,
    needsConcept
      ? `Writing the creative concept for "${typed.title}".`
      : `Re-rendering "${typed.title}".`,
  );

  const [{ data: client }, { data: contact }, { data: context }, upstream, brand] = await Promise.all([
    sb.from("clients").select("name").eq("id", job.client_id).maybeSingle(),
    sb
      .from("client_contact_details")
      .select("phone, whatsapp, website, instagram, address, logo_path")
      .eq("client_id", job.client_id)
      .maybeSingle(),
    sb
      .from("client_business_context")
      .select("business_overview, ideal_customer, main_offer, competitors, brand_voice, proof_testimonials, current_marketing, sales_process, current_revenue, target_revenue")
      .eq("client_id", job.client_id)
      .maybeSingle(),
    // Selected sections, not whole domains — see context.ts.
    loadConceptContext(sb, job.client_id),
    loadBrandProfile(sb, job.client_id),
  ]);

  // The renderer is given the real values so it never has to guess one.
  const clientName = (client?.name as string | undefined) ?? "this business";
  const c = (contact ?? {}) as Record<string, string | null>;
  const identity = {
    phone: c.whatsapp || c.phone || null,
    website: c.website || null,
    instagram: c.instagram || null,
    address: c.address || null,
    hasLogo: Boolean(c.logo_path),
  };
  // The select above is the only source of these; a silent typo there would
  // read as "nothing on file" and quietly go back to blank corners.
  const onFile = Object.entries(identity).filter(([, v]) => v).map(([k]) => k);

  const proofRows = typed.media_type === "text"
    ? await loadSelectedBriefProof(sb, job.client_id, typed.proof_asset_id)
    : await loadUsableProof(sb, job.client_id);
  if (typed.media_type === "text" && typed.proof_asset_id && !proofRows.length) {
    const message = "The source brief's selected proof is no longer cleared for this client.";
    await fail(message);
    return { ok: false, retryable: false, failureMessage: message };
  }
  const proof = renderProof(proofRows);

  const hasReference = Boolean(renderReference);
  const submitTool = remake
    ? frameRemakeTool(remake.position, sourceFrames.length)
    : isFramed
    ? framesConceptTool(typed.content_format, frameAsk)
    : isImage
      ? IMAGE_CONCEPT_TOOL
      : TEXT_CONCEPT_TOOL;
  // What was wrong with the attempt this one replaces. Placed before the
  // brief because it is the thing that has to change — a remake given the
  // same brief and no account of the rejection writes the same concept.
  const remakeFeedback = String(generation.remake_feedback ?? "").trim();

  const prompt = `${remake ? "REPLACE ONE FRAME" : "Turn this approved brief into"} ${
    remake
      ? ""
      : isFramed
      ? `an ordered set of frames for a ${typed.content_format}`
      : isImage
        ? "a creative concept for a single image"
        : "finished copy"
  }.
${
  hasReference
    ? `\nA REFERENCE IMAGE HAS BEEN SUPPLIED and the render will start from it. Write the concept as DIRECTION ON THAT IMAGE — what to keep, what to change, what to add, how to treat it — not as a description of a picture to build from nothing. Do not describe a subject that would replace it.\n`
    : ""
}

${
  remake
    ? `\n${frameRemakeBrief(
        remake.position,
        sourceFrames.length,
        normaliseFrames((existingConcept ?? {}).frames),
        remakeFeedback,
      )}\n`
    : ""
}${remake ? "" : remakeBlock(remakeFeedback)}${isRecruitment ? recruitmentBlock(roleLabel) : ""}${isFramed && !remake ? `\nTHE SET\n${frameAskInstruction(frameAsk)}\n` : ""}
THE BRIEF
${typed.title}

${typed.body ?? "(no detail beyond the title)"}

VISUAL DIRECTION
${typed.visual_direction ?? "Image-led by default: a real scene or photograph with the words over it."}
${cardRequested ? "This brief explicitly requests a typography card. Follow that request." : "Make the image itself carry the idea. Describe a concrete subject and setting even when the brief rules out people or photography. Use an illustration or diagram if appropriate. Put exclusions in the avoid field."}

BUSINESS CONTEXT
${renderContext(context as BusinessContext | null)}

ICP, BRAND AND OFFER
${renderUpstream(upstream)}

${brandConceptBlock(brand)}

PROOF ON FILE — observe the recorded permission terms. Preserve synthetic labels. Never present fictional examples as customer evidence.
${proof || "None. Make no proof claim."}

IDENTITY ON FILE — the only identity details that exist
Business name: ${clientName}
${onFile.length === 0
  ? "Nothing else. Do not refer to a phone number, website, handle, address or logo at all — none exist, and a placeholder becomes an invention when it is rendered."
  : `On file and safe to use: ${onFile.join(", ")}. Anything not in that list does not exist — do not refer to it.`}

Call ${submitTool.name} once when you are done.`;

  let concept: Record<string, unknown>;
  let usage: { inputTokens: number; outputTokens: number; costUsd: number } = {
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
  };
  const conceptModel =
    config.conceptProvider === "openai" ? config.conceptModel : config.model;

  if (!needsConcept) {
    // The whole reason renders are separate rows: this is the expensive
    // half, and iterating on the same direction must not pay for it again.
    concept = existingConcept as Record<string, unknown>;
    await appendEvent(
      sb,
      job.id,
      "Reusing the existing concept — no reasoning cost for this render.",
    );
  } else try {
    await checkRecruitmentSignoff();
    if (config.conceptProvider === "openai") {
      const out = await runStructuredCompletion({
        apiKey: config.openaiApiKey as string,
        model: config.conceptModel,
        system: SYSTEM,
        prompt,
        schemaName: submitTool.name,
        schema: submitTool.inputSchema,
        reasoningEffort: "medium",
      });
      concept = out.parsed;
      usage = {
        inputTokens: out.usage.inputTokens,
        outputTokens: out.usage.outputTokens,
        costUsd: estimateCostUsd(config.conceptModel, out.usage),
      };
    } else {
      const out = await runAgentLoop({
        apiKey: anthropicKeyForAgent(config, agent.agent_key),
        model: config.model,
        timeoutMs: config.providerTimeoutMs,
        deadlineAt,
        system: SYSTEM,
        prompt,
        submitTool,
        enableWebSearch: false,
        onProgress: (note) => void appendEvent(sb, job.id, note),
      });
      concept = out.submitted;
      usage = {
        inputTokens: out.usage.inputTokens,
        outputTokens: out.usage.outputTokens,
        costUsd: out.usage.costUsd,
      };
    }
  } catch (error) {
    if (error instanceof RecruitmentApprovalHold) {
      await fail(error.message);
      return { ok: false, retryable: false, failureMessage: error.message };
    }
    if (error instanceof ProviderError || error instanceof OpenAiError) {
      await fail(error.message);
      return { ok: false, retryable: error.retryable, failureMessage: error.message };
    }
    throw error;
  }

  // Checked before anything is rendered or stored: a text card costs the same
  // to make as a picture and is discovered much later, in the approval queue.
  let plannedFrames: FrameConcept[] = [];
  if (remake) {
    // One frame, held to the same bar a frame in a fresh set is held to: a
    // replacement that is a text card is the same wrong deliverable, found
    // at the same point, for the same price.
    const [replacement] = normaliseFrames([{ ...(concept.frame as object), position: remake.position }]);
    const problem = replacement
      ? conceptProblem(replacement as unknown as Record<string, unknown>, cardRequested)
      : "The model returned no replacement frame.";
    if (problem) {
      await fail(problem);
      return { ok: false, retryable: true, failureMessage: problem, usage };
    }
    plannedFrames = [replacement as FrameConcept];
  } else if (isFramed) {
    plannedFrames = normaliseFrames(concept.frames);
    const problem = framesConceptProblem(plannedFrames, (frame) => conceptProblem(frame, cardRequested), requiredFrameCount(frameAsk));
    if (problem) {
      await fail(problem);
      return { ok: false, retryable: true, failureMessage: problem, usage };
    }
  } else if (isImage) {
    const problem = conceptProblem(concept, cardRequested);
    if (problem) {
      await fail(problem);
      return { ok: false, retryable: true, failureMessage: problem, usage };
    }
  }

  // Checked for every recruitment asset, image or text: a hiring ad that does
  // not say it is hiring is the wrong deliverable in any format.
  if (isRecruitment) {
    const problem = recruitmentConceptProblem(concept, String(typed.recruitment_role ?? ""));
    if (problem) {
      await fail(problem);
      return { ok: false, retryable: true, failureMessage: problem, usage };
    }
  }

  await sb
    .from("creative_renders")
    .update({ status: "rendering", updated_at: new Date().toISOString() })
    .eq("id", renderId);

  // ---- text stops here: the concept is the deliverable -------------------
  if (!isImage) {
    const body = String(concept.body ?? "").trim();
    if (body.length < 40) {
      const message = "The copy came back too thin to use.";
      await fail(message);
      return { ok: false, retryable: true, failureMessage: message, usage };
    }

    const path = `${job.client_id}/generated/${renderId}.md`;
    const document = [`# ${String(concept.headline ?? typed.title)}`, "", body, "", `**Call to action:** ${String(concept.call_to_action ?? "")}`].join("\n");
    const existingAssetId = await reusableGeneratedAsset(sb, String(job.client_id), typed.id, path, "text");
    // Persist the editable result before filing the snapshot. A retry after a
    // storage failure can reuse it without commissioning a second draft.
    if (needsConcept) {
      await sb.from("creative_generations").update({
        concept, concept_model: conceptModel, cost_usd: usage.costUsd,
      }).eq("id", generationId).throwOnError();
    }
    let assetId = existingAssetId;
    if (assetId) {
      await attestCreativeAssetBytes(sb, job.client_id, assetId);
    } else {
      const documentBytes = Buffer.from(document, "utf8");
      const { error: uploadError } = await sb.storage.from(BUCKET).upload(path, documentBytes, {
        contentType: "text/markdown", upsert: true, cacheControl: PRIVATE_OBJECT_CACHE_CONTROL_SECONDS,
      });
      if (uploadError) throw new Error(`Could not store the copy: ${uploadError.message}`);
      assetId = await insertAsset(sb, job, typed, path, "text");
      await attestCreativeAssetBytes(sb, job.client_id, assetId, documentBytes);
    }
    const updatedAt = new Date().toISOString();
    await sb.from("creative_renders").update({
      status: "done", asset_id: assetId, model: conceptModel,
      ...(needsConcept ? { cost_usd: usage.costUsd } : {}),
      error: null, updated_at: updatedAt,
    }).eq("id", renderId).throwOnError();
    await sb.from("creative_generations").update({
      stage: "done", asset_id: assetId, error: null, updated_at: updatedAt,
    }).eq("id", generationId).throwOnError();
    await sb.from("client_briefs").update({ status: "complete" }).eq("id", typed.id).throwOnError();
    await appendEvent(sb, job.id, "Copy written and filed under the client's assets.");
    return { ok: true, retryable: false, usage };
  }

  // ---- one frame of an existing set -------------------------------------
  if (remake) {
    await sb
      .from("creative_generations")
      .update({
        stage: "render",
        concept,
        concept_model: conceptModel,
        image_model: config.imageModel,
        cost_usd: usage.costUsd,
        updated_at: new Date().toISOString(),
      })
      .eq("id", generationId);

    const replacement = plannedFrames[0];
    if (!replacement) {
      // Unreachable: the check above returns on an empty set. Narrowing for
      // the compiler rather than trusting the read.
      return { ok: false, retryable: false, failureMessage: "No replacement frame to render.", usage };
    }
    const total = sourceFrames.length;
    const pathFor = (position: number, extension: string) =>
      framePath(String(job.client_id), renderId, position, extension);

    let newPath: string;
    try {
      const composed = composePrompt(
        replacement as unknown as Record<string, unknown>,
        typed,
        clientName,
        identity,
        brand,
      );
      await checkRecruitmentSignoff();
      const out = await renderImageWithinBudget(config, framePrompt(replacement, total, composed), {
        size: renderSize,
        quality: renderQuality,
        reference: null,
      });
      await noteComposition(sb, job.id, out.bytes, `frame ${replacement.position}`);
      newPath = pathFor(replacement.position, out.extension);
      const { error: upErr } = await sb.storage
        .from(BUCKET)
        .upload(newPath, out.bytes, {
          contentType: out.contentType, upsert: true, cacheControl: PRIVATE_OBJECT_CACHE_CONTROL_SECONDS,
        });
      if (upErr) throw new Error(`Could not store frame ${replacement.position}: ${upErr.message}`);
      await appendEvent(sb, job.id, `Rebuilt frame ${replacement.position} of ${total}.`);

      // The frames that were fine: copied, not re-rendered. This is the
      // whole point — one image call instead of ${total}. Copied rather
      // than referenced where they are, so the new asset does not depend on
      // files belonging to an older render.
      for (const frame of framesToCarry(sourceFrames, remake.position)) {
        const destination = carriedFrameDestination(frame.storage_path, pathFor, frame.position);
        if (destination === frame.storage_path) continue;
        const { error: copyErr } = await sb.storage
          .from(BUCKET)
          .copy(frame.storage_path, destination);
        // A retry re-copies what it already copied, so a file that is
        // already there is the expected case, not a failure.
        if (copyErr && !/exists/i.test(copyErr.message)) {
          throw new Error(`Could not carry frame ${frame.position} across: ${copyErr.message}`);
        }
      }
      await appendEvent(sb, job.id, `Carried ${total - 1} frames across unchanged.`);
    } catch (error) {
      if (error instanceof HardBudgetHold) throw error;
      const message = error instanceof Error ? error.message : String(error);
      await fail(message);
      return { ok: false, retryable: error instanceof RecruitmentApprovalHold ? false : error instanceof RenderError ? error.retryable : true, failureMessage: message, usage };
    }

    const carried = framesToCarry(sourceFrames, remake.position).map((frame) => ({
      position: frame.position,
      storage_path: carriedFrameDestination(frame.storage_path, pathFor, frame.position),
      caption: frame.caption,
    }));
    const finished = remadeSet(carried, {
      position: replacement.position,
      storage_path: newPath,
      caption: replacement.headline || replacement.subhead || null,
    });

    const { data: remadeId, error: saveError } = await sb.rpc("save_framed_asset", {
      p_client_id: job.client_id,
      p_brief_id: typed.id,
      p_format: typed.content_format,
      p_media_type: "image",
      p_title: typed.title,
      p_frames: finished,
    });
    if (saveError) throw new Error(`Could not file the rebuilt ${typed.content_format}: ${saveError.message}`);
    await attestCreativeAssetBytes(sb, String(job.client_id), remadeId as string);

    await sb
      .from("creative_renders")
      .update({
        status: "done",
        asset_id: remadeId as string,
        model: config.imageModel,
        cost_usd: usage.costUsd + estimateImageCostUsd(renderQuality),
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", renderId);
    await sb
      .from("creative_generations")
      .update({ stage: "done", asset_id: remadeId as string, cost_usd: usage.costUsd, updated_at: new Date().toISOString() })
      .eq("id", generationId);

    await markBriefComplete(sb, typed.id);
    await appendEvent(
      sb,
      job.id,
      `Filed a rebuilt ${typed.content_format}: frame ${remake.position} replaced, ${total - 1} carried over. Awaiting approval.`,
    );
    return { ok: true, retryable: false, usage };
  }

  // ---- a carousel or story: render the set, one frame at a time ---------
  if (isFramed) {
    await sb
      .from("creative_generations")
      .update({
        stage: "render",
        concept,
        concept_model: conceptModel,
        image_model: config.imageModel,
        cost_usd: usage.costUsd,
        updated_at: new Date().toISOString(),
      })
      .eq("id", generationId);

    // Storage is the progress record. A retry after a rate limit renders
    // only what is missing, so frame four costs frame four rather than
    // frames one to four.
    const prefix = `${job.client_id}/generated/${renderId}`;
    const { data: existing } = await sb.storage.from(BUCKET).list(prefix);
    const done = new Set<number>();
    for (const file of existing ?? []) {
      const position = positionFromPath(`${prefix}/${file.name}`);
      if (position !== null) done.add(position);
    }

    let frames;
    try {
      frames = await renderFrames({
        planned: plannedFrames,
        done,
        pathFor: (frame) => framePath(String(job.client_id), renderId, frame.position, "png"),
        onProgress: (note) => void appendEvent(sb, job.id, note),
        renderOne: async (frame, total) => {
          const composed = composePrompt(
            frame as unknown as Record<string, unknown>,
            typed,
            clientName,
            identity,
            brand,
          );
          const prompt = framePrompt(frame, total, composed);
          await checkRecruitmentSignoff();
          const out = await renderImageWithinBudget(config, prompt, {
            size: renderSize,
            quality: renderQuality,
          });
          await noteComposition(sb, job.id, out.bytes, `frame ${frame.position}`);
          return { bytes: out.bytes, contentType: out.contentType, extension: out.extension };
        },
        store: async (frame, out) => {
          const path = framePath(String(job.client_id), renderId, frame.position, out.extension);
          const { error: upErr } = await sb.storage
            .from(BUCKET)
            .upload(path, out.bytes, {
              contentType: out.contentType, upsert: true, cacheControl: PRIVATE_OBJECT_CACHE_CONTROL_SECONDS,
            });
          if (upErr) throw new Error(`Could not store frame ${frame.position}: ${upErr.message}`);
          return path;
        },
      });
    } catch (error) {
      if (error instanceof HardBudgetHold) throw error;
      const message = error instanceof Error ? error.message : String(error);
      // Stored frames survive a retry. A nearly blank frame instead stops for
      // an operator decision, so repeated paid calls cannot hide the defect.
      await fail(message);
      return { ok: false, retryable: error instanceof RecruitmentApprovalHold ? false : error instanceof RenderError ? error.retryable : true, failureMessage: message, usage };
    }

    const filedFormat = typed.content_format;
    const filedFrames = frames;
    const { data: framedId, error: saveError } = await sb.rpc("save_framed_asset", {
      p_client_id: job.client_id,
      p_brief_id: typed.id,
      p_format: filedFormat,
      p_media_type: "image",
      p_title: typed.title,
      p_frames: filedFrames,
    });
    if (saveError) throw new Error(`Could not file the ${filedFormat}: ${saveError.message}`);
    await attestCreativeAssetBytes(sb, String(job.client_id), framedId as string);

    await sb
      .from("creative_renders")
      .update({
        status: "done",
        asset_id: framedId as string,
        model: config.imageModel,
        cost_usd: usage.costUsd + estimateImageCostUsd(renderQuality) * frames.length,
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", renderId);
    await sb
      .from("creative_generations")
      .update({ stage: "done", cost_usd: usage.costUsd, updated_at: new Date().toISOString() })
      .eq("id", generationId);

    await markBriefComplete(sb, typed.id);
    await appendEvent(
      sb,
      job.id,
      `Filed a ${typed.content_format} of ${frames.length} frames, awaiting approval.`,
    );
    await handOffToSlot(sb, job, "creative_build");
    return { ok: true, retryable: false, usage };
  }

  // ---- stage two: render -------------------------------------------------
  const imagePrompt = composePrompt(concept, typed, clientName, identity, brand);
  await sb
    .from("creative_generations")
    .update({
      stage: "render",
      concept,
      image_prompt: imagePrompt,
      concept_model: conceptModel,
      image_model: config.imageModel,
      cost_usd: usage.costUsd,
      updated_at: new Date().toISOString(),
    })
    .eq("id", generationId);

  await appendEvent(sb, job.id, `Rendering at ${renderQuality} quality, ${renderSize}.`);

  let reference: ReferenceImage | null = null;
  if (renderReference) {
    const { data: file, error: downloadError } = await sb.storage
      .from(BUCKET)
      .download(renderReference);
    if (downloadError || !file) {
      const message = `Could not read the reference image: ${downloadError?.message ?? "not found"}`;
      await fail(message);
      return { ok: false, retryable: false, failureMessage: message, usage };
    }
    const name = renderReference.split("/").pop() ?? "reference.png";
    reference = {
      bytes: Buffer.from(await file.arrayBuffer()),
      contentType: file.type || "image/png",
      filename: name,
    };
    await appendEvent(sb, job.id, `Working from the supplied reference image (${name}).`);
  }

  let image;
  try {
    await checkRecruitmentSignoff();
    image = await renderImageWithinBudget(config, imagePrompt, {
      size: renderSize,
      quality: renderQuality,
      reference,
    });
    await noteComposition(sb, job.id, image.bytes, "render");
  } catch (error) {
    if (error instanceof RecruitmentApprovalHold) {
      await fail(error.message);
      return { ok: false, retryable: false, failureMessage: error.message, usage };
    }
    if (error instanceof RenderError) {
      // The concept survives a render failure on purpose: it is the
      // expensive half, and a retry should not pay for it twice.
      await fail(error.message);
      return { ok: false, retryable: error.retryable, failureMessage: error.message, usage };
    }
    throw error;
  }

  // The render left a clear band at the foot; the real logo goes into it
  // here rather than being drawn by the model.
  let final = { bytes: image.bytes, contentType: image.contentType, extension: image.extension };
  if (c.logo_path) {
    const { data: logoFile, error: logoError } = await sb.storage.from(BUCKET).download(c.logo_path);
    if (logoError || !logoFile) {
      // Not fatal: the render is paid for and still worth keeping.
      await appendEvent(
        sb,
        job.id,
        `Could not read the logo (${logoError?.message ?? "not found"}) — filed without it.`,
        "warn",
      );
    } else {
      const { result, placed, reason } = await placeLogo(
        image.bytes,
        Buffer.from(await logoFile.arrayBuffer()),
      );
      final = result;
      await appendEvent(
        sb,
        job.id,
        placed ? "Placed the client's logo onto the render." : `Logo not placed: ${reason}`,
        placed ? "info" : "warn",
      );
    }
  }

  const path = `${job.client_id}/generated/${renderId}.${final.extension}`;
  const existingAssetId = await reusableGeneratedAsset(sb, String(job.client_id), typed.id, path, "image");
  const { error: uploadError } = await sb.storage
    .from(BUCKET)
    .upload(path, final.bytes, {
      contentType: final.contentType, upsert: true, cacheControl: PRIVATE_OBJECT_CACHE_CONTROL_SECONDS,
    });
  if (uploadError) throw new Error(`Could not store the image: ${uploadError.message}`);

  const assetId = existingAssetId ?? await insertAsset(sb, job, typed, path, "image");
  await attestCreativeAssetBytes(sb, String(job.client_id), assetId, final.bytes);
  await sb
    .from("creative_renders")
    .update({
      status: "done",
      asset_id: assetId,
      model: config.imageModel,
      // Concept cost lands on the render that paid for it; every render also
      // carries its own image cost. A re-render therefore reads as the few
      // cents it actually cost, not as free.
      cost_usd: usage.costUsd + estimateImageCostUsd(renderQuality),
      error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", renderId);
  await sb
    .from("creative_generations")
    .update({ stage: "done", asset_id: assetId, error: null, updated_at: new Date().toISOString() })
    .eq("id", generationId);

  await markBriefComplete(sb, typed.id);
  await appendEvent(
    sb,
    job.id,
    needsConcept
      ? "Image rendered and filed under the client's assets, awaiting review."
      : "Re-render complete, filed alongside the earlier ones.",
  );
  await handOffToSlot(sb, job, "creative_build");
  return { ok: true, retryable: false, usage };
}

/** The committed permit covers one provider submission, including across worker restarts. */
const HARD_BUDGET_FRAMED_FORMATS = new Set(["carousel", "story"]);

/**
 * The creative routes with a reviewed hard-budget bound: a same-client text
 * draft, or a client image, carousel or story rendered from a text prompt on
 * GPT-Image-2. Every concept turn and every image call reserves separately.
 * Reference edits, frame remakes and other image models stay held: their
 * input or model has no reviewed price. Video never renders here.
 */
export function hardBudgetCreativeRoute(
  job: Pick<AgentJobRow, "id" | "client_id">,
  render: { client_id: unknown; job_id: unknown; quality: unknown; size: unknown; reference_path: unknown },
  generation: { client_id: unknown; media_type: unknown; reference_path: unknown },
  brief: { client_id: unknown; purpose: unknown; media_type: unknown; content_format: unknown },
  remake: boolean,
  imageModel: string | undefined,
): boolean {
  if (render.client_id !== job.client_id || render.job_id !== job.id || generation.client_id !== job.client_id ||
      brief.client_id !== job.client_id || brief.purpose !== "client" || remake ||
      render.reference_path || generation.reference_path) return false;
  if (brief.media_type === "text") return brief.content_format === "single" && generation.media_type === "text";
  return brief.media_type === "image" && generation.media_type === "image" &&
    (brief.content_format === "single" || HARD_BUDGET_FRAMED_FORMATS.has(String(brief.content_format))) &&
    imageModel === IMAGE_MODEL &&
    (QUALITIES as readonly unknown[]).includes(render.quality) && (SIZES as readonly unknown[]).includes(render.size);
}

/**
 * Every paid image call of an enrolled job reserves its bound first and
 * settles from the provider's usage receipt. A lost or incomplete receipt
 * keeps the full reservation and holds the job for reconciliation.
 */
export async function renderImageWithinBudget(
  config: RuntimeConfig,
  prompt: string,
  opts: Parameters<typeof renderImage>[2],
): Promise<RenderedImage> {
  const budget = hardBudget.getStore();
  if (!budget) return renderImage(config, prompt, opts);
  if (opts.reference || opts.onReceipt) {
    throw new HardBudgetHold("Image edits from a reference have no reviewed creative budget bound.");
  }
  const model = opts.model ?? config.imageModel;
  const call = await budget.beforeImageCall(model, prompt);
  let usd: number | null = null;
  let rendered: RenderedImage | undefined;
  let failure: unknown;
  try {
    rendered = await renderImage(config, prompt, {
      ...opts, model, onReceipt: async (receipt) => { usd = imageUsageUsd(receipt.usage); },
    });
  } catch (error) {
    failure = error;
  }
  if (usd === null) {
    throw new HardBudgetHold("Image provider usage is missing or incomplete. Full reservation retained for reconciliation.");
  }
  await budget.settleImageCall(call, usd);
  if (failure !== undefined) throw failure;
  return rendered as RenderedImage;
}

async function runReviewedImageAttempt(
  sb: SupabaseClient, config: RuntimeConfig, job: AgentJobRow, brief: BriefRow,
  renderId: string, generationId: string,
): Promise<JobResult> {
  const claim = await sb.rpc("claim_reviewed_image_attempt", {
    p_job_id: job.id, p_render_id: renderId, p_owner: job.lease_owner,
  });
  if (claim.error || typeof claim.data !== "string" || !claim.data.trim())
    throw new HardBudgetHold("No unused image permission for this job and reviewed brief.");
  let usage: JobResult["usage"];
  try {
    const image = await renderImage(config, claim.data, {
      model: "gpt-image-2", quality: "medium", size: "1024x1536",
      onReceipt: async receipt => {
        const counts = textOnlyImageUsage(receipt);
        // Keep billing evidence even if storage or settlement subsequently fails.
        await appendEvent(sb, job.id, "Image provider responded.", "info", {
          request_id: receipt.requestId, usage: receipt.usage ?? null,
        });
        if (!counts) return;
        const settled = await sb.rpc("settle_reviewed_image_attempt", {
          p_job_id: job.id, p_owner: job.lease_owner, p_request_id: counts.requestId,
          p_input: counts.inputTokens, p_output: counts.outputTokens,
        });
        if (!settled.error && typeof settled.data === "number") {
          usage = { inputTokens: counts.inputTokens, outputTokens: counts.outputTokens, costUsd: settled.data };
        }
      },
    });
    const path = `${brief.client_id}/generated/${renderId}.${image.extension}`;
    const stored = await sb.storage.from(BUCKET).upload(path, image.bytes, {
      contentType: image.contentType, upsert: false, cacheControl: PRIVATE_OBJECT_CACHE_CONTROL_SECONDS,
    });
    if (stored.error) throw new Error("Image storage failed");
    await noteComposition(sb, job.id, image.bytes, "Draft image");
    const asset = await insertAsset(sb, job, brief, path, "image");
    await attestCreativeAssetBytes(sb, brief.client_id, asset, image.bytes);
    await sb.from("creative_renders").update({ status: "done", asset_id: asset,
      model: "gpt-image-2", ...(usage ? { cost_usd: usage.costUsd } : {}), updated_at: new Date().toISOString(),
    }).eq("id", renderId).throwOnError();
    await sb.from("creative_generations").update({ stage: "done", asset_id: asset,
      updated_at: new Date().toISOString() }).eq("id", generationId).throwOnError();
    await sb.from("client_briefs").update({ status: "complete" }).eq("id", brief.id).throwOnError();
    if (usage) return { ok: true, retryable: false, usage };
    return { ok: false, retryable: false, failureMessage: "Draft filed. Reconcile image usage against the reserved attempt." };
  } catch {
    return { ok: false, retryable: false, usage,
      failureMessage: "Image attempt consumed. Inspect the provider receipt and stored result before recovery." };
  }
}

/** Lands in the same table as anything a person uploaded, pending review. */
async function insertAsset(
  sb: SupabaseClient,
  job: AgentJobRow,
  brief: BriefRow,
  path: string,
  mediaType: "image" | "text",
): Promise<string> {
  const { data, error } = await sb
    .from("client_media_assets")
    .insert({
      client_id: job.client_id,
      brief_id: brief.id,
      media_type: mediaType,
      title: brief.title,
      storage_path: path,
      review_status: "pending",
    })
    .select("id")
    .single();
  if (error) throw new Error(`Could not file the asset: ${error.message}`);
  return data.id as string;
}

async function markBriefComplete(sb: SupabaseClient, briefId: string): Promise<void> {
  await sb.from("client_briefs").update({ status: "complete" }).eq("id", briefId);
}
