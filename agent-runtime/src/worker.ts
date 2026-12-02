// The claim loop. One instance per concurrency slot, all in one process.
//
// Every iteration is independent and crash-safe: if the process dies
// mid-job the lease simply expires and claim_agent_job picks the job back
// up once lease_until passes. There is deliberately no reconciler — the
// lease IS the recovery mechanism.

import { AgentBudget, hardBudget, HardBudgetHold } from "./orchestration/hard-budget.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RuntimeConfig } from "./config.js";
import {
  appendEvent,
  claimNextJob,
  markJobCompleted,
  markJobFailed,
  markJobPaused,
  markJobRunning,
  renewJobLease,
  type AgentJobRow,
} from "./queue.js";
import { getAgent } from "./orchestration/registry.js";
import { dispatchJob, hasRunner, laneAgentKeys, type WorkerLane } from "./orchestration/dispatch.js";
import { maxJobSecondsForAgent } from "./orchestration/deadline.js";
import { failSlot, slotIdOf } from "./engine/slot.js";
import { logger } from "./logging/logger.js";

export interface WorkerHandle {
  stop: () => Promise<void>;
}

export function startWorker(
  sb: SupabaseClient,
  config: RuntimeConfig,
  workerIndex: number,
  lane: WorkerLane = "general",
): WorkerHandle {
  const leaseOwner = `agent-runtime:${process.pid}:${lane}-${workerIndex}:${crypto.randomUUID()}`;
  let stopped = false;

  async function loop(): Promise<void> {
    while (!stopped) {
      try {
        // Only claim what this build can actually run. claim_agent_job has
        // always accepted this filter; not passing it meant a worker would
        // claim an agent it had no runner for and burn the job's attempts
        // on NO_RUNTIME_IMPLEMENTATION. That makes registering an agent row
        // before its runner ships a destructive act, and during a rolling
        // deploy the old container would eat the new agent's jobs. Now such
        // a job simply waits for a build that knows how to run it.
        const job = await claimNextJob(sb, leaseOwner, config.leaseSeconds, laneAgentKeys(lane));
        if (!job) {
          await sleep(config.emptyQueueBackoffMs);
          continue;
        }
        await runOneJob(sb, config, job, leaseOwner);
      } catch (error) {
        logger.error("worker_loop_error", {
          workerIndex,
          error: error instanceof Error ? error.message : String(error),
        });
        await sleep(config.emptyQueueBackoffMs);
      }
    }
  }

  const running = loop();
  logger.info("worker_started", { workerIndex, lane, leaseOwner });

  return {
    stop: async () => {
      stopped = true;
      await running;
    },
  };
}

/**
 * One job, start to finish. Exported for its tests: the three outcomes —
 * completed, held, failed — differ in what they do to the slot, and that is
 * the part worth pinning.
 */
export async function runOneJob(
  sb: SupabaseClient,
  config: RuntimeConfig,
  job: AgentJobRow,
  leaseOwner: string,
): Promise<void> {
  logger.info("job_claimed", {
    jobId: job.id,
    agentKey: job.agent_key,
    clientId: job.client_id,
    attempt: job.attempts,
  });

  // Fail loudly rather than holding a job no code can run.
  if (!hasRunner(job.agent_key)) {
    const message = `No runtime implementation for agent "${job.agent_key}".`;
    await markJobFailed(sb, job.id, leaseOwner, job.attempts, job.max_attempts, false, message);
    await appendEvent(sb, job.id, message, "error", { failure_code: "NO_RUNTIME_IMPLEMENTATION" });
    logger.warn("job_no_runner", { jobId: job.id, agentKey: job.agent_key });
    return;
  }

  const agent = await getAgent(sb, job.agent_key);
  const budget = job.hard_budget_required ? new AgentBudget(sb, job, leaseOwner) : undefined;
  if (budget) {
    try {
      const model = await budget.prepare(config.model);
      if (model !== config.model) config = { ...config, model };
    } catch (error) {
      if (!(error instanceof HardBudgetHold)) throw error;
      await holdBudgetLease(sb, job, leaseOwner, error);
      return;
    }
  }
  await markJobRunning(sb, job.id, leaseOwner);
  await appendEvent(sb, job.id, `${agent.name} started.`, "info", { agent_key: job.agent_key });

  const renewal = startLeaseRenewal(sb, config, job.id, leaseOwner,
    job.agent_key);

  try {
    const run = () => dispatchJob(sb, config, agent, job);
    const result = budget
      ? await hardBudget.run(budget, run).finally(() => budget.finish())
      : await run();
    renewal.stop();

    if (result.ok) {
      await markJobCompleted(sb, job.id, leaseOwner, result.usage);
      await appendEvent(sb, job.id, `${agent.name} completed.`, "info", result.usage ?? {});
      logger.info("job_completed", { jobId: job.id, agentKey: job.agent_key, usage: result.usage });
    } else if (result.hold) {
      // Held rather than failed, and the slot is left exactly where it is.
      // The reason will pass without anybody acting on it, and the work has
      // to still be there when it does.
      const message = result.failureMessage ?? "Held.";
      await markJobPaused(sb, job.id, message);
      await appendEvent(sb, job.id, message, "warn", { held: true });
      logger.info("job_held", { jobId: job.id, agentKey: job.agent_key });
    } else {
      const message = result.failureMessage ?? "Unknown failure.";
      await markJobFailed(
        sb,
        job.id,
        leaseOwner,
        job.attempts,
        job.max_attempts,
        result.retryable,
        message,
        result.usage,
      );
      await appendEvent(sb, job.id, message, "error", { retryable: result.retryable });

      // Tell the slot, but only once the job is actually finished with. A
      // retryable failure that still has attempts left is going to be tried
      // again, and moving the slot to failed in the meantime would strand
      // it: the only way out of failed is back to planned, which would
      // restart work the queue was about to resume.
      const slotId = slotIdOf(job);
      if (slotId && (!result.retryable || job.attempts >= job.max_attempts)) {
        await failSlot(sb, slotId, message, { agentKey: job.agent_key, jobId: job.id });
      }

      logger.warn("job_failed", {
        jobId: job.id,
        agentKey: job.agent_key,
        retryable: result.retryable,
      });
    }
  } catch (error) {
    renewal.stop();
    if (error instanceof HardBudgetHold) {
      await holdBudgetLease(sb, job, leaseOwner, error);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    // An unexpected throw is retryable while attempts remain — the next
    // claim will pick it up rather than losing the work.
    const retryable = job.attempts < job.max_attempts;
    await markJobFailed(
      sb,
      job.id,
      leaseOwner,
      job.attempts,
      job.max_attempts,
      retryable,
      message,
    );
    await appendEvent(sb, job.id, message, "error", {
      failure_code: "RUNTIME_EXCEPTION",
      retryable,
    });
    logger.error("job_threw", { jobId: job.id, agentKey: job.agent_key, error: message });
  }
}

function startLeaseRenewal(
  sb: SupabaseClient,
  config: RuntimeConfig,
  jobId: string,
  leaseOwner: string,
  agentKey: string,
): { stop: () => void } {
  // A third of the lease gives two chances to renew before it lapses.
  const intervalMs = Math.max(10_000, Math.floor((config.leaseSeconds * 1000) / 3));
  const startedAt = Date.now();

  async function renew(): Promise<void> {
    // The lease is the recovery mechanism for a dead worker — but renewal by
    // a LIVE worker holding a stalled call defeats it, because the lease
    // never lapses and the job can never be reclaimed. So renewal is capped:
    // past this age the lease is allowed to expire and another worker takes
    // the job. The stale run cannot corrupt anything when it finally returns,
    // because every write asserts it still owns the lease.
    const ageSeconds = Math.round((Date.now() - startedAt) / 1000);
    const maxJobSeconds = maxJobSecondsForAgent(config, agentKey);
    if (ageSeconds > maxJobSeconds) {
      logger.error("job_lease_renewal_capped", {
        jobId,
        leaseOwner,
        ageSeconds,
        maxJobSeconds,
        reason: "job exceeded its maximum age; letting the lease lapse so it can be reclaimed",
      });
      clearInterval(interval);
      return;
    }

    try {
      const renewed = await renewJobLease(sb, jobId, leaseOwner, config.leaseSeconds);
      if (!renewed) {
        // Someone else owns this job now. Stop renewing; the run will fail
        // its next write on the count===1 assertion, which is correct.
        logger.warn("job_lease_lost", { jobId, leaseOwner });
        clearInterval(interval);
      }
    } catch (error) {
      logger.error("job_lease_renewal_failed", {
        jobId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const interval = setInterval(() => void renew(), intervalMs);
  interval.unref();
  return { stop: () => clearInterval(interval) };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Do not pause a newer claimant if a reservation response arrived after expiry.
async function holdBudgetLease(sb: SupabaseClient, job: AgentJobRow, owner: string, hold: HardBudgetHold) {
  const { error, count } = await sb.from("agent_jobs").update({
    status: "paused", error: hold.message, hard_budget_retry_usd: hold.requiredUsd ?? -1, lease_owner: null, lease_until: null,
    started_at: null, completed_at: null, terminal: false,
  }, { count: "exact" }).eq("id", job.id).eq("lease_owner", owner).eq("attempts", job.attempts)
    .in("status", ["claimed","running"]);
  if (error || count !== 1) throw new Error("Could not hold the current budget lease.");
  await appendEvent(sb, job.id, hold.message, "warn", { held: true });
}
