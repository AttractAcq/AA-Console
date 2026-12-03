import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RuntimeConfig } from "../../config.js";
import type { AgentJobRow } from "../../queue.js";
import { AgentBudget, hardBudget, HardBudgetHold } from "../../orchestration/hard-budget.js";
import { RenderError } from "./render.js";
import { hardBudgetCreativeRoute, renderImageWithinBudget } from "./index.js";

afterEach(() => vi.unstubAllGlobals());

const job = { id: "job-1", client_id: "client-1" };
const render = { client_id: "client-1", job_id: "job-1", quality: "medium", size: "1024x1536", reference_path: null };
const generation = { client_id: "client-1", media_type: "image", reference_path: null };
const brief = { client_id: "client-1", purpose: "client", media_type: "image", content_format: "single" };

describe("hardBudgetCreativeRoute", () => {
  it.each(["single", "carousel", "story"])("admits a same-client text-prompted image %s", format => {
    expect(hardBudgetCreativeRoute(job, render, generation, { ...brief, content_format: format }, false, "gpt-image-2")).toBe(true);
  });

  it("keeps admitting the single text draft", () => {
    expect(hardBudgetCreativeRoute(job, render, { ...generation, media_type: "text" },
      { ...brief, media_type: "text" }, false, "gpt-image-2")).toBe(true);
  });

  it.each([
    ["another client's brief", { brief: { ...brief, client_id: "client-2" } }],
    ["a recruitment brief", { brief: { ...brief, purpose: "recruitment" } }],
    ["a text carousel", { brief: { ...brief, media_type: "text", content_format: "carousel" }, generation: { ...generation, media_type: "text" } }],
    ["a video brief", { brief: { ...brief, media_type: "video", content_format: "reel" } }],
    ["a reference edit", { render: { ...render, reference_path: "client-1/ref.png" } }],
    ["a generation reference", { generation: { ...generation, reference_path: "client-1/ref.png" } }],
    ["a frame remake", { remake: true }],
    ["an unpriced image model", { model: "gpt-image-2.5-sunburst" }],
    ["an unknown size", { render: { ...render, size: "2048x2048" } }],
  ])("holds %s", (_label, o: Record<string, unknown>) => {
    expect(hardBudgetCreativeRoute(
      (o.job ?? job) as typeof job, (o.render ?? render) as typeof render,
      (o.generation ?? generation) as typeof generation, (o.brief ?? brief) as typeof brief,
      Boolean(o.remake), (o.model as string | undefined) ?? "gpt-image-2",
    )).toBe(false);
  });
});

function budgeted() {
  const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ data: null, error: null }));
  const row = { id: "job-1", agent_key: "creative_build", client_id: "client-1", attempts: 1, lease_owner: "worker" } as unknown as AgentJobRow;
  return { rpc, budget: new AgentBudget({ rpc } as unknown as SupabaseClient, row, "worker") };
}
const config = { openaiApiKey: "test-key", imageModel: "gpt-image-2" } as RuntimeConfig;
const usage = { input_tokens: 200, output_tokens: 1_600, total_tokens: 1_800,
  input_tokens_details: { text_tokens: 200, image_tokens: 0 } };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "x-request-id": "req-1" } });

describe("renderImageWithinBudget", () => {
  it("reserves before the call and settles from the usage receipt", async () => {
    const { rpc, budget } = budgeted();
    const fetchMock = vi.fn(async () => {
      expect(rpc).toHaveBeenCalledWith("reserve_agent_budget_turn", expect.objectContaining({ p_turn: 1 }));
      return reply({ data: [{ b64_json: "YWJj" }], usage });
    });
    vi.stubGlobal("fetch", fetchMock);
    const out = await hardBudget.run(budget, () =>
      renderImageWithinBudget(config, "A storefront", { size: "1024x1536", quality: "medium" }));
    expect(out.bytes.toString()).toBe("abc");
    expect(rpc).toHaveBeenLastCalledWith("settle_image_agent_budget_turn",
      expect.objectContaining({ p_turn: 1, p_usd: (200 * 5 + 1_600 * 30) / 1e6 }));
  });

  it("retains the reservation and holds when usage is missing", async () => {
    const { rpc, budget } = budgeted();
    vi.stubGlobal("fetch", vi.fn(async () => reply({ data: [{ b64_json: "YWJj" }] })));
    await expect(hardBudget.run(budget, () =>
      renderImageWithinBudget(config, "A storefront", { size: "1024x1536", quality: "medium" })))
      .rejects.toBeInstanceOf(HardBudgetHold);
    expect(rpc).not.toHaveBeenCalledWith("settle_image_agent_budget_turn", expect.anything());
  });

  it("settles a billed failure, then surfaces the render error", async () => {
    const { rpc, budget } = budgeted();
    vi.stubGlobal("fetch", vi.fn(async () => reply({ error: { message: "upstream" }, usage }, 500)));
    await expect(hardBudget.run(budget, () =>
      renderImageWithinBudget(config, "A storefront", { size: "1024x1536", quality: "medium" })))
      .rejects.toBeInstanceOf(RenderError);
    expect(rpc).toHaveBeenLastCalledWith("settle_image_agent_budget_turn", expect.anything());
  });

  it("refuses a reference edit before any reservation", async () => {
    const { rpc, budget } = budgeted();
    await expect(hardBudget.run(budget, () => renderImageWithinBudget(config, "x", {
      size: "1024x1536", quality: "medium",
      reference: { bytes: Buffer.from("r"), contentType: "image/png", filename: "r.png" },
    }))).rejects.toThrow("reference");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("leaves unenrolled jobs on the plain renderer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ data: [{ b64_json: "YWJj" }] })));
    const out = await renderImageWithinBudget(config, "x", { size: "1024x1536", quality: "medium" });
    expect(out.bytes.toString()).toBe("abc");
  });
});
