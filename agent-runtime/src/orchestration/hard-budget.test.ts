import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgentJobRow } from "../queue.js";
import {
  AgentBudget, HardBudgetHold, IMAGE_MODEL, IMAGE_OUTPUT_TOKEN_CEILING, imageCallBound, imageUsageUsd,
} from "./hard-budget.js";

const TEXT_TURN_USD = 7.3536; // Opus 5, one iteration, full context at the 5-minute write tariff.

function harness(agentKey: string) {
  const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ data: null, error: null as { message: string } | null }));
  const job = {
    id: "job-1", agent_key: agentKey, client_id: "client-1", attempts: 1, max_attempts: 3,
    lease_owner: "worker", params: {}, hard_budget_required: true,
  } as unknown as AgentJobRow;
  return { rpc, budget: new AgentBudget({ rpc } as unknown as SupabaseClient, job, "worker") };
}

describe("reviewed model-spend bounds", () => {
  it.each(["landing_page", "sales_agent"])("reserves the text-only Opus 5 turn for %s", async agentKey => {
    const { rpc, budget } = harness(agentKey);
    await expect(budget.prepare("claude-opus-5")).resolves.toBe("claude-opus-5");
    expect(rpc).toHaveBeenCalledWith("reserve_agent_budget_turn",
      { p_job_id: "job-1", p_attempt: 1, p_owner: "worker", p_turn: 0, p_usd: TEXT_TURN_USD });
    await expect(budget.beforeCall("claude-opus-5", 0)).resolves.toBe(1);
    expect(rpc).toHaveBeenLastCalledWith("reserve_agent_budget_turn", expect.objectContaining({ p_turn: 1, p_usd: TEXT_TURN_USD }));
  });

  it.each(["landing_page", "sales_agent"])("holds %s if it ever asks for web search", async agentKey => {
    const { budget } = harness(agentKey);
    await expect(budget.beforeCall("claude-opus-5", 5)).rejects.toThrow("Agent tools differ from the reviewed budget bound.");
  });

  it("still holds an agent with no reviewed bound", async () => {
    const { rpc, budget } = harness("page_revise");
    await expect(budget.prepare("claude-opus-5")).rejects.toThrow("This agent has no reviewed model-spend bound.");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("reviewed image-call bound", () => {
  it("bounds one GPT-Image-2 call by prompt bytes and the output-token ceiling", () => {
    const prompt = "é".repeat(500); // 1,000 UTF-8 bytes
    expect(IMAGE_OUTPUT_TOKEN_CEILING).toBe(20_000);
    expect(imageCallBound(IMAGE_MODEL, prompt)).toBe((2_000 * 5 + 20_000 * 30) / 1e6); // USD 0.61
    expect(() => imageCallBound("gpt-image-2.5-sunburst", prompt)).toThrow(HardBudgetHold);
  });

  it("prices only complete text-only receipts", () => {
    const usage = { input_tokens: 300, output_tokens: 6_000, total_tokens: 6_300,
      input_tokens_details: { text_tokens: 300, image_tokens: 0 } };
    expect(imageUsageUsd(usage)).toBe(0.1815);
    expect(imageUsageUsd({ ...usage, input_tokens_details: { text_tokens: 200, image_tokens: 100 } })).toBeNull();
    expect(imageUsageUsd({ ...usage, total_tokens: 1 })).toBeNull();
    expect(imageUsageUsd(undefined)).toBeNull();
  });

  it("reserves image calls in the job's turn sequence and records them in full", async () => {
    const { rpc, budget } = harness("creative_build");
    await budget.beforeCall("claude-opus-5", 0);
    const call = await budget.beforeImageCall(IMAGE_MODEL, "A bright storefront");
    expect(call.turn).toBe(2);
    await budget.settleImageCall(call, 0.18);
    expect(rpc).toHaveBeenLastCalledWith("settle_image_agent_budget_turn",
      { p_job_id: "job-1", p_attempt: 1, p_owner: "worker", p_turn: 2, p_usd: 0.18 });
  });

  it("stops further image calls once one costs more than its bound", async () => {
    const { budget } = harness("creative_build");
    const call = await budget.beforeImageCall(IMAGE_MODEL, "A bright storefront");
    await budget.settleImageCall(call, call.reservedUsd + 0.01);
    await expect(budget.beforeImageCall(IMAGE_MODEL, "Frame two")).rejects.toThrow("cost more than its reviewed bound");
  });

  it("refuses image calls for any other agent or model", async () => {
    await expect(harness("landing_page").budget.beforeImageCall(IMAGE_MODEL, "x")).rejects.toThrow(HardBudgetHold);
    await expect(harness("creative_build").budget.beforeImageCall("gpt-image-1", "x")).rejects.toThrow(HardBudgetHold);
  });
});
