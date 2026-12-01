// agent_key -> the code that runs it.
//
// This map, not the agents table, decides what can execute. An agent
// registered in the database but missing here fails loudly as
// NO_RUNTIME_IMPLEMENTATION rather than being claimed and left to sit in
// `running` forever. In the v5 runtime that distinction is why no job ever
// wedged.

import { resolve } from "node:path";
import { loadVideoRenderContext } from "../video/local-theme.js";
import { makeVideoCritic } from "../video/critic.js";
import { runVideoReviseJob } from "../agents/video_revise/index.js";
import { pathToFileURL } from "node:url";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RuntimeConfig } from "../config.js";
import type { AgentRow } from "./registry.js";
import type { AgentJobRow } from "../queue.js";
import { runCompetitorJob } from "../agents/competitor/index.js";
import { runIcpJob } from "../agents/icp/index.js";
import { runAssociationJob } from "../agents/association/index.js";
import { runCampaignIntelJob } from "../agents/campaign_intel/index.js";
import { runBrandStrategyJob } from "../agents/brand_strategy/index.js";
import { runOfferStrategyJob } from "../agents/offer_strategy/index.js";
import { runMoneyModelJob } from "../agents/money_model/index.js";
import { runMarketJob } from "../agents/market/index.js";
import { runProofJob } from "../agents/proof/index.js";
import { runIdeationJob } from "../agents/ideation/index.js";
import { runBriefJob } from "../agents/brief/index.js";
import { runLandingPageJob } from "../agents/landing_page/index.js";
import { runMetricsIngestJob } from "../agents/metrics_ingest/index.js";
import { runReportingJob } from "../agents/reporting/index.js";
import { runCreativeBuildJob } from "../agents/creative_build/index.js";
import { runVideoEditJob } from "../agents/video_edit/index.js";
import { runSourceVideoEditJob } from "../agents/source_video_edit/index.js";
import { runMotionDesignJob } from "../agents/motion_design/index.js";
import { runVideoScriptJob } from "../agents/video_script/index.js";
import { runVideoAudioJob } from "../agents/video_audio/index.js";
import { runVideoRenderJob } from "../agents/video_render/index.js";
import { runVideoRepurposeJob } from "../agents/video_repurpose/index.js";
import { runRepurposeClipJob } from "../agents/video_repurpose/clip-job.js";
import { runIdeaSelectJob } from "../agents/idea_select/index.js";
import { runCopywriterJob } from "../agents/copywriter/index.js";
import { runTokenHealthJob } from "../agents/token_health/index.js";
import { runQaJob } from "../agents/qa/index.js";
import { runPublisherJob } from "../agents/publisher/index.js";
import { runOrganicReadbackReconciliationJob } from "../agents/organic_readback_reconciler/index.js";
import { runCampaignActionJob } from "../campaigns/actions/executor.js";
import { runCampaignBudgetReconciliationJob } from "../campaigns/actions/budget-reconciliation-job.js";
import { runCampaignPageReconciliationJob } from "../campaigns/actions/page-reconciliation-job.js";
import { runProofPlacerJob } from "../proof-distribution/placer.js";
import { runProofPlacementReadbackJob } from "../proof-distribution/readback-job.js";
import { runLeadMagnetCourierJob } from "../lead-magnets/courier.js";
import { runOutboundCourierJob } from "../outbound/courier.js";
import { runNurtureSequencerJob } from "../outbound/sequencer.js";
import { runProfileUpdaterJob } from "../profiles/updater.js";
import { runGoogleProfileFieldJob } from "../profiles/google-profile-job.js";
import { runGoogleProfileReconciliationJob } from "../profiles/google-profile-reconciliation-job.js";
import { runMetaProfileFieldJob } from "../profiles/meta-profile-job.js";
import { runMetaProfileReconciliationJob } from "../profiles/meta-profile-reconciliation-job.js";
import { runGoogleReplySenderJob } from "../google-profile/reply-job.js";
import { runGoogleReplyReconciliationJob } from "../google-profile/reply-reconciliation-job.js";
import { runGoogleAdsSheetJob } from "../agents/google_ads_sheet/index.js";
import { runGoogleSearchCopyJob } from "../agents/google_search_copy/index.js";
import { runGoogleAdsReadJob } from "../agents/google_ads_read/index.js";
import { runGoogleProfileMetricsReadJob } from "../agents/google_profile_metrics_read/index.js";
import { runMetaAdsReadJob } from "../agents/meta_ads_read/index.js";
import { runBriefDispatchJob } from "../agents/brief_dispatch/index.js";
import { runClientApprovalDispatchJob } from "../agents/client_approval_dispatch/index.js";
import { deadlineFromNow } from "./deadline.js";
import { runRepurposeJob } from "../agents/repurpose/index.js";
import { runProofDiscoveryJob } from "../agents/proof_discovery/index.js";
import { runProofArtifactJob } from "../agents/proof_artifact/index.js";
import { runOpportunityDiscoveryJob } from "../agents/opportunity_discovery/index.js";
import { runOpportunityEvaluateJob } from "../agents/opportunity_evaluate/index.js";
import { runOpportunityStrategiseJob } from "../agents/opportunity_strategise/index.js";
import { runSourceReviewJob } from "../agents/source_review/index.js";
import { runOfferCompileJob } from "../agents/offer_compile/index.js";
import { runCampaignSweepJob } from "../agents/campaign_sweep/index.js";
import { runLeadMagnetBuildJob } from "../agents/lead_magnet_build/index.js";
import { runSalesAgentJob } from "../agents/sales_agent/index.js";
import { runCampaignPlanJob } from "../agents/campaign_plan/index.js";
import { runPageAuditJob } from "../agents/page_audit/index.js";
import { runPageReviseJob } from "../agents/page_revise/index.js";
import { runMetaBuildJob } from "../agents/meta_build/index.js";
import { runRecruitmentMetaBuildJob } from "../agents/recruitment_meta_build/index.js";
import { runMetaBuildSheetJob } from "../agents/meta_build_sheet/index.js";
import { hardBudget } from "./hard-budget.js";
import { checkClientBudget } from "./budget.js";

export interface JobResult {
  ok: boolean;
  retryable: boolean;
  failureMessage?: string;
  /**
   * Not a failure: a refusal that will pass without anybody acting. The
   * worker holds the job instead of failing it, and leaves the slot where it
   * is. Only the budget cap sets this today.
   */
  hold?: boolean;
  usage?: { inputTokens: number; outputTokens: number; costUsd: number };
}

export type JobRunner = (
  sb: SupabaseClient,
  config: RuntimeConfig,
  agent: AgentRow,
  job: AgentJobRow,
  /**
   * Epoch ms this attempt must be finished by. Runners that call a model take
   * it; the rest may ignore it, which TypeScript allows — a function of four
   * parameters satisfies a type of five.
   */
  deadlineAt: number,
) => Promise<JobResult>;

// Agents land one at a time, each with its own gate.
const RUNNERS: Record<string, JobRunner> = {
  icp: runIcpJob,
  market: runMarketJob,
  proof: runProofJob,
  competitor: runCompetitorJob,
  association: runAssociationJob,
  campaign_intel: runCampaignIntelJob,
  brand_strategy: runBrandStrategyJob,
  offer_strategy: runOfferStrategyJob,
  money_model: runMoneyModelJob,
  ideation: runIdeationJob,
  brief: runBriefJob,
  repurpose: runRepurposeJob,
  proof_discovery: runProofDiscoveryJob,
  proof_artifact: runProofArtifactJob,
  opportunity_discovery: runOpportunityDiscoveryJob,
  // Proposes a score; it cannot assert one. See migration 306 and
  // the agent's own header for why that is deliberate.
  opportunity_evaluate: runOpportunityEvaluateJob,
  // Writes the working-out it is allowed to write; proposes the summary
  // fields it is not. The split is the codebase's, not this agent's.
  opportunity_strategise: runOpportunityStrategiseJob,
  // Drafts an offer version, which the existing sign-off flow already
  // treats as a proposal. Leaves price and claims to a person.
  offer_compile: runOfferCompileJob,
  source_review: runSourceReviewJob,
  // Composes a workflow run for an approved plan. The engine that drives it
  // already existed; this is the composer. Calls no model.
  campaign_sweep: runCampaignSweepJob,
  lead_magnet_build: runLeadMagnetBuildJob,
  landing_page: runLandingPageJob,
  video_revise: runVideoReviseJob,
  // The page, and then the thing standing on it.
  sales_agent: runSalesAgentJob,
  // The orchestrator's planning half; the executing half is SQL.
  campaign_plan: runCampaignPlanJob,
  // The polish loop: one reports, a person chooses, the other acts.
  page_audit: runPageAuditJob,
  page_revise: runPageReviseJob,
  // Deterministic ETL, no model. Scheduled rather than run by hand.
  metrics_ingest: runMetricsIngestJob,
  // Reads what the ingest wrote and says what it means.
  reporting: runReportingJob,
  // A brief becomes an asset, or a brief reaches a person.
  creative_build: runCreativeBuildJob,
  // Generated reels. Opening stills are an image build on creative_build.
  // Older briefs and queued retries still use this job key.
  video_build: async () => ({
    ok: false,
    retryable: false,
    failureMessage: "Legacy video production is retired. Start a local video project from the approved brief.",
  }),
  // The cut. video_build's assembly.ts hands a reel to a person; this is
  // the other half. A model writes the edit decision list, code validates
  // it against the clips and the brief's own claims, ffmpeg renders it.
  video_edit: runVideoEditJob,
  source_video_edit: runSourceVideoEditJob,
  motion_design: runMotionDesignJob,
  // New code-rendered route. Its database agent stays paused until source
  // rechecks, renderer compile, review and staged deployment are ready.
  video_script: runVideoScriptJob,
  // Paused by default. Each accepted storyboard queues one exact-scene job.
  video_audio: runVideoAudioJob,
  // Paused registry row; requires the exact Lambda deployment and hosted
  // candidate migration before a worker can claim it.
  video_render: runVideoRenderJob,
  video_repurpose_insights: runVideoRepurposeJob,
  repurpose_clip_extract: runRepurposeClipJob,
  idea_select: runIdeaSelectJob,
  copywriter: runCopywriterJob,
  token_health: runTokenHealthJob,
  qa: runQaJob,
  // Enqueue of publisher and the runners that follow (through
  // recruitment_meta_build) is gated in the database by PR #353
  // (public.is_human_admin() on the request and decision RPCs). This
  // dispatcher runs as service_role after a job is already queued, so it
  // does not re-check the console session. Do not add a second bot gate here.
  // The end of the chain, and the only thing here that makes a client's
  // account say something in public. Does nothing at all unless
  // PUBLISH_ENABLED is on in this runtime AND publishing is on for that
  // client: two switches, so turning it on for one account is not turning
  // it on for every account.
  publisher: runPublisherJob,
  organic_readback_reconciler: runOrganicReadbackReconciliationJob,
  // Held before any generic claim. The released SQL claim has no atomic
  // handler-owned action-key filter; a separate registry read can race a
  // support-bit change. CAMPAIGN_ACTIONS_ENABLED does not lift the hold.
  campaign_action_executor: runCampaignActionJob,
  // Cleared proof reaching a destination that has an API. Same discipline,
  // and its own switch: a client can agree to posting on their own feed
  // without agreeing to their customer's words going on a third party's
  // profile.
  proof_placer: runProofPlacerJob,
  proof_placement_reconciler: runProofPlacementReadbackJob,
  // Keeping the one promise this system makes directly to a stranger: the
  // exact file somebody approved, once. Re-hashes the bytes before every
  // send, because a path can be overwritten after it is approved.
  lead_magnet_courier: runLeadMagnetCourierJob,
  // G02: the governed send. Every rule lives in claim_outbound_messages, so
  // this worker never decides whether somebody consented.
  outbound_courier: runOutboundCourierJob,
  // G11: decides nothing itself. Who receives what, and whether a sequence
  // has stopped being relevant to them, is read inside one snapshot in the
  // database rather than across a gap in a worker.
  nurture_sequencer: runNurtureSequencerJob,
  // G05: only claims fields the platform lets an adapter write, so an
  // Instagram bio never reaches it and stays a job for a person.
  profile_updater: runProfileUpdaterJob,
  google_profile_field_writer: runGoogleProfileFieldJob,
  google_profile_field_reconciler: runGoogleProfileReconciliationJob,
  meta_profile_field_writer: runMetaProfileFieldJob,
  meta_profile_field_reconciler: runMetaProfileReconciliationJob,
  campaign_budget_reconciler: runCampaignBudgetReconciliationJob,
  campaign_page_reconciler: runCampaignPageReconciliationJob,
  google_reply_sender: runGoogleReplySenderJob,
  google_reply_reconciler: runGoogleReplyReconciliationJob,
  brief_dispatch: runBriefDispatchJob,
  client_approval_dispatch: runClientApprovalDispatchJob,
  // Approved assets become a paused Meta campaign. No model; launching stays
  // a person in Ads Manager.
  meta_build: runMetaBuildJob,
  recruitment_meta_build: runRecruitmentMetaBuildJob,
  // The same build written out for a person, for when there is no usable
  // token. Reads only, and never calls Meta.
  meta_build_sheet: runMetaBuildSheetJob,
  // The same idea for Google, where there is no adapter at all yet: every
  // object written out for a hand build. Reads only, calls nothing, and holds
  // no credential — so it works precisely when the automated path does not.
  google_ads_sheet: runGoogleAdsSheetJob,
  google_search_copy: runGoogleSearchCopyJob,
  google_ads_read: runGoogleAdsReadJob,
  google_profile_metrics_read: runGoogleProfileMetricsReadJob,
  meta_ads_read: runMetaAdsReadJob,
  // outcome until that product decision is made.
};

const localVideoWorkerPath = process.env.LOCAL_VIDEO_WORKER_PATH?.trim();

const runLocalVideoJob: JobRunner = async (sb, config, _agent, job, deadlineAt) => {
  if (!localVideoWorkerPath) throw new Error("Local video worker is unavailable.");
  const { runSupabaseLocalVideoJob } = await import(pathToFileURL(resolve(localVideoWorkerPath)).href);
  const signal = AbortSignal.timeout(Math.max(1, deadlineAt - Date.now()));
  // The client's theme and cited proof photos, resolved with the page
  // builder's theme code so reels and pages match.
  const { theme, images, voice } = job.client_id && job.input_id
    ? await loadVideoRenderContext(sb, job.client_id, job.input_id)
    : { theme: null, images: {}, voice: null };
  // Automatic QA with Claude looking at the frames; best effort, never blocking.
  const critic = process.env.VIDEO_CRITIC_ENABLED === "false" ? null : makeVideoCritic(config, deadlineAt);
  await runSupabaseLocalVideoJob(sb, job, { signal, theme, images, voice, critic });
  return { ok: true, retryable: false, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
};

export function hasRunner(agentKey: string): boolean {
  return agentKey === "local_video_render" ? Boolean(localVideoWorkerPath) : agentKey in RUNNERS;
}

export function registeredAgentKeys(): string[] {
  return localVideoWorkerPath ? [...Object.keys(RUNNERS), "local_video_render"] : Object.keys(RUNNERS);
}

export async function dispatchJob(
  sb: SupabaseClient,
  config: RuntimeConfig,
  agent: AgentRow,
  job: AgentJobRow,
): Promise<JobResult> {
  const runner = job.agent_key === "local_video_render" && localVideoWorkerPath
    ? runLocalVideoJob
    : RUNNERS[job.agent_key];
  if (!runner) {
    throw new Error(`No runtime implementation for agent_key "${job.agent_key}" (job ${job.id}).`);
  }
  // Before the runner, not inside it: a client over its monthly cap stops
  // here whatever the agent is, including one added later that forgets to
  // ask. Non-retryable, because a retry spends the money the cap refused and
  // three attempts at the same refusal is three lies about having tried.
  if (job.hard_budget_required) {
    if (!hardBudget.getStore()?.owns(job)) {
      return { ok: false, retryable: false, hold: true, failureMessage: "Missing hard-budget reservation." };
    }
    return runner(sb, config, agent, job, deadlineFromNow(config, job.agent_key));
  }
  const budget = await checkClientBudget(sb, job.client_id);
  if (!budget.allowed) {
    // Held, not failed. The cap passes when somebody raises it or when the
    // month rolls, and neither of those used to bring the work back: the
    // job was failed non-retryably and its slot with it, so a cap reached
    // on the 3rd threw away the rest of that client's month.
    return { ok: false, retryable: false, hold: true, failureMessage: budget.message };
  }
  // Computed here rather than inside each runner so every agent is bounded by
  // construction, including any added later that forgets to ask.
  return runner(sb, config, agent, job,
    deadlineFromNow(config, job.agent_key));
}
