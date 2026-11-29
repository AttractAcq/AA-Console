import { describe, expect, it, vi } from "vitest";
import { runLeadMagnetBuildJob } from "../lead_magnet_build/index.js";
import { runCampaignSweepJob } from "./index.js";

vi.mock("../../queue.js", () => ({ appendEvent: vi.fn(async () => undefined) }));

describe("campaign sweep uses planned ideas", () => {
  it.each([
    { magnetOnly: false, videoFormat: "reel" },
    { magnetOnly: false, videoFormat: "story" },
    { magnetOnly: false, videoFormat: "single" },
    { magnetOnly: true, videoFormat: "reel" },
    { magnetOnly: false, videoFormat: "single", hasFiledBrief: true },
  ])("composes $videoFormat (magnet-only: $magnetOnly)", async ({ magnetOnly, videoFormat, hasFiledBrief }) => {
    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const campaign = {
      id: "campaign-1", client_id: "client-1", name: "Campaign", acquisition_mode: "both",
      channels: ["instagram", "facebook"], content_count: 2,
      organic_content_count: 1, paid_content_count: 1,
      content_spec_id: "spec-1", content_spec_hash: "hash-1",
      content_ideas_generated_at: "2026-11-15T00:00:00Z",
      plan_approved_fingerprint: "fingerprint-1",
      needs_landing_page: true, needs_sales_agent: true, needs_lead_magnet: true,
    };
    const spec = { client_id: "client-1", campaign_id: "campaign-1", content_hash: "hash-1",
      pieces: [
        { route: "organic", platform: "instagram", media_type: "video", content_format: videoFormat },
        { route: "paid", platform: "facebook", media_type: "image", content_format: "carousel" },
      ] };
    const filedAt = "2026-11-16T00:00:00Z";
    const filedIdea = { id: "idea-1", archived_at: filedAt, updated_at: filedAt,
      media_type: "video", content_format: videoFormat, target_platform: "instagram" };
    const sb = {
      from: (table: string) => {
        const query = { select: () => query, eq: () => query, neq: () => query,
          order: async () => ({ data: [filedIdea, { id: "idea-2", archived_at: null }], error: null }),
          limit: async () => ({ data: [], error: null }),
          maybeSingle: async () => ({ data: table === "client_campaigns" ? campaign
            : table === "campaign_content_spec_versions_v7" ? spec
            : table === "client_briefs" ? { ...filedIdea, id: "filed-brief" } : null, error: null }) };
        return query;
      },
      rpc: async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        if (name === "campaign_sweep_blocker_v6") return { data: null, error: null };
        if (name === "bind_campaign_planned_ideas_v7")
          return hasFiledBrief ? { data: null, error: { code: "23514", message: "Archived idea" } }
            : { data: ["idea-1", "idea-2"], error: null };
        if (name === "campaign_planned_ideas_match_spec_v7") return { data: true, error: null };
        if (name === "create_workflow_run") return { data: { id: "run-1" }, error: null };
        if (name === "ensure_campaign_route_packages_v7") return { data: [
          { id: "organic-package", route: "organic", version: 1 },
          { id: "paid-package", route: "paid", version: 1 },
        ], error: null };
        if (name === "create_delivery_work_item_v6") return { data: {
          id: `work-${args.p_item_key}` }, error: null };
        if (name === "ensure_campaign_conversion_drafts_v7") return { data: {
          page_id: "page-1", page_work_item_id: "page-work-1",
          sales_agent_id: "agent-1", sales_work_item_id: "agent-work-1",
        }, error: null };
        if (name === "ensure_campaign_magnet_draft_v7") return { data: {
          magnet_id: "magnet-1", work_item_id: "magnet-work-1",
        }, error: null };
        return { data: null, error: null };
      },
    } as unknown as Parameters<typeof runCampaignSweepJob>[0];
    const job = { id: "job-1", client_id: "client-1", input_table: "client_campaigns",
      input_id: "campaign-1",
      params: magnetOnly ? { scope: "lead_magnet", plan_fingerprint: "fingerprint-1" } : null } as Parameters<typeof runCampaignSweepJob>[3];
    const run = magnetOnly ? runLeadMagnetBuildJob : runCampaignSweepJob;
    const result = await run(sb, {} as Parameters<typeof runCampaignSweepJob>[1],
      {} as Parameters<typeof runCampaignSweepJob>[2],
      job, Date.now() + 60_000);
    expect(result).toMatchObject({ ok: true });
    const steps = calls.filter((call) => call.name === "add_workflow_agent_step");
    if (magnetOnly) {
      expect(steps.map((step) => step.args.p_step_key)).toEqual(["conversion_lead_magnet"]);
      expect(calls.find((call) => call.name === "create_workflow_run")?.args.p_input_snapshot)
        .toMatchObject({ scope: "lead_magnet", plan_fingerprint: "fingerprint-1" });
      expect(calls.some((call) => call.name === "ensure_campaign_conversion_drafts_v7")).toBe(false);
      expect(calls.some((call) => call.name === "ensure_campaign_route_packages_v7")).toBe(false);
      expect(calls.at(-1)?.name).toBe("seal_workflow_run");
      return;
    }
    if (hasFiledBrief) {
      expect(steps.map((step) => step.args.p_step_key)).not.toContain("piece1_brief");
      expect(steps.find((step) => step.args.p_step_key === "piece1_create")?.args).toMatchObject({
        p_input_table: "client_briefs", p_input_id: "filed-brief", p_dependencies: [],
      });
      expect(steps.find((step) => step.args.p_step_key === "piece1_motion")?.args).toMatchObject({
        p_input_id: "filed-brief", p_dependencies: ["piece1_create"],
      });
      expect(steps.find((step) => step.args.p_step_key === "piece2_brief")?.args.p_input_id).toBe("idea-2");
      return;
    }
    expect(steps.map((step) => step.args.p_step_key)).toEqual([
      "piece1_brief", "piece1_create", "piece1_motion", "piece1_edit",
      "piece2_brief", "piece2_create", "conversion_page", "conversion_sales_agent",
      "conversion_lead_magnet",
    ]);
    for (const step of steps.slice(0, 4)) {
      expect(step.args.p_input_params).toEqual(videoFormat === "reel" ? {} : { [`campaign_video_${videoFormat}`]: true });
    }
    expect(steps[0]?.args).toMatchObject({ p_input_id: "idea-1", p_input_from_step_key: null });
    expect(steps[4]?.args).toMatchObject({ p_input_id: "idea-2", p_input_from_step_key: null });
    expect(calls.find((call) => call.name === "create_workflow_run")?.args.p_input_snapshot)
      .toMatchObject({ planned_idea_ids: ["idea-1", "idea-2"],
        needs_landing_page: true, needs_sales_agent: true, needs_lead_magnet: true });
    expect(steps[7]?.args).toMatchObject({ p_step_key: "conversion_sales_agent",
      p_dependencies: ["conversion_page"], p_input_id: "agent-1" });
    expect(steps[8]?.args).toMatchObject({ p_step_key: "conversion_lead_magnet",
      p_dependencies: [], p_agent_key: "lead_magnet_build", p_input_id: "magnet-1" });
    expect(calls.filter((call) => call.name === "create_delivery_work_item_v6"))
      .toHaveLength(2);
    expect(calls.filter((call) => call.name === "bind_campaign_conversion_work_v7"))
      .toHaveLength(2);
    expect(calls.at(-1)).toMatchObject({ name: "seal_workflow_run", args: { p_run_id: "run-1" } });
  });
});
