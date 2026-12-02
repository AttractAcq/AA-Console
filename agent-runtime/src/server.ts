import { handleFileReviewedText } from "./proof-rights/file-reviewed-text.js";
import { handlePublicProof } from "./proof-capture/public-route.js";
import { handleProofCaptureAdmin } from "./proof-capture/admin-route.js";
import { handleCampaignActionRequest } from "./campaigns/actions/request-route.js";
import { handleLeadMagnetAttestation } from "./lead-magnets/attest-route.js";
import { handleProofMediaRightsRequest } from "./proof-rights/request-media-route.js";
import { handleCreativeAssetAttestation } from "./creative/attest-asset-route.js";
import { handleMotionRenderAttestation } from "./creative/attest-motion-route.js";
import { handlePublicLead } from "./lead-capture/public-route.js";
import { handlePublicBooking, isBookingRequest } from "./booking/public-route.js";
import { handleMetaWebhook, isMetaWebhookRequest } from "./dm/webhook.js";
import { startProofCoordinator } from "./proof-capture/coordinator.js";
// Process entry point: a small health/status HTTP surface plus
// config.concurrency worker loops in the same process. One process, not a
// server/worker pair — there is no cross-process coordination this runtime
// needs, and one process is simpler to deploy and health-check.
//
// AGENT_RUNTIME_ENABLED=false is the rollback switch: the health server
// still starts, so the platform health check keeps passing, but no worker
// loops run and the process is inert.

import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { handleMcpBrief } from "./mcp/brief-route.js";
import { handleMcpOrchestration } from "./mcp/orchestration-route.js";
import { handleMcpCampaign } from "./mcp/campaign-route.js";
import { handleMcpConversion } from "./mcp/conversion-route.js";
import { handleMcpDelivery } from "./mcp/delivery-route.js";
import { handleMcpContent } from "./mcp/content-route.js";
import { handleMcpAdmin } from "./mcp/admin-route.js";
import { handleMcpEngineering } from "./mcp/engineering-route.js";
import { handleMcpSecurity } from "./mcp/security-route.js";
import { handleMcpPipeline } from "./mcp/pipeline-route.js";
import { handleMcpSalesAgents } from "./mcp/sales-agents-route.js";
import { handleMcpProof } from "./mcp/proof-route.js";
import { handleMcpEconomics } from "./mcp/economics-route.js";
import { handleMcpAttribution } from "./mcp/attribution-route.js";
import { handleMcpBrand } from "./mcp/brand-route.js";
import { handleMcpSites } from "./mcp/sites-mcp-route.js";
import { handleMcpAuth } from "./mcp/auth-route.js";
import { handleMcpGatewayApproval } from "./mcp/gateway-approval-route.js";
import {
  handlePublicSales,
  isPublicSalesRequest,
} from "./public/sales-route.js";
import { loadConfig } from "./config.js";
import { serviceClient } from "./db.js";
import { startWorker, type WorkerHandle } from "./worker.js";
import { startHeartbeat } from "./heartbeat.js";
import { startWorkflowReconciler } from "./v5/reconcile.js";
import { laneAgentKeys, registeredAgentKeys } from "./orchestration/dispatch.js";
import { handleMasterChat } from "./master/route.js";
import { handleBriefDraft } from "./briefs/draft-route.js";
import { handleCampaignDraft } from "./campaigns/draft-route.js";
import { handlePillarDraft } from "./pillars/draft-route.js";
import { handleContextDraft } from "./context/draft-route.js";
import { handleRecruitmentDraft } from "./recruitment/draft-route.js";
import { handleGitHubStatus } from "./github/status-route.js";
import { handleSystemReadiness } from "./readiness/route.js";
import { handleSchemaParity } from "./readiness/schema-parity-route.js";
import { currentReleaseProbe } from "./readiness/release-probe.js";
import { handleSitesRoute } from "./github/sites-route.js";
import { logger } from "./logging/logger.js";
import { handleInvitationRequest, handleInvitationSend, handleInvitationAccept, handleInvitationList, handleInvitationInspect } from "./invitations/routes.js";
import { authenticatePublicIngress, IngressRefusal, isSignedPublicPath } from "./public/ingress-auth.js";

const config = loadConfig();
const sb = serviceClient(config);

logger.info("agent_runtime_starting", {
  enabled: config.enabled,
  concurrency: config.concurrency,
  heavyConcurrency: config.heavyConcurrency,
  model: config.model,
  leaseSeconds: config.leaseSeconds,
  agents: registeredAgentKeys(),
  workflowEnabled: config.workflowEnabled,
  pid: process.pid,
});

// Video renders get their own lane so they never take the general workers.
// A build without the local video worker has no heavy agents, so no lane.
const heavyWorkers = laneAgentKeys("heavy").length > 0 ? config.heavyConcurrency : 0;
const heartbeat = startHeartbeat(sb, config, config.enabled ? config.concurrency + heavyWorkers : 0);
config.campaignActionWorkerId = heartbeat.workerId;
const workers: WorkerHandle[] = [];
if (config.enabled) {
  for (let i = 0; i < config.concurrency; i += 1) {
    workers.push(startWorker(sb, config, i));
  }
  for (let i = 0; i < heavyWorkers; i += 1) {
    workers.push(startWorker(sb, config, i, "heavy"));
  }
} else {
  logger.warn("agent_runtime_disabled", {
    reason: "AGENT_RUNTIME_ENABLED is not true; no worker loops started.",
  });
}

const proofCoordinator = config.enabled
  ? startProofCoordinator(sb, config)
  : null;
const workflows =
  config.enabled && config.workflowEnabled
    ? startWorkflowReconciler(sb, config)
    : null;

const server = http.createServer((req, res) => {
  if (config.publicIngressRequired && isSignedPublicPath(req.url)) {
    void authenticatePublicIngress(req, config.publicIngressSecret!, async (nonceHash, issuedAt) => {
      const { data, error } = await sb.rpc("claim_public_ingress_nonce_v1", {
        p_nonce_hash: nonceHash, p_issued_at: issuedAt,
      } as never);
      if (error) throw error;
      return data === true;
    }).then(
      (signed) => dispatchRequest(signed, res),
      (error: unknown) => {
        const status = error instanceof IngressRefusal ? error.status : 503;
        logger.warn("public_ingress_refused", {
          reason: error instanceof IngressRefusal ? error.message : "verification_error",
        });
        if (!res.headersSent) {
          res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store",
            "Connection": "close" });
          res.end(JSON.stringify({ error: "Request unavailable" }));
        }
      },
    );
    return;
  }
  dispatchRequest(req, res);
});

function dispatchRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
  const json = (status: number, body: unknown): void => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };

  if (req.url === "/internal/mcp/content/generate-brief") {
    void handleMcpBrief(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (
    req.url === "/internal/mcp/attribution/get-revenue-attribution" ||
    req.url?.startsWith("/internal/mcp/economics/")
  ) {
    void handleMcpEconomics(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (
    req.url === "/internal/mcp/attribution/get-conversion-funnel" ||
    req.url === "/internal/mcp/attribution/get-content-performance"
  ) {
    void handleMcpAttribution(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url === "/internal/mcp/brand/get-profile") {
    void handleMcpBrand(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (
    req.url === "/internal/mcp/sites/provision" ||
    req.url === "/internal/mcp/sites/publish-page"
  ) {
    void handleMcpSites(req, res, sb, config.mcpServiceSecret, config);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/conversion/")) {
    void handleMcpConversion(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/campaign/")) {
    void handleMcpCampaign(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (/^\/internal\/mcp\/(workflow|attribution)\//.test(req.url ?? "")) {
    void handleMcpOrchestration(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/delivery/")) {
    void handleMcpDelivery(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/content/")) {
    void handleMcpContent(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/admin/")) {
    void handleMcpAdmin(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/engineering/")) {
    void handleMcpEngineering(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/security/")) {
    void handleMcpSecurity(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/pipeline/")) {
    void handleMcpPipeline(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/sales-agents/")) {
    void handleMcpSalesAgents(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/proof/")) {
    void handleMcpProof(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/auth/")) {
    void handleMcpAuth(req, res, sb, config.mcpServiceSecret);
    return;
  }
  if (req.url?.startsWith("/internal/mcp/gateway-approval/")) {
    void handleMcpGatewayApproval(req, res, sb, config.mcpServiceSecret,
      config.githubSitesOrg);
    return;
  }

  if (req.url?.startsWith("/public/proof")) {
    void handlePublicProof(req, res, sb, config);
    return;
  }
  // The only way into this system for somebody who is not signed in. Handled
  // before the console CORS block, like the other public surfaces: a form on
  // a client's own site is not one of our listed origins.
  if (req.url?.startsWith("/public/lead")) {
    void handlePublicLead(req, res, sb, config);
    return;
  }
  // Meta pushing an inbound message. Unauthenticated by nature, verified by
  // signature, and handled before the console CORS block.
  if (isMetaWebhookRequest(req.url)) {
    void handleMetaWebhook(req, res, sb, config);
    return;
  }
  // A prospect taking a slot in a client's week. Public for the same reason
  // the lead form is: it lives on the client's own site.
  if (isBookingRequest(req.url)) {
    void handlePublicBooking(req, res, sb, config);
    return;
  }
  if (req.url === "/internal/proof-capture/event") {
    void handleProofCaptureAdmin(req, res, sb, config);
    return;
  }

  // The public sales widget. Handled before the console CORS block because its
  // allowed origin comes from the deployment record, not from a static env
  // allowlist — a static list cannot express one origin per client site.
  if (isPublicSalesRequest(req.url)) {
    void handlePublicSales(req, res, sb, config);
    return;
  }

  // The Master AI is browser-called, so it needs CORS. Only listed origins
  // get the header at all — an unlisted origin is refused by the browser
  // before the request is even attempted.
  const origin = req.headers.origin;
  if (origin && config.allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    // GET is here for /admin/github/status. A GET carrying Authorization
    // is preflighted, and the browser refuses it unless the method is listed.
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === "/admin/proof-capture") {
    void handleProofCaptureAdmin(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/invitations/request") {
    void handleInvitationRequest(req, res, sb, config);
    return;
  }
  if (req.url === "/admin/invitations/send") {
    void handleInvitationSend(req, res, sb, config);
    return;
  }
  if (req.url === "/admin/invitations/accept") {
    void handleInvitationAccept(req, res, sb);
    return;
  }
  if (req.url === "/admin/invitations/list") {
    void handleInvitationList(req, res, sb);
    return;
  }
  if (req.url === "/admin/invitations/inspect") {
    void handleInvitationInspect(req, res, sb);
    return;
  }

  if (req.url === "/admin/github/status") {
    void handleGitHubStatus(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/system-readiness") {
    void handleSystemReadiness(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/schema-parity") {
    void handleSchemaParity(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/briefs/draft") {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    void handleBriefDraft(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/business-context/draft") {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    void handleContextDraft(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/campaigns/draft") {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    void handleCampaignDraft(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/pillars/draft") {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    void handlePillarDraft(req, res, sb, config);
    return;
  }

  if (req.url === "/admin/recruitment/draft") {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    void handleRecruitmentDraft(req, res, sb, config);
    return;
  }

  if (
    req.url === "/admin/sites/provision" ||
    req.url === "/admin/sites/publish" ||
    req.url === "/admin/sites/request-page-approval" ||
    req.url === "/admin/sites/recheck-page-capture"
  ) {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    const action = req.url.endsWith("provision")
      ? "provision"
      : req.url.endsWith("request-page-approval")
        ? "request-page-approval"
        : req.url.endsWith("recheck-page-capture")
          ? "recheck-page-capture"
        : "publish";
    void handleSitesRoute(req, res, sb, config, action);
    return;
  }

  // Asking for the decision migration 230's executor waits on. Creates a
  // pending request and nothing else; approving it is still a person in the
  // Approval Inbox, and performing it is still the sweep.
  if (req.url === "/admin/campaign-actions/request") {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    void handleCampaignActionRequest(req, res, sb);
    return;
  }
  if (req.url === "/admin/lead-magnets/attest") {
    void handleLeadMagnetAttestation(req, res, sb);
    return;
  }
  if (req.url === "/admin/proof/file-reviewed-text") {
    void handleFileReviewedText(req, res, sb);
    return;
  }
  if (req.url === "/admin/proof-rights/request-media") {
    void handleProofMediaRightsRequest(req, res, sb);
    return;
  }
  if (req.url === "/admin/creative/attest-asset") {
    void handleCreativeAssetAttestation(req, res, sb);
    return;
  }
  if (req.url === "/admin/motion/attest-render") {
    void handleMotionRenderAttestation(req, res, sb);
    return;
  }

  if (req.url === "/master/chat") {
    if (req.method !== "POST") {
      json(405, { ok: false, error: "POST only" });
      return;
    }
    void handleMasterChat(req, res, sb, config);
    return;
  }

  if (req.url === "/health") {
    // Deliberately unauthenticated and free of secrets — the platform
    // health check hits this.
    json(200, {
      ok: true,
      enabled: config.enabled,
      workers: workers.length,
      workflowEnabled: Boolean(workflows),
      pid: process.pid,
    });
    return;
  }

  if (req.url === "/release/identities") {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") {
      json(405, { observationsComplete: false, reason: "method_not_allowed" });
      return;
    }
    void currentReleaseProbe(sb, config).then(
      (probe) => json(probe.observationsComplete ? 200 : 503, probe),
      () => json(503, { observationsComplete: false, reason: "release_probe_unavailable" }),
    );
    return;
  }

  if (req.url === "/status") {
    const supplied = req.headers["x-runtime-secret"];
    const expected = config.sharedSecret;
    const suppliedBytes = typeof supplied === "string" ? Buffer.from(supplied) : null;
    const expectedBytes = expected ? Buffer.from(expected) : null;
    if (!suppliedBytes || !expectedBytes || suppliedBytes.length !== expectedBytes.length
      || !timingSafeEqual(suppliedBytes, expectedBytes)) {
      json(401, { ok: false, error: "unauthorized" });
      return;
    }
    json(200, {
      ok: true,
      enabled: config.enabled,
      concurrency: config.concurrency,
      heavyConcurrency: heavyWorkers,
      leaseSeconds: config.leaseSeconds,
      model: config.model,
      agents: registeredAgentKeys(),
      workflowEnabled: Boolean(workflows),
    });
    return;
  }

  json(404, { ok: false, error: "not found" });
}

server.listen(config.healthPort, "0.0.0.0", () => {
  logger.info("health_server_listening", { port: config.healthPort });
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("agent_runtime_stopping", { signal });

  heartbeat.stop();
  await workflows?.stop();
  await proofCoordinator?.stop();
  server.close();
  // Let in-flight jobs finish their current iteration rather than killing
  // them; anything still running will have its lease expire and be
  // reclaimed by the next worker.
  await Promise.all(workers.map((worker) => worker.stop()));

  logger.info("agent_runtime_stopped", {});
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
