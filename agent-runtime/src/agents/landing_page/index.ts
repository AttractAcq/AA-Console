// Landing / offer page agent.
//
// The Build Page form has been enqueueing jobs for this agent with no
// runner behind them — a click produced a job that failed
// NO_RUNTIME_IMPLEMENTATION. This is that runner.
//
// Not a record agent: the output is one page, not a set of templated
// sections, so it writes back to the client_pages row the form created.
// Gated on offer_strategy — a page selling an offer nobody has defined is
// just copy.
//
// The model writes WORDS into a fixed section contract (acq/spec.ts) and code
// renders them with the house template (acq/render.ts). It used to return a
// whole HTML document and redesign the page on every run; see spec.ts for why
// that stopped.

import type { SupabaseClient } from "@supabase/supabase-js";
import { anthropicKeyForAgent, type RuntimeConfig } from "../../config.js";
import type { AgentRow } from "../../orchestration/registry.js";
import type { JobResult } from "../../orchestration/dispatch.js";
import type { AgentJobRow } from "../../queue.js";
import { appendEvent } from "../../queue.js";
import { ProviderError, runAgentLoop } from "../../tools/anthropic.js";
import { loadUpstreamRecords, renderContext, renderUpstream } from "../shared.js";
import type { BusinessContext } from "../shared.js";
import { loadPagePackage, renderPackage } from "./aggregate.js";
import { pageProblem, recruitmentPageProblem } from "./safety.js";
import { loadArtifactCampaignOffer } from "../campaign-offer.js";
import { asPageSpec, PAGE_SPEC_SCHEMA, pageSpecProblems, type PageSpec } from "./acq/spec.js";
import { availableCtaTargets, renderPage, themeNotes, type RenderContext } from "./acq/render.js";
import { PAGE_COPY_RULES, PAGE_SECTION_GUIDE, PAGE_THEME_GUIDE } from "./acq/prompt.js";
import { brandThemeBlock, loadPageAssets } from "./acq/assets.js";
import { imageMenu } from "./acq/proof-images.js";

const PAGE_KIND: Record<string, string> = {
  landing: "a primary landing page — the main page traffic is sent to, carrying the core offer",
  offer: "a secondary offer page — a focused page for one specific offer, usually reached from elsewhere",
  recruitment:
    "a hiring page — where a recruitment ad sends somebody who is deciding whether to apply for a job at Attract Acquisition",
};

/**
 * What a hiring page has to do that a selling page does not.
 *
 * Without this the agent writes a conversion page: it takes the offer strategy
 * and the ICP it is handed, and produces marketing aimed at the businesses AA
 * sells to. That is exactly what happened to the hiring ADS before the same
 * fix landed in creative_build — a good page for the wrong reader.
 */
const RECRUITMENT_BLOCK = `THIS IS A HIRING PAGE, NOT A SELLING PAGE

The reader is a person deciding whether to apply for a job. They are not a business deciding whether to buy, and nothing on this page is being sold to them.

So the page must say, at the top and in plain words, that Attract Acquisition is hiring and for what. A visitor who cannot tell within one screen that this is a job advert has been sent to the wrong page. Put it in hero.pill and hero.headline.

WHAT IT HAS TO COVER
- What the work actually is, day to day. Not "join our dynamic team".
- Who it suits, and — just as usefully — who it does not. A page that puts off the wrong applicant has done half the job.
- What happens next: how to apply, and what to expect after applying.

THE OFFER STRATEGY AND ICP BELOW DESCRIBE WHO AA SELLS TO
They are context for what the work involves — whose accounts this person would handle — and they are NOT the audience for this page. Do not write to them.

NEVER INVENT ANY OF THIS
A salary, a day rate, a benefit, a start date, an office location, a team size, or how many people applied. If the brief does not state it, the page does not mention it. A candidate who accepts on the strength of an invented number finds out at the offer stage, and that is AA's problem to have caused.`;

/** Render and check a spec end to end. Returns the HTML, or every reason it cannot ship. */
export function buildPageFromSpec(
  spec: PageSpec,
  ctx: RenderContext & { proof: Parameters<typeof pageSpecProblems>[1]["proof"]; sourceText?: string },
  opts: { recruitment: boolean },
): { html: string; problems: string[] } {
  const problems = pageSpecProblems(spec, {
    availableTargets: availableCtaTargets(ctx.identity),
    proof: ctx.proof,
    imageRefs: Object.keys(ctx.images ?? {}),
    sourceText: ctx.sourceText,
  });
  if (problems.length > 0) return { html: "", problems };
  const html = renderPage(spec, ctx);
  const check = opts.recruitment
    ? recruitmentPageProblem(spec.hero.headline, html)
    : pageProblem(spec.hero.headline, html);
  return { html, problems: check ? [check] : [] };
}

export async function runLandingPageJob(
  sb: SupabaseClient,
  runtime: RuntimeConfig,
  agent: AgentRow,
  job: AgentJobRow,
  deadlineAt: number,
): Promise<JobResult> {
  if (!job.client_id) {
    return { ok: false, retryable: false, failureMessage: "Page jobs require a client." };
  }
  if (job.input_table !== "client_pages" || !job.input_id) {
    return {
      ok: false,
      retryable: false,
      failureMessage: "This agent builds a page created by Build Page — it has no page to work on.",
    };
  }

  const { data: page, error: pageError } = await sb
    .from("client_pages")
    .select("id, page_type, title, brief, reference_asset_id")
    .eq("id", job.input_id)
    .maybeSingle();
  if (pageError) throw new Error(`Failed to load page: ${pageError.message}`);
  if (!page) {
    return { ok: false, retryable: false, failureMessage: "That page no longer exists." };
  }
  if (!page.brief || page.brief.trim().length === 0) {
    return {
      ok: false,
      retryable: false,
      failureMessage: "The page has no brief. Say what the page is for and try again.",
    };
  }
  const campaignOffer = await loadArtifactCampaignOffer(sb, job.id, "page");

  const { data: clientRow } = await sb
    .from("clients")
    .select("name")
    .eq("id", job.client_id)
    .maybeSingle();
  const clientName = (clientRow?.name as string | undefined) ?? "this business";

  const [{ data: context }, records] = await Promise.all([
    sb
      .from("client_business_context")
      .select(
        "business_overview, ideal_customer, main_offer, competitors, brand_voice, proof_testimonials, current_marketing, sales_process, current_revenue, target_revenue",
      )
      .eq("client_id", job.client_id)
      .maybeSingle(),
    loadUpstreamRecords(sb, job.client_id, ["offer_strategy", "icp", "brand_strategy"]),
  ]);

  const offer = records.filter((r) => r.domain === "offer_strategy");
  if (offer.length === 0 && !campaignOffer) {
    return {
      ok: false,
      retryable: false,
      failureMessage: "No offer strategy exists for this client. Run the Offer Strategist first.",
    };
  }

  // Everything the business knows, gathered behind one button. A landing page
  // is the single worst place to invent a claim, because it is the page a
  // regulator or a disappointed customer reads back to you — so identity and
  // proof arrive with the same discipline the creative stages use.
  const pkg = await loadPagePackage(sb, job.client_id, clientName);
  const packageBlock = renderPackage(pkg, null, { writerOnly: true });
  // Proof photos, the client's own stylesheet, and the theme their other
  // pages wear. Loaded once; every validation round renders with them.
  const assets = await loadPageAssets(sb, job.client_id, page.id, pkg.proof);

  const targets = availableCtaTargets(pkg.identity);
  if (targets.length === 0) {
    return {
      ok: false,
      retryable: false,
      failureMessage:
        "There is no WhatsApp number, phone number or website on file for this client, so the page has nowhere to send a visitor. Add one to the client's contact details and try again.",
    };
  }

  const submitTool = {
    name: "submit_page",
    description: "Submit the finished page. Call this exactly once (again only if a submission is sent back).",
    // Twenty sections, every field required, compile to a grammar the API
    // refuses in strict mode. The loop conforms the submission in code instead.
    strict: false,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Internal title for this page." },
        meta_title: { type: "string", description: "What a browser tab and a search result show. Under 60 characters." },
        meta_description: { type: "string", description: "The search-result snippet. Under 155 characters, written to earn the click." },
        gaps: {
          type: "string",
          description:
            "For the operator, never shown on the page: proof, facts or details the page would be stronger with but that you were not given. Empty string if none.",
        },
        page: PAGE_SPEC_SCHEMA,
      },
      required: ["title", "meta_title", "meta_description", "gaps", "page"],
      additionalProperties: false,
    },
  };

  const kind = PAGE_KIND[page.page_type] ?? PAGE_KIND.landing;
  const isRecruitment = page.page_type === "recruitment";

  // The ad somebody clicked to get here. A page whose headline argues
  // something different from the creative that sent them reads as the wrong
  // page, however good it is on its own.
  let adBlock = "";
  if (page.reference_asset_id) {
    const { data: asset } = await sb
      .from("client_media_assets")
      .select("title, ref_number, brief_id")
      .eq("id", page.reference_asset_id)
      .maybeSingle();
    if (asset) {
      const { data: adBrief } = asset.brief_id
        ? await sb
            .from("client_briefs")
            .select("hook, script, call_to_action")
            .eq("id", asset.brief_id)
            .maybeSingle()
        : { data: null };
      adBlock = [
        "",
        "THE AD THIS PAGE IS THE DESTINATION FOR",
        "Somebody reaching this page has just read the words below. Continue that argument — do not restate it, and do not contradict it.",
        `Creative: ${String(asset.title ?? asset.ref_number ?? "untitled")}`,
        adBrief?.hook ? `Headline they saw: ${adBrief.hook}` : null,
        adBrief?.script ? `Body they saw: ${adBrief.script}` : null,
        adBrief?.call_to_action ? `Button they pressed: ${adBrief.call_to_action}` : null,
        "",
      ]
        .filter((line) => line !== null)
        .join("\n");
    }
  }

  const system = `You are a senior direct-response copywriter and art director building high-converting landing pages for Attract Acquisition's clients, with the structure and discipline of acquisition.com: few words, one action, proof shown rather than claimed.

You are writing ${kind}.
${isRecruitment ? `\n${RECRUITMENT_BLOCK}\n` : ""}
HOW THE PAGE IS MADE
A house template renders the page from your choices. You decide:
1. which sections the page needs, in what order, from a library that fits any business;
2. a layout for each section from its variants;
3. the theme — typefaces, corners, borders, shadows, button style, surfaces, label style, spacing — so the page looks like THIS business. The brand's own colours and named typefaces are applied automatically on top;
4. every word, in plain text, inside strict budgets.
You cannot write HTML, CSS, colours or extra buttons — markup in a field is shown to the visitor as literal text. Photos come only from PROOF PHOTOS, by reference.

${PAGE_SECTION_GUIDE}

${PAGE_THEME_GUIDE}

${PAGE_COPY_RULES}

ABSOLUTE RULES
- Only reference proof you were actually given. If there is none, write a page that works without a proof claim: leave testimonials out of the order, keep trust_line to true facts or empty, and list what is missing in the gaps field — never on the page. Do not invent a statistic, a testimonial, a customer, a guarantee, a rating or a credential. This is the page a regulator or a disappointed customer reads back to you.
- ${campaignOffer ? "Use the exact approved campaign offer version in the prompt as the authority. Never change its promise, price, claims or exclusions; the broader offer strategy is context." : "Respect anything the offer strategy lists as a limit or a thing that cannot be promised. Those are hard constraints, not preferences."}
- Match the brand voice you are given. If it says never to say something, never say it.
- Write in the buyer's language, taken from the ICP, not in marketing register.
- Every contact detail and every proof claim comes from what you were given, verbatim. The button's destination is chosen with cta.target from what is on file: ${targets.join(", ")}.`;

  const prompt = `Write ${kind}.

WHAT THIS PAGE IS FOR — the operator's brief
${page.brief}

BUSINESS CONTEXT
${renderContext(context as BusinessContext | null)}

OFFER STRATEGY — what is being sold and what may not be promised
${renderUpstream(offer)}

${campaignOffer ? `APPROVED CAMPAIGN OFFER VERSION — authoritative for this page
${JSON.stringify(campaignOffer)}
Use its exact service, promise, price and limits. Never add a quantified claim beyond its approved text and cited proof.` : ""}

ICP AND BRAND STRATEGY — who is reading, and the voice to hold
${renderUpstream(records.filter((r) => r.domain !== "offer_strategy"))}

${packageBlock}

${imageMenu(assets.images)}

${brandThemeBlock(pkg.brand, assets.siblingTheme)}
${adBlock}
Call ${submitTool.name} once when you are done.`;

  const metaFor = (submitted: Record<string, unknown>) => ({
    title: String(submitted.meta_title ?? "").trim() || page.title,
    description: String(submitted.meta_description ?? "").trim(),
  });
  const build = (submitted: Record<string, unknown>) =>
    buildPageFromSpec(
      asPageSpec(submitted.page),
      {
        identity: pkg.identity,
        brand: pkg.brand,
        proof: pkg.proof,
        images: assets.images,
        customCss: assets.customCss,
        // Every figure on the page must come from what the agent was given.
        sourceText: prompt,
        meta: metaFor(submitted),
      },
      { recruitment: isRecruitment },
    );

  await appendEvent(sb, job.id, `Writing ${page.page_type} page "${page.title}".`);

  let result;
  try {
    result = await runAgentLoop({
      apiKey: anthropicKeyForAgent(runtime, agent.agent_key),
      model: runtime.model,
      timeoutMs: runtime.providerTimeoutMs,
      deadlineAt,
      system,
      prompt,
      submitTool,
      enableWebSearch: false,
      validate: (submitted) => {
        const { problems } = build(submitted);
        return problems.length ? problems.map((p) => `- ${p}`).join("\n") : null;
      },
    });
  } catch (error) {
    if (error instanceof ProviderError) {
      return {
        ok: false,
        retryable: error.retryable,
        failureMessage: error.message,
        usage: error.usage
          ? {
              inputTokens: error.usage.inputTokens,
              outputTokens: error.usage.outputTokens,
              costUsd: error.usage.costUsd,
            }
          : undefined,
      };
    }
    throw error;
  }

  const usage = {
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    costUsd: result.usage.costUsd,
  };

  const s = (key: string) => String(result.submitted[key] ?? "").trim();
  const spec = asPageSpec(result.submitted.page);
  const { html, problems } = build(result.submitted);
  if (problems.length > 0) {
    return {
      ok: false,
      retryable: true,
      failureMessage: `The page did not meet the page contract: ${problems.slice(0, 5).join(" ")}`,
      usage,
    };
  }

  // body keeps a readable summary so a page is legible without rendering it,
  // and is where the operator sees the gaps — they never reach a visitor.
  const gaps = s("gaps");
  const notes = themeNotes(spec, pkg.brand);
  const summary = [
    `# ${spec.hero.headline}`,
    spec.hero.subheadline,
    `**Call to action:** ${spec.cta.label}`,
    `**Sections:** ${spec.order.map((k) => `${k} (${(spec as unknown as Record<string, { layout?: string }>)[k]?.layout ?? "-"})`).join(" → ")}`,
    `**Theme:** ${spec.theme.heading_font} / ${spec.theme.body_font}, ${spec.theme.radius} corners, ${spec.theme.button} buttons, ${spec.theme.surface} surfaces`,
    notes.length ? `## Design notes\n${notes.map((n) => `- ${n}`).join("\n")}` : "",
    gaps ? `## Gaps\n${gaps}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const { error } = await sb
    .from("client_pages")
    .update({
      title: s("title") || page.title,
      html,
      meta_title: s("meta_title") || null,
      meta_description: s("meta_description") || null,
      body: summary,
      built_at: new Date().toISOString(),
      job_id: job.id,
    })
    .eq("id", page.id);
  if (error) throw new Error(`Failed to write page: ${error.message}`);

  await appendEvent(sb, job.id, `Wrote "${s("title") || page.title}".`, "info", {
    cost_usd: usage.costUsd,
  });
  return { ok: true, retryable: false, usage };
}
