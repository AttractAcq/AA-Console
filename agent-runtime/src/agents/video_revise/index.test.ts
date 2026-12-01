import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RuntimeConfig } from "../../config.js";
import type { AgentRow } from "../../orchestration/registry.js";
import type { AgentJobRow } from "../../queue.js";

const { model } = vi.hoisted(() => ({ model: vi.fn() }));
vi.mock("../../tools/anthropic.js", async () => ({ ...await vi.importActual("../../tools/anthropic.js"), runAgentLoop: model }));
vi.mock("../proof.js", async () => ({ ...await vi.importActual("../proof.js"), loadUsableProof: async () => [] }));
import { commentList, runVideoReviseJob, sceneAt } from "./index.js";
import { CAMERA_ROLL } from "../brief/storyboard.test.js";

const timings = [{ scene: 1, start: 0, end: 3.2 }, { scene: 2, start: 3.2, end: 7 }, { scene: 3, start: 7, end: 13 }];

describe("mapping comments to scenes", () => {
  it("finds the scene playing at a moment", () => {
    expect(sceneAt(timings, 0)).toBe(1);
    expect(sceneAt(timings, 3.5)).toBe(2);
    expect(sceneAt(timings, 20)).toBe(3);
    expect(sceneAt(timings, null)).toBeNull();
  });
  it("labels each comment with its time and scene", () => {
    expect(commentList([{ text: "Faster hook", at_seconds: 1 }, { text: "Warmer music" }], timings))
      .toBe("1. (at 0:01, scene 1) Faster hook\n2. (whole video) Warmer music");
  });
});

function database() {
  const updates: Array<Record<string, unknown>> = [];
  const rpc = vi.fn(async () => ({ data: "render-job", error: null }));
  const from = vi.fn((table: string) => {
    const q: any = {
      select: () => q, eq: () => q,
      update: (v: Record<string, unknown>) => { updates.push({ table, ...v }); return q; },
      insert: async () => ({ error: null }),
      then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r),
      maybeSingle: async () => ({ error: null, data:
        table === "video_revision_requests" ? { id: "req", client_id: "client", asset_id: "asset", brief_id: "brief", status: "queued",
          comments: [{ text: "Make the hook say 'Phone full?'", at_seconds: 1 }] }
        : table === "client_briefs" ? { id: "brief", title: "Camera Roll", body: "WhatsApp +27671434792", content_format: "reel", video_storyboard: CAMERA_ROLL }
        : table === "client_media_assets" ? { id: "asset", storage_path: "client/video/x.mp4" } : null }),
    };
    return q;
  });
  const storage = { from: () => ({ download: async () => ({ data: new Blob([JSON.stringify({ scenes: timings })]) }) }) };
  return { sb: { from, rpc, storage } as unknown as SupabaseClient, updates, rpc };
}

const job = { id: "job", client_id: "client", input_table: "video_revision_requests", input_id: "req" } as AgentJobRow;
const config = { anthropicApiKeyByAgent: {}, anthropicApiKey: "k", model: "claude-opus-5", videoStoryboardModel: "claude-opus-5-5" } as RuntimeConfig;

describe("the revision job", () => {
  beforeEach(() => model.mockReset());

  it("revises the storyboard from the comments and queues the re-render", async () => {
    const revised = structuredClone(CAMERA_ROLL);
    revised.scenes[0] = { ...revised.scenes[0]!, headline: "Phone full?", emphasis: [] };
    model.mockResolvedValue({ submitted: { notes: "Scene 1 headline changed.", storyboard: revised }, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.01 } });
    const db = database();
    const result = await runVideoReviseJob(db.sb, config, { agent_key: "video_revise" } as AgentRow, job, Date.now() + 60_000);
    expect(result.ok).toBe(true);
    expect(model.mock.calls[0]?.[0]).toMatchObject({ model: "claude-opus-5-5", effort: "high" });
    expect(String(model.mock.calls[0]?.[0]?.prompt)).toContain("(at 0:01, scene 1)");
    expect(db.rpc).toHaveBeenCalledWith("apply_video_revision_v1", expect.objectContaining({
      p_request_id: "req", p_call_to_action: "Grab the scope sheet on WhatsApp", p_notes: "Scene 1 headline changed.",
    }));
    expect(db.updates.some((u) => u.status === "revising" && u.previous_storyboard)).toBe(true);
  });

  it("fails the request, without applying, when the revision breaks the contract", async () => {
    const broken = { ...structuredClone(CAMERA_ROLL), scenes: CAMERA_ROLL.scenes.slice(1) };
    model.mockResolvedValue({ submitted: { notes: "Cut the hook.", storyboard: broken }, usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 } });
    const db = database();
    const result = await runVideoReviseJob(db.sb, config, { agent_key: "video_revise" } as AgentRow, job, Date.now() + 60_000);
    expect(result.ok).toBe(false);
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.updates.at(-1)).toMatchObject({ status: "failed" });
  });
});
