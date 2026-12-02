// Environment configuration. Fails closed: a missing required variable
// throws at startup rather than surfacing as undefined behaviour later.
// Never logs a secret value, only whether one is present.
import { parseTrustedProxies, type TrustedProxies } from "./public/client-ip.js";

export interface RuntimeConfig {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  anthropicApiKey: string;
  /** Per-agent override, e.g. ANTHROPIC_API_KEY_COMPETITOR. Falls back to the shared key. */
  anthropicApiKeyByAgent: Record<string, string>;
  model: string;
  enabled: boolean;
  /** Starts the v5 outcome reconciler after its schema is installed. */
  workflowEnabled: boolean;
  concurrency: number;
  leaseSeconds: number;
  emptyQueueBackoffMs: number;
  /** Per-request timeout for a model call. Without one, a stalled stream hangs forever. */
  providerTimeoutMs: number;
  /** How long a job may hold its lease before renewal stops and it becomes reclaimable. */
  maxJobSeconds: number;
  healthPort: number;
  /** Required in an X-Runtime-Secret header on /status. */
  sharedSecret: string | null;
  /** Salt for hashing public-widget caller IPs. A leaked hash must be useless against an IP list. */
  publicIpSalt: string;
  trustedProxies: TrustedProxies;
  /** Only the isolated public ingress service may sign anonymous requests. */
  publicIngressSecret: string | null;
  publicIngressRequired: boolean;
  /** GitHub App identity. The private key never leaves this process. */
  githubAppId: string | null;
  githubAppPrivateKey: string | null;
  githubInstallationId: string | null;
  /** The organisation client site repositories are created in. */
  githubSitesOrg: string;
  /**
   * Canonical public runtime host, written into every site's shell.
   *
   * Never the implementation host: a page published today must keep working
   * when the runtime moves to its own service.
   */
  publicRuntimeBase: string;
  /** Dedicated MCP gateway credential. Missing disables the MCP endpoint. */
  mcpServiceSecret?: string | null;
  /** HTTPS origin of the gateway's service-authenticated readiness probe. */
  gatewayUrl: string | null;
  /** Fine-grained Supabase PAT: Database Read on the two parity project refs. */
  schemaParityReadToken: string | null;
  schemaParityProductionRef: string | null;
  schemaParityStagingRef: string | null;
  /** Exact code-rendered video Lambda deployment. Missing values hold its paused worker. */
  remotionAwsRegion: string | null;
  remotionFunctionName: string | null;
  remotionServeUrl: string | null;
  /** Ceiling on Master AI spend across every conversation in one UTC day. */
  masterAiDailyLimitUsd: number;
  /** Ceiling on Master AI spend within a single conversation, all time. */
  masterAiConversationLimitUsd: number;
  /** Origins allowed to call /master/chat from a browser. */
  allowedOrigins: string[];

  /** Image rendering. Absent means the AI build route reports itself unavailable. */
  /**
   * Whether this runtime may post to clients' own accounts. Off unless set,
   * and the second of two switches: client_engine_settings.publishing_enabled
   * is the first. Both, or nothing goes out.
   */
  publishEnabled: boolean;
  /**
   * Whether this runtime may place cleared proof at external destinations.
   * Off unless set, and the first of four switches: the client flag, the
   * per-destination flag and the human placement decision are the others.
   */
  proofPublishEnabled: boolean;
  /** Separate release for Google review replies; off unless explicitly enabled. */
  googleReviewReplyEnabled: boolean;
  /** Separate release for exact Google profile field writes; off by default. */
  googleProfileFieldWriteEnabled: boolean;
  /** Read-only Google Ads reporting. Missing token keeps the reader unavailable. */
  googleAdsDeveloperToken?: string | null;
  /** Manager account only when the OAuth user accesses clients through one. */
  googleAdsLoginCustomerId?: string | null;
  /** Separate release for exact Facebook Page field writes; off by default. */
  metaProfileFieldWriteEnabled: boolean;
  /**
   * Whether this runtime may perform campaign actions a person has approved.
   * Off unless set, and the first of four: the client flag,
   * campaign_action_executors.supported and the approval itself follow.
   */
  campaignActionsEnabled: boolean;
  /** A second, explicit release for the atomic owned claim path. Off by default. */
  campaignActionOwnedClaimEnabled: boolean;
  /** Assigned by this process's heartbeat, never read from an environment variable. */
  campaignActionWorkerId?: string;
  /**
   * Whether this runtime may send approved lead magnets. Off unless set, and
   * the first of four: the client flag, the capture endpoint and the human
   * approval of the file and its route are the others.
   */
  leadMagnetDeliveryEnabled: boolean;
  openaiApiKey: string | null;
  /** Fixed narrator for the code-rendered video route; both are optional until release. */
  elevenLabsApiKey?: string | null;
  elevenLabsVoiceId?: string | null;
  /** Optional instrumental generation; false until a governed provider release. */
  elevenLabsMusicEnabled?: boolean;
  imageModel: string;
  /** Reel keyframes can use a precision-first model without changing static creative. */
  reelImageModel: string;
  /** Which provider writes the creative concept. */
  conceptProvider: "openai" | "anthropic";
  conceptModel: string;
  /**
   * The model that writes and reviews video storyboards. Storyboards decide
   * the whole video, so this defaults to Claude Opus 5.5 independently of
   * AGENT_RUNTIME_MODEL.
   */
  videoStoryboardModel?: string;
  /**
   * The Meta app secret, used only to verify the messaging webhook's
   * signature. Absent means the webhook refuses every delivery rather than
   * processing unverifiable events.
   */
  metaAppSecret: string | null;
  /** Nonsecret app identity required by publication token preflight. */
  metaAppId: string | null;
  /** The token Meta echoes during the webhook subscription handshake. */
  metaWebhookVerifyToken: string | null;
  /**
   * Whether this runtime may send governed messages to individual leads.
   * Off means the courier claims nothing and says so, rather than pretending.
   */
  outboundMessagingEnabled: boolean;
  /** Transactional email. Absent means a brief is still assigned, just not emailed. */
  resendApiKey: string | null;
  resendFrom: string;
  /** Where an emailed brief links back to. */
  consoleUrl: string;
  /** Exact sender configured in Supabase Auth SMTP; absent disables invitation requests. */
  authInviteSenderEmail: string | null;
}

// The one origin this system is served from. Both the CORS allow-list and
// the links in outbound email fall back to it, so a deployment that sets
// neither still points at the real console rather than at a developer's
// laptop. Override either with its own variable for a different environment.
const CONSOLE_ORIGIN = "https://console.attractacq.com";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function optionalEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function productionSecret(name: string): string {
  const value = requireEnv(name);
  // The deployment contract is 32+ random bytes encoded as hex/base64url.
  // This catches placeholders and short shared passwords before serving traffic.
  const hex = /^[a-f0-9]{64,}$/i.test(value) && value.length % 2 === 0;
  const b64 = /^[A-Za-z0-9_-]{43,}$/.test(value)
    && Buffer.from(value, "base64url").length >= 32
    && Buffer.from(value, "base64url").toString("base64url") === value;
  if ((!hex && !b64) || new Set(value).size < 12) {
    throw new Error(`${name} must be a distinct random 32-byte-or-longer hex/base64url secret`);
  }
  return value;
}

function gatewayOrigin(): string | null {
  const raw = optionalEnv("AA_MCP_GATEWAY_URL");
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("AA_MCP_GATEWAY_URL must be an origin"); }
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)
    && process.env.NODE_ENV !== "production";
  if ((url.protocol !== "https:" && !local) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("AA_MCP_GATEWAY_URL must be an HTTPS origin");
  }
  return url.origin;
}

function intEnv(name: string, fallback: number): number {
  const raw = optionalEnv(name);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer, got: ${raw}`);
  }
  return parsed;
}

// Money, so not intEnv. Zero is allowed and means "stop the Master AI
// entirely" — a deliberate off switch, not a misconfiguration, which is why
// this rejects only negatives and nonsense.
function moneyEnv(name: string, fallback: number): number {
  const raw = optionalEnv(name);
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative number of dollars, got: ${raw}`);
  }
  return parsed;
}

// Deliberately a literal list rather than a query against the agents table:
// a misconfigured registry row must never change which environment
// variables this process is willing to read at startup.
const AGENT_KEY_ENV_SUFFIX: Record<string, string> = {
  icp: "ICP",
  competitor: "COMPETITOR",
  association: "ASSOCIATION",
  market: "MARKET",
  campaign_intel: "CAMPAIGN_INTEL",
  brand_strategy: "BRAND_STRATEGY",
  offer_strategy: "OFFER_STRATEGY",
  money_model: "MONEY_MODEL",
  ideation: "IDEATION",
  brief: "BRIEF",
  landing_page: "LANDING_PAGE",
};

function serverPort(): number {
  const raw = process.env.PORT;
  if (raw === undefined) return 8787;
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return Number(raw);
}

export function loadConfig(): RuntimeConfig {
  const anthropicApiKey = requireEnv("ANTHROPIC_API_KEY");
  const anthropicApiKeyByAgent: Record<string, string> = {};
  for (const [agentKey, suffix] of Object.entries(AGENT_KEY_ENV_SUFFIX)) {
    const override = optionalEnv(`ANTHROPIC_API_KEY_${suffix}`);
    if (override) anthropicApiKeyByAgent[agentKey] = override;
  }

  const leaseSeconds = intEnv("AGENT_RUNTIME_LEASE_SECONDS", 900);
  if (leaseSeconds < 30 || leaseSeconds > 3600) {
    // claim_agent_job rejects anything outside this range, so fail here
    // rather than on every claim attempt.
    throw new Error(`AGENT_RUNTIME_LEASE_SECONDS must be between 30 and 3600, got: ${leaseSeconds}`);
  }
  const production = process.env.NODE_ENV === "production";
  const sharedSecret = production
    ? productionSecret("AGENT_RUNTIME_SHARED_SECRET")
    : optionalEnv("AGENT_RUNTIME_SHARED_SECRET") ?? null;
  const publicIpSalt = production
    ? productionSecret("PUBLIC_SALES_IP_SALT")
    : optionalEnv("PUBLIC_SALES_IP_SALT") ?? "local-development-only-ip-salt";
  if (production && sharedSecret === publicIpSalt) {
    throw new Error("PUBLIC_SALES_IP_SALT and AGENT_RUNTIME_SHARED_SECRET must be distinct");
  }
  const ingressFlag = (optionalEnv("PUBLIC_INGRESS_HMAC_REQUIRED") ?? "false").toLowerCase();
  if (ingressFlag !== "true" && ingressFlag !== "false") {
    throw new Error("PUBLIC_INGRESS_HMAC_REQUIRED must be true or false");
  }
  const publicIngressRequired = ingressFlag === "true";
  const publicIngressSecret = production && optionalEnv("PUBLIC_INGRESS_HMAC_KEY")
    ? productionSecret("PUBLIC_INGRESS_HMAC_KEY")
    : optionalEnv("PUBLIC_INGRESS_HMAC_KEY") ?? null;
  const unrelatedSecrets = [sharedSecret, publicIpSalt, optionalEnv("AA_MCP_SERVICE_SECRET"),
    optionalEnv("SUPABASE_SERVICE_ROLE_KEY"), anthropicApiKey];
  if (publicIngressRequired && (!publicIngressSecret || unrelatedSecrets.includes(publicIngressSecret))) {
    throw new Error("PUBLIC_INGRESS_HMAC_KEY must be present and distinct from runtime secrets");
  }
  const trustedProxies = parseTrustedProxies(optionalEnv("PUBLIC_TRUSTED_PROXY_CIDRS"));
  if (production && trustedProxies.count > 0) {
    throw new Error("PUBLIC_TRUSTED_PROXY_CIDRS cannot establish Railway public-edge trust; leave it unset");
  }

  return {
    supabaseUrl: requireEnv("SUPABASE_URL"),
    supabaseServiceRoleKey: requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    anthropicApiKey,
    anthropicApiKeyByAgent,
    model: optionalEnv("AGENT_RUNTIME_MODEL") ?? "claude-opus-5",
    enabled: (optionalEnv("AGENT_RUNTIME_ENABLED") ?? "true").toLowerCase() === "true",
    workflowEnabled: (optionalEnv("V5_WORKFLOW_ENABLED") ?? "false").toLowerCase() === "true",
    concurrency: intEnv("AGENT_RUNTIME_CONCURRENCY", 2),
    leaseSeconds,
    emptyQueueBackoffMs: intEnv("AGENT_RUNTIME_EMPTY_QUEUE_BACKOFF_MS", 5000),
    // Generous against the slowest legitimate run — a web-search agent can
    // take minutes — but finite, which is the whole point.
    providerTimeoutMs: intEnv("AGENT_RUNTIME_PROVIDER_TIMEOUT_MS", 600_000),
    maxJobSeconds: intEnv("AGENT_RUNTIME_MAX_JOB_SECONDS", 1800),
    healthPort: serverPort(),
    sharedSecret,
    publicIpSalt,
    trustedProxies,
    publicIngressSecret,
    publicIngressRequired,
    githubAppId: optionalEnv("GITHUB_APP_ID") ?? null,
    githubAppPrivateKey: optionalEnv("GITHUB_APP_PRIVATE_KEY") ?? null,
    githubInstallationId: optionalEnv("GITHUB_APP_INSTALLATION_ID") ?? null,
    githubSitesOrg: optionalEnv("GITHUB_SITES_ORG") ?? "AttractAcq-Sites",
    publicRuntimeBase:
      (optionalEnv("PUBLIC_RUNTIME_BASE") ?? "https://runtime.attractacq.com").replace(/\/+$/, ""),
    mcpServiceSecret: optionalEnv("AA_MCP_SERVICE_SECRET") ?? null,
    gatewayUrl: gatewayOrigin(),
    schemaParityReadToken: optionalEnv("AA_SCHEMA_PARITY_READ_TOKEN") ?? null,
    schemaParityProductionRef: optionalEnv("AA_SCHEMA_PARITY_PRODUCTION_REF") ?? null,
    schemaParityStagingRef: optionalEnv("AA_SCHEMA_PARITY_STAGING_REF") ?? null,
    remotionAwsRegion: optionalEnv("REMOTION_AWS_REGION") ?? null,
    remotionFunctionName: optionalEnv("REMOTION_FUNCTION_NAME") ?? null,
    remotionServeUrl: optionalEnv("REMOTION_SERVE_URL") ?? null,
    // Calibrated against real use rather than guessed: 13 turns had cost
    // $1.15 in total, the dearest single turn $0.16, and the busiest day
    // $1.10. These sit far above that, so they never interrupt ordinary
    // work — they exist to stop a runaway, not to budget.
    masterAiDailyLimitUsd: moneyEnv("MASTER_AI_DAILY_LIMIT_USD", 20),
    masterAiConversationLimitUsd: moneyEnv("MASTER_AI_CONVERSATION_LIMIT_USD", 5),
    // The Master AI is called from the browser, so the origin list is a
    // real control rather than a formality.
    //
    // This used to default to http://localhost:5173, on the reasoning that a
    // deployment which forgot to set it should be unreachable from a hosted
    // front end. That was right while no hosted front end existed. Now there
    // is exactly one, and defaulting to localhost means the failure mode is
    // a console that silently cannot talk to its own runtime — while still
    // trusting an origin nobody serves from any more.
    allowedOrigins: (optionalEnv("MASTER_AI_ALLOWED_ORIGINS") ?? CONSOLE_ORIGIN)
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),

    // Both providers are optional at startup. A missing key is a feature
    // that reports itself unavailable, not a process that refuses to boot —
    // the rest of the runtime has no business failing because nobody has
    // connected an image renderer yet.
    // Deliberately off by default, and deliberately not `?? "true"` like
    // AGENT_RUNTIME_ENABLED. A runtime that is up is meant to run agents; a
    // runtime that is up is not meant to post on a client's behalf until
    // somebody has said it should.
    publishEnabled: (optionalEnv("PUBLISH_ENABLED") ?? "false").toLowerCase() === "true",
    // Three switches rather than one, because they are three different
    // promises: posting on a client's own feed, putting a customer's words on
    // somebody else's profile, and letting a machine act on an approved
    // campaign action. A client can reasonably have agreed to one and not
    // another, and one variable covering all three would make them one
    // decision.
    proofPublishEnabled: (optionalEnv("PROOF_PUBLISH_ENABLED") ?? "false").toLowerCase() === "true",
    googleReviewReplyEnabled:
      (optionalEnv("GOOGLE_REVIEW_REPLY_ENABLED") ?? "false").toLowerCase() === "true",
    googleProfileFieldWriteEnabled:
      (optionalEnv("GOOGLE_PROFILE_FIELD_WRITE_ENABLED") ?? "false").toLowerCase() === "true",
    googleAdsDeveloperToken: optionalEnv("GOOGLE_ADS_DEVELOPER_TOKEN") ?? null,
    googleAdsLoginCustomerId: optionalEnv("GOOGLE_ADS_LOGIN_CUSTOMER_ID") ?? null,
    metaProfileFieldWriteEnabled:
      (optionalEnv("META_PROFILE_FIELD_WRITE_ENABLED") ?? "false").toLowerCase() === "true",
    campaignActionsEnabled:
      (optionalEnv("CAMPAIGN_ACTIONS_ENABLED") ?? "false").toLowerCase() === "true",
    campaignActionOwnedClaimEnabled:
      (optionalEnv("CAMPAIGN_ACTION_OWNED_CLAIM_ENABLED") ?? "false").toLowerCase() === "true",
    leadMagnetDeliveryEnabled:
      (optionalEnv("LEAD_MAGNET_DELIVERY_ENABLED") ?? "false").toLowerCase() === "true",
    openaiApiKey: optionalEnv("OPENAI_API_KEY") ?? null,
    elevenLabsApiKey: optionalEnv("ELEVENLABS_API_KEY") ?? null,
    elevenLabsVoiceId: optionalEnv("ELEVENLABS_VOICE_ID") ?? null,
    elevenLabsMusicEnabled:
      (optionalEnv("ELEVENLABS_MUSIC_ENABLED") ?? "false").toLowerCase() === "true",
    // Not pinned in code: the correct id is a provider fact that changes
    // faster than this repo does, so a wrong one is a config edit.
    imageModel: optionalEnv("OPENAI_IMAGE_MODEL") ?? "gpt-image-2",
    reelImageModel: optionalEnv("OPENAI_REEL_IMAGE_MODEL") ?? "gpt-image-2.5-sunburst",
    // Explicit rather than inferred from the model name: reading the
    // provider out of a string is the kind of cleverness that breaks
    // silently the first time a model is named differently.
    conceptProvider:
      (optionalEnv("CREATIVE_CONCEPT_PROVIDER") ?? "openai").toLowerCase() === "anthropic"
        ? "anthropic"
        : "openai",
    conceptModel: optionalEnv("CREATIVE_CONCEPT_MODEL") ?? "gpt-5.6-sol",
    videoStoryboardModel: optionalEnv("VIDEO_STORYBOARD_MODEL") ?? "claude-opus-5-5",
    metaAppSecret: optionalEnv("META_APP_SECRET") ?? null,
    metaAppId: optionalEnv("META_APP_ID") ?? null,
    metaWebhookVerifyToken: optionalEnv("META_WEBHOOK_VERIFY_TOKEN") ?? null,
    outboundMessagingEnabled: optionalEnv("OUTBOUND_MESSAGING_ENABLED") === "true",
    resendApiKey: optionalEnv("RESEND_API_KEY") ?? null,
    resendFrom: optionalEnv("RESEND_FROM") ?? "AA Console <briefs@attractacq.com>",
    // A brief email reaches a real person. An unset CONSOLE_URL used to put
    // http://localhost:5173 in front of them, which is a dead link on every
    // machine but the one that sent it.
    consoleUrl: (optionalEnv("CONSOLE_URL") ?? CONSOLE_ORIGIN).replace(/\/+$/, ""),
    authInviteSenderEmail: optionalEnv("AUTH_INVITE_SENDER_EMAIL")?.toLowerCase() ?? null,
  };
}

/** Never pass the result of this to a log line or an HTTP response. */
export function anthropicKeyForAgent(config: RuntimeConfig, agentKey: string): string {
  return config.anthropicApiKeyByAgent[agentKey] ?? config.anthropicApiKey;
}
