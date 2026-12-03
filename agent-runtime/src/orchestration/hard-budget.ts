import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgentJobRow } from "../queue.js";

export class HardBudgetHold extends Error {
  constructor(message: string, readonly requiredUsd: number | null = null) { super(message); }
}
export const hardBudget = new AsyncLocalStorage<AgentBudget>();
export const OUTPUT_TOKEN_LIMIT = 32_000;

// These runners use the same Messages loop exclusively. An unpriced runner or
// model is held before dispatch. Review its provider paths before adding it.
const searchLimits = new Map<string, number>([
  ["market", 15], ["icp", 0], ["offer_strategy", 0], ["opportunity_discovery", 0],
  ["opportunity_evaluate", 0], ["opportunity_strategise", 0], ["offer_compile", 0], ["source_review", 0], ["campaign_plan", 0],
  ["brief", 0], ["creative_build", 0], // Creative dispatch additionally validates the saved route.
  // Both write through runAgentLoop only, without web search: no image,
  // OpenAI or direct client calls. Re-review if either gains another provider path.
  ["landing_page", 0], ["sales_agent", 0],
]);

// These agents compose database work or render locally. Downstream agents
// have their own leases and must reserve separately before making paid calls.
const zeroCostWorkers = new Set(["campaign_sweep", "local_video_render"]);

const researchModel = "claude-sonnet-4-6";
async function clientPolicy(db: SupabaseClient, clientId: string) {
  try {
    const { data, error } = await db.rpc("client_model_budget_policy", { p_client_id: clientId });
    if (!error && (data === "legacy" || data === "reserved" || data === researchModel)) return data as string;
  } catch { /* A policy read failure cannot authorize spend. */ }
  throw new HardBudgetHold("Client model budget policy could not be verified.");
}

export async function requireDirectModelAccess(db: SupabaseClient, clientId: string) {
  if (await clientPolicy(db, clientId) !== "legacy") {
    throw new HardBudgetHold("This client requires a reserved agent job before a model call.");
  }
}

function rates(model: string) {
  if (model === "claude-opus-5") return { input: 5, output: 25, write5m: 6.25, write1h: 10, read: 0.5 };
  // Claude Opus 5.5 list price (Dec 2026): $4 / $20 per MTok, cache writes 1.25x (5m) and 2x (1h), reads $0.20.
  if (model === "claude-opus-5-5") return { input: 4, output: 20, write5m: 5, write1h: 8, read: 0.2 };
  if (model === researchModel) return { input: 3, output: 15, write5m: 3.75, write1h: 6, read: 0.3 };
  throw new HardBudgetHold("Provider model has no reviewed hard-budget bound.");
}

// Reserve the full context for every server sampling iteration.
function turnBound(model: string, searches: number): number {
  if (!Number.isInteger(searches) || searches < 0 || searches > 15) {
    throw new HardBudgetHold("Provider request has no reviewed hard-budget bound.");
  }
  const price = rates(model);
  const iterations = searches ? 10 : 1;
  const inputMicros = 1_048_576 * (searches ? price.write1h : price.write5m);
  return (iterations * (inputMicros + OUTPUT_TOKEN_LIMIT * price.output) + searches * 10_000) / 1e6;
}

// GPT-Image-2 on the direct Images API, standard tier, text prompt only.
// https://developers.openai.com/api/docs/pricing (text input USD 5/M, image output USD 30/M).
// OpenAI publishes no per-image output-token table for this model. The
// runtime's own planning estimate for high quality is USD 0.165 (about 5,500
// output tokens) and the published gpt-image-1 high portrait figure was
// 6,240. The ceiling below is over three times either. A charge above it is
// still recorded in full and stops further image calls for the job.
export const IMAGE_MODEL = "gpt-image-2";
export const IMAGE_OUTPUT_TOKEN_CEILING = 20_000;
const imageRates = { textInput: 5, imageOutput: 30 };
const IMAGES_PER_CALL = 1;

/** A byte-level BPE token covers at least one byte, so prompt bytes bound input tokens. */
export function imageCallBound(model: string, prompt: string): number {
  if (model !== IMAGE_MODEL) throw new HardBudgetHold("Image model has no reviewed hard-budget bound.");
  const inputTokens = Buffer.byteLength(prompt, "utf8") + 1_000;
  return Math.ceil(inputTokens * imageRates.textInput +
    IMAGES_PER_CALL * IMAGE_OUTPUT_TOKEN_CEILING * imageRates.imageOutput) / 1e6;
}

/** Price a text-only Images API receipt, or null when usage is incomplete or includes image input. */
export function imageUsageUsd(usage: {
  input_tokens?: unknown; output_tokens?: unknown; total_tokens?: unknown;
  input_tokens_details?: { text_tokens?: unknown; image_tokens?: unknown } | null;
  output_tokens_details?: { text_tokens?: unknown; image_tokens?: unknown } | null;
} | null | undefined): number | null {
  const counter = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  if (!usage || !counter(usage.input_tokens) || !counter(usage.output_tokens) ||
      usage.total_tokens !== usage.input_tokens + usage.output_tokens ||
      usage.input_tokens_details?.text_tokens !== usage.input_tokens || usage.input_tokens_details.image_tokens !== 0 ||
      (usage.output_tokens_details && (usage.output_tokens_details.text_tokens !== 0 ||
        usage.output_tokens_details.image_tokens !== usage.output_tokens))) return null;
  return Math.ceil(usage.input_tokens * imageRates.textInput + usage.output_tokens * imageRates.imageOutput) / 1e6;
}

export class AgentBudget {
  private turn = 0;
  private imageOverrun = false;
  constructor(private db: SupabaseClient, private job: AgentJobRow, private owner: string) {}

  owns(job: AgentJobRow) {
    return job.id === this.job.id && job.attempts === this.job.attempts && job.client_id === this.job.client_id;
  }

  private async receipt(action: "reserve" | "settle" | "settle_image", turn: number, usd: number) {
    try {
      const { error } = await this.db.rpc(action + "_agent_budget_turn", {
        p_job_id: this.job.id, p_attempt: this.job.attempts, p_owner: this.owner, p_turn: turn, p_usd: usd,
      });
      if (!error) return;
      if (/^Hard cap: call requires USD [\d.]+, available USD [\d.]+$/.test(error.message)) {
        throw new HardBudgetHold(error.message, usd);
      }
    } catch (error) {
      if (error instanceof HardBudgetHold) throw error;
    }
    throw new HardBudgetHold("Budget " + action + " could not be verified. Check the current cap, lease and reservation receipts.");
  }

  async prepare(model: string) {
    if (!this.job.client_id) throw new HardBudgetHold("This job has no budget client.");
    if (zeroCostWorkers.has(this.job.agent_key)) {
      await this.receipt("reserve", 0, 0);
      return model;
    }
    const searches = searchLimits.get(this.job.agent_key);
    if (searches === undefined) throw new HardBudgetHold("This agent has no reviewed model-spend bound.");
    if (this.job.agent_key === "market") {
      const policy = await clientPolicy(this.db, this.job.client_id);
      if (policy === "legacy") throw new HardBudgetHold("Claim and client budget policy disagree.");
      if (policy === researchModel) model = policy;
    }
    await this.receipt("reserve", 0, turnBound(model, searches));
    return model;
  }

  async beforeCall(model: string, searches: number) {
    if (searchLimits.get(this.job.agent_key) !== searches) throw new HardBudgetHold("Agent tools differ from the reviewed budget bound.");
    const turn = ++this.turn;
    await this.receipt("reserve", turn, turnBound(model, searches));
    return turn;
  }

  async settle(turn: number, usd: number) {
    await this.receipt("settle", turn, usd);
  }

  /** Reserve one text-to-image call. Shares the turn sequence with Messages calls. */
  async beforeImageCall(model: string, prompt: string) {
    if (this.job.agent_key !== "creative_build") throw new HardBudgetHold("This agent has no reviewed image bound.");
    if (this.imageOverrun) {
      throw new HardBudgetHold("An image call cost more than its reviewed bound. Review the image ceiling before rendering more.");
    }
    const usd = imageCallBound(model, prompt);
    const turn = ++this.turn;
    await this.receipt("reserve", turn, usd);
    return { turn, reservedUsd: usd };
  }

  /** Records the priced receipt in full, even above the reservation. */
  async settleImageCall(call: { turn: number; reservedUsd: number }, usd: number) {
    await this.receipt("settle_image", call.turn, usd);
    if (usd > call.reservedUsd) this.imageOverrun = true;
  }

  async finish() {
    // Turn zero is never a provider dispatch. Once turn one starts, SQL has
    // already transferred its hold. An ambiguous sent turn stays fully booked.
    await this.settle(0, 0);
  }
}

export function strictUsageUsd(model: string, usage: {
  input_tokens: number; output_tokens: number; cache_creation_input_tokens: number | null;
  cache_creation?: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null;
  cache_read_input_tokens: number | null; server_tool_use: { web_search_requests: number } | null;
}, searchEnabled: boolean): number {
  const counter = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const optionalCounter = (n: unknown) => n === null || counter(n);
  if (!counter(usage.input_tokens) || !counter(usage.output_tokens) ||
      !optionalCounter(usage.cache_creation_input_tokens) || !optionalCounter(usage.cache_read_input_tokens) ||
      (usage.server_tool_use ? !counter(usage.server_tool_use.web_search_requests) : searchEnabled)) {
    throw new HardBudgetHold("Incomplete provider usage. Full reservation retained.");
  }
  const writes = usage.cache_creation_input_tokens ?? 0;
  const shortWrites = usage.cache_creation?.ephemeral_5m_input_tokens ?? 0;
  const longWrites = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  if (!counter(shortWrites) || !counter(longWrites) || shortWrites + longWrites !== writes) {
    throw new HardBudgetHold("Incomplete cache write usage. Full reservation retained.");
  }
  const price = rates(model);
  return Math.ceil(usage.input_tokens * price.input + usage.output_tokens * price.output +
    shortWrites * price.write5m + longWrites * price.write1h + (usage.cache_read_input_tokens ?? 0) * price.read +
    (usage.server_tool_use?.web_search_requests ?? 0) * 10_000) / 1e6;
}
