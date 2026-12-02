// Anthropic client and tool loop.
//
// Deliberately a hand-rolled loop over the official SDK rather than the
// SDK's tool runner: an agent here does server-tool research and then hands
// back one structured payload, and owning the loop is what lets us cap
// turns, repair history, and classify failures for the retry decision.
//
// STREAMING IS NOT OPTIONAL. Non-streaming requests with web_search time
// out against the HTTP timeout while the server tool works — this was a
// live failure in the v5 runtime (PROVIDER_TIMEOUT), and the SDK gives the
// same guidance independently for large max_tokens.

import Anthropic from "@anthropic-ai/sdk";
import { logger } from "../logging/logger.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hardBudget, OUTPUT_TOKEN_LIMIT, requireDirectModelAccess, strictUsageUsd } from "../orchestration/hard-budget.js";
import { estimateCostUsd, type TokenUsage } from "../usage/cost.js";

import { conformToSchema, missingStrictObjectClosures, unsupportedStrictKeywords } from "./schema.js";

export interface SubmitToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /**
   * Default true. A schema too large for strict mode ("The compiled grammar is
   * too large") goes out non-strict; the loop then conforms every submission
   * to the schema in code and sends shape errors back like any other check.
   */
  strict?: boolean;
}

export interface AgentLoopOptions {
  directClient?: { db: SupabaseClient; id: string };
  apiKey: string;
  /** Per-request timeout. Defaults to ten minutes if a caller omits it. */
  timeoutMs?: number;
  /**
   * Wall-clock moment (epoch ms) this job must be finished by. Distinct from
   * timeoutMs, which bounds one HTTP request: with retries and a multi-turn
   * loop, a job could otherwise run for turns x retries x timeoutMs.
   */
  deadlineAt?: number;
  model: string;
  system: string;
  /** Text, or content blocks when the request carries images. */
  prompt: string | Anthropic.Messages.ContentBlockParam[];
  submitTool: SubmitToolSpec;
  enableWebSearch: boolean;
  maxTurns?: number;
  maxSearches?: number;
  onProgress?: (note: string) => void;
  /**
   * Checks a submission the schema cannot express (counts, word limits,
   * cross-field rules). Returning a message sends it back to the model as a
   * failed tool call in the same conversation, so it fixes the payload with
   * full context instead of the whole job being retried from scratch.
   */
  validate?: (submitted: Record<string, unknown>) => string | null;
  /** How many times a submission may be sent back before the last one is returned as-is. Default 2. */
  maxValidationRounds?: number;
  /**
   * Reasoning effort. Omitted means the model's default, which is not the same
   * everywhere: Claude Opus 5.5 defaults to medium where Claude Opus 5 used high.
   */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
}

export interface AgentLoopResult {
  submitted: Record<string, unknown>;
  usage: TokenUsage & { costUsd: number };
  turns: number;
}

/** Thrown for anything the caller may want to classify as retryable. */
export class ProviderError extends Error {
  readonly retryable: boolean;
  readonly usage: (TokenUsage & { costUsd: number }) | null;

  constructor(message: string, retryable: boolean, usage: (TokenUsage & { costUsd: number }) | null = null) {
    super(message);
    this.name = "ProviderError";
    this.retryable = retryable;
    this.usage = usage;
  }
}

function classify(error: unknown): { message: string; retryable: boolean } {
  if (error instanceof Anthropic.APIError) {
    const status = error.status ?? 0;
    // 4xx other than 429 means we sent something wrong — retrying sends
    // exactly the same thing, so it will fail identically.
    const retryable = status === 429 || status >= 500 || status === 408;
    return { message: `Anthropic ${status}: ${error.message}`, retryable };
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return { message: `Connection error: ${error.message}`, retryable: true };
  }
  // An abort here is this runtime's own deadline firing, not the provider
  // failing. Saying so stops it reading as an Anthropic outage in the logs.
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return { message: "The model call was cut off by the job's deadline.", retryable: true };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { message, retryable: /timeout|timed out|econnreset|socket|abort/i.test(message) };
}

type Blocks = Anthropic.Messages.ContentBlockParam[];

/**
 * The API rejects a history in which a client tool_use is never answered,
 * which happens when a turn ends on pause_turn or max_tokens mid-call.
 * Server tools (web_search) carry their own results in the same message
 * and must be left alone.
 */
function answerDanglingToolUses(messages: Anthropic.Messages.MessageParam[]): void {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant" || typeof last.content === "string") return;

  const unanswered = (last.content as Blocks)
    .filter((block): block is Anthropic.Messages.ToolUseBlockParam => block.type === "tool_use")
    .map((block) => block.id);
  if (unanswered.length === 0) return;

  messages.push({
    role: "user",
    content: unanswered.map((id) => ({
      type: "tool_result" as const,
      tool_use_id: id,
      content: "This call did not complete because the previous turn ended early. Continue without it.",
      is_error: true,
    })),
  });
}

export async function runAgentLoop(options: AgentLoopOptions): Promise<AgentLoopResult> {
  const {
    apiKey,
    model,
    system,
    prompt,
    submitTool,
    enableWebSearch,
    maxTurns = 12,
    maxSearches = 12,
    onProgress,
    deadlineAt,
  } = options;

  // Without a timeout the SDK waits indefinitely, and a stalled stream then
  // hangs the whole job: the lease keeps being renewed by a live process, so
  // the expiry that is supposed to recover a wedged job never fires. This is
  // the bound that makes the call eventually fail instead.
  const timeoutMs = options.timeoutMs ?? 600_000;
  const budget = hardBudget.getStore();
  const client = new Anthropic({ apiKey, maxRetries: budget ? 0 : 2, timeout: timeoutMs,
    ...(budget ? { baseURL: "https://api.anthropic.com", fetchOptions: { redirect: "error" as const } } : {}),
  });

  // Checked before the request, because the API's refusal names a keyword and
  // not the agent that carries it — and because retrying sends exactly the
  // same schema. Failing here says which agent, which property, and what to do.
  const strict = submitTool.strict !== false;
  const unsupported = strict ? unsupportedStrictKeywords(submitTool.inputSchema) : [];
  if (unsupported.length > 0) {
    throw new ProviderError(
      `The ${submitTool.name} schema uses ${unsupported.join(", ")}, which the API rejects for strict tools. Enforce the constraint in code after the model answers instead.`,
      false,
    );
  }
  const openObjects = strict ? missingStrictObjectClosures(submitTool.inputSchema) : [];
  if (openObjects.length > 0) {
    throw new ProviderError(
      `The ${submitTool.name} strict schema needs additionalProperties: false at ${openObjects.join(", ")}.`,
      false,
    );
  }

  const tools: Anthropic.Messages.ToolUnion[] = [
    {
      name: submitTool.name,
      description: submitTool.description,
      input_schema: submitTool.inputSchema as Anthropic.Messages.Tool.InputSchema,
      // Guarantees the arguments validate against the schema, so the
      // persistence layer never has to defend against a malformed payload.
      // A non-strict tool gets the same guarantee from conformToSchema below.
      strict,
    } as Anthropic.Messages.ToolUnion,
  ];

  if (enableWebSearch) {
    tools.unshift({
      type: "web_search_20260209",
      name: "web_search",
      max_uses: maxSearches,
    } as unknown as Anthropic.Messages.ToolUnion);
  }

  const messages: Anthropic.Messages.MessageParam[] = [{ role: "user", content: prompt }];
  const totals: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches: 0,
  };

  const usageWithCost = () => ({ ...totals, costUsd: estimateCostUsd(model, totals) });
  const startedAt = Date.now();
  let validationRounds = 0;

  for (let turn = 1; turn <= maxTurns; turn += 1) {
    // Checked before starting a turn, not after: the point is not to begin
    // work that cannot finish inside the job's remaining life.
    if (deadlineAt !== undefined && Date.now() >= deadlineAt) {
      throw new ProviderError(
        `The job ran past its ${Math.round((deadlineAt - startedAt) / 1000)}s deadline after ${turn - 1} ` +
          `${turn - 1 === 1 ? "turn" : "turns"} without reaching an answer.`,
        // Retryable: a deadline says this attempt took too long, not that the
        // work is impossible. A genuinely stuck job exhausts its attempts.
        true,
        usageWithCost(),
      );
    }

    if (options.directClient) await requireDirectModelAccess(options.directClient.db, options.directClient.id);
    const reservedTurn = await budget?.beforeCall(model, enableWebSearch ? maxSearches : 0);
    let response: Anthropic.Messages.Message;
    try {
      // A hard bound on this request, including the SDK's own retries: an
      // abort is not retried, where a `timeout` option is. Without this the
      // last request of a job can start just inside the deadline and then run
      // for three more timeouts beyond it.
      const remaining =
        deadlineAt === undefined ? timeoutMs : Math.max(1_000, deadlineAt - Date.now());
      const stream = client.messages.stream(
        {
          model,
          max_tokens: OUTPUT_TOKEN_LIMIT,
          ...(budget ? { service_tier: "standard_only" as const, inference_geo: "global" } : {}),
          system,
          messages,
          tools,
          // Adaptive is the only thinking mode on Opus 5; budget_tokens is
          // rejected. Effort defaults to high.
          thinking: { type: "adaptive" },
          ...(options.effort ? { output_config: { effort: options.effort } } : {}),
        },
        { signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)) },
      );
      response = await stream.finalMessage();
    } catch (error) {
      const { message, retryable } = classify(error);
      throw new ProviderError(message, retryable, usageWithCost());
    }

    if (budget && reservedTurn !== undefined) {
      await budget.settle(reservedTurn, strictUsageUsd(model, response.usage, enableWebSearch));
    }
    totals.inputTokens += response.usage.input_tokens ?? 0;
    totals.outputTokens += response.usage.output_tokens ?? 0;
    totals.cacheReadTokens = (totals.cacheReadTokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);
    totals.cacheWriteTokens = (totals.cacheWriteTokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
    const searches = (response.usage as { server_tool_use?: { web_search_requests?: number } })
      .server_tool_use?.web_search_requests;
    if (typeof searches === "number") totals.webSearches = (totals.webSearches ?? 0) + searches;

    logger.info("anthropic_turn", {
      turn,
      stopReason: response.stop_reason,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    });

    // A policy decline is not something a retry fixes.
    if (response.stop_reason === "refusal") {
      throw new ProviderError(
        `Model declined the request (${response.stop_details?.category ?? "unspecified"}).`,
        false,
        usageWithCost(),
      );
    }

    const submitCall = response.content.find(
      (block): block is Anthropic.Messages.ToolUseBlock =>
        block.type === "tool_use" && block.name === submitTool.name,
    );
    if (submitCall) {
      let submitted = submitCall.input as Record<string, unknown>;
      let shapeProblems: string[] = [];
      if (!strict) {
        const conformed = conformToSchema(submitTool.inputSchema, submitted);
        submitted = conformed.value as Record<string, unknown>;
        shapeProblems = conformed.problems;
      }
      const checked = options.validate?.(submitted) ?? null;
      const rejection = [shapeProblems.length ? shapeProblems.slice(0, 12).map((p) => `- ${p}`).join("\n") : null, checked]
        .filter(Boolean).join("\n") || null;
      // The caller re-checks whatever comes back, so returning a submission
      // that still fails after the last round is safe: it is refused there.
      if (!rejection || validationRounds >= (options.maxValidationRounds ?? 2)) {
        return { submitted, usage: usageWithCost(), turns: turn };
      }
      validationRounds += 1;
      onProgress?.(`Submission sent back for fixes (round ${validationRounds}).`);
      messages.push({ role: "assistant", content: response.content as Blocks });
      messages.push({
        role: "user",
        content: response.content
          .filter((block): block is Anthropic.Messages.ToolUseBlock => block.type === "tool_use")
          .map((block) => ({
            type: "tool_result" as const,
            tool_use_id: block.id,
            is_error: true,
            content:
              block.id === submitCall.id
                ? `Not accepted. Fix every point below and call ${submitTool.name} again with the complete payload:\n${rejection}`
                : "Not run.",
          })),
      });
      continue;
    }

    messages.push({ role: "assistant", content: response.content as Blocks });

    if (response.stop_reason === "pause_turn") {
      // Server tool work paused mid-flight; resend to resume it.
      onProgress?.(`Research paused and resumed (turn ${turn}).`);
      continue;
    }

    if (response.stop_reason === "end_turn") {
      // It stopped without submitting. Nudge once rather than looping in
      // silence — this is usually the model finishing research and needing
      // to be told to produce the payload.
      answerDanglingToolUses(messages);
      messages.push({
        role: "user",
        content: `You have not yet called ${submitTool.name}. Do that now with your final structured output, using only what you actually found.`,
      });
      continue;
    }

    if (response.stop_reason === "max_tokens") {
      answerDanglingToolUses(messages);
      messages.push({
        role: "user",
        content: `That response hit the length limit. Call ${submitTool.name} now with a more concise version — shorten wording, do not drop sections.`,
      });
      continue;
    }

    answerDanglingToolUses(messages);
  }

  throw new ProviderError(
    `Agent did not call ${submitTool.name} within ${maxTurns} turns.`,
    true,
    usageWithCost(),
  );
}
