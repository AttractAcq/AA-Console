import { createElement } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, rpc, useParams, useNavigate, useAgentJobs, callRuntime, useSearchParams,
  fetchCampaignOrigins, fetchOpportunities, fetchOpportunityApprovalStates, fetchReadiness, fetchOpportunityOfferVersions } = vi.hoisted(() => ({
  callRuntime: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  useParams: vi.fn(),
  useNavigate: vi.fn(() => vi.fn()),
  useSearchParams: vi.fn(() => [new URLSearchParams()]),
  useAgentJobs: vi.fn(),
  fetchOpportunities: vi.fn(),
  fetchCampaignOrigins: vi.fn(),
  fetchOpportunityApprovalStates: vi.fn(),
  fetchReadiness: vi.fn(),
  fetchOpportunityOfferVersions: vi.fn(),
}));
vi.mock("../../lib/opportunities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/opportunities")>()),
  fetchCampaignOrigins, fetchOpportunities, fetchOpportunityApprovalStates, fetchReadiness, fetchOpportunityOfferVersions,
}));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    from,
    rpc,
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
  },
}));
vi.mock("react-router-dom", () => ({
  useParams,
  useNavigate,
  useSearchParams,
  // Link renders as an anchor so tests can still find navigation by role.
  Link: ({ to, children, ...rest }: { to: string; children?: unknown }) =>
    createElement("a", { href: to, ...rest }, children as never),
}));
vi.mock("../../lib/callRuntime", () => ({ callRuntime }));
vi.mock("../lead-magnet/LeadMagnetStudioPanel", () => ({
  LeadMagnetStudioPanel: ({ campaignId }: { campaignId: string }) =>
    createElement("div", { "data-testid": "inline-magnet-studio" }, campaignId),
}));
// Only the hook is faked; agentLabel and elapsedLabel are real, because the
// activity bar renders them.
vi.mock("../../lib/useAgentJobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/useAgentJobs")>()),
  useAgentJobs,
}));

import { CampaignExecutionPanel, type Requirement } from "./CampaignExecutionPanel";

const planned = (over: Record<string, unknown> = {}) => ({
  id: "camp-1",
  acquisition_mode: "legacy",
  paid_platform: null,
  offer_version_id: null,
  cloned_from_campaign_id: null,
  name: "Winter full-arch push",
  brief: "Fill the January consult diary",
  status: "planning",
  objective: "Book 40 consultations in January",
  audience: "Over-55s with a failing plate",
  offer_summary: "Free consultation",
  core_message: "Chewing is not a cosmetic problem",
  channels: ["instagram", "facebook"],
  budget: 20000,
  starts_on: "2027-01-05",
  ends_on: "2027-01-31",
  kpi_metric: "consultations booked",
  kpi_target: 40,
  content_count: 2,
  plan_approved_at: null,
  plan_approved_fingerprint: null,
  plan_review_note: null,
  needs_landing_page: true,
  needs_sales_agent: true,
  built_at: "2026-09-09T10:00:00Z",
  content_ideas_generated_at: "2026-09-09T10:02:00Z",
  launched_at: null,
  created_at: "2026-09-09T09:00:00Z",
  ...over,
});

const req = (name: string, met: boolean, detail: string): Requirement => ({
  requirement: name,
  required: 1,
  have: met ? 1 : 0,
  met,
  detail,
});

const READY: Requirement[] = [
  req("Plan", true, "Written by the planner."),
  req("Content", true, "2 of 2 pieces ready to distribute."),
  req("Landing page", true, "Built."),
  req("Sales agent", true, "Built and live."),
];

const NOT_READY: Requirement[] = [
  req("Plan", true, "Written by the planner."),
  req("Content", false, "0 of 2 pieces ready to distribute."),
  req("Landing page", false, "No page with any HTML in it is attached to this campaign."),
  req("Sales agent", true, "Built and live."),
];

/**
 * What `.limit()` hands back: awaitable for the list reads, and still
 * chainable into `.maybeSingle()` for the Meta section's single-row reads,
 * which find nothing here — no integration, no build yet.
 */
function limited(data: unknown, error: unknown = null) {
  return Object.assign(Promise.resolve({ data, error }), { maybeSingle: noRow });
}
function noRow() {
  return Promise.resolve({ data: null, error: null });
}

/** A thenable query chain resolving to whatever rows it is given. */
function rows(data: unknown[], error: unknown = null) {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    is: () => chain,
    order: () => chain,
    maybeSingle: noRow,
    limit: () => limited(data, error),
    then: (r: (v: { data: unknown; error: unknown }) => unknown) =>
      Promise.resolve({ data, error }).then(r),
  };
  return chain;
}

function show(campaigns: unknown[] = [planned()], reqs: Requirement[] = NOT_READY) {
  // Keyed by table: one chain for everything meant pillars were being
  // populated with campaign rows, which is mock pollution that would hide a
  // real bug rather than catch one.
  from.mockImplementation((table: string) =>
    table === "client_content_pillars" || table === "campaign_content_pillars" ? rows([]) : rows(campaigns),
  );
  rpc.mockImplementation((name: string) => {
    if (name === "campaign_readiness") return Promise.resolve({ data: reqs, error: null });
    return Promise.resolve({ data: [], error: null });
  });
  return render(<CampaignExecutionPanel />);
}

async function open(name = "Winter full-arch push") {
  await screen.findByRole("heading", { name: new RegExp(name, "i") });
}

/**
 * Press one of the campaign's actions.
 *
 * They are behind a toggle and a confirmation here, where v1 had them loose
 * on the card. That is the point of them: launching, deleting and re-planning
 * are not things to do by brushing past a button.
 */
async function press(name: string, { confirm = true } = {}) {
  await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
  await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
  await userEvent.click(screen.getByRole("button", { name }));
  if (confirm) await userEvent.click(screen.getByRole("button", { name: "Continue" }));
}

/** The Plan section, which carries its own planner button. */
function plan() {
  return within(screen.getByRole("region", { name: "Campaign plan" }));
}

async function pressInPlan(name: string, { confirm = true } = {}) {
  await userEvent.click(plan().getByRole("button", { name }));
  if (confirm) await userEvent.click(screen.getByRole("button", { name: "Continue" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  useParams.mockReturnValue({ clientId: "client-1", campaignId: "camp-1" });
  useAgentJobs.mockReturnValue({ inFlight: [], recentFailures: [] });
  useSearchParams.mockReturnValue([new URLSearchParams()]);
  fetchOpportunities.mockResolvedValue([{ id: "opp-1", name: "Approved niche", status: "approved" }]);
  fetchOpportunityApprovalStates.mockResolvedValue(new Map([["opp-1", "current"]]));
  fetchReadiness.mockResolvedValue(new Map([["opp-1", { blocker: null }]]));
  fetchOpportunityOfferVersions.mockResolvedValue([{ id: "version-1", label: "Niche offer v1" }]);
  fetchCampaignOrigins.mockResolvedValue(new Map([["camp-1", {
    campaign_id: "camp-1", opportunity_id: "opp-1", opportunity_name: "Approved niche",
    micro_market: "Winter", opportunity_status: "approved", confidence: "observed",
    score: 80, classification: "high", open_proof_gaps: 0, opportunity_blocker: null,
  }]]));
});

async function chooseCampaignSources() {
  await screen.findByRole("option", { name: "Approved niche" });
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Approved market opportunity" }), "opp-1");
  await screen.findByRole("option", { name: "Niche offer v1" });
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Signed secondary offer version" }), "version-1");
}

describe("the plan", () => {
  it("shows what the planner decided, not the raw brief", async () => {
    show();
    expect(await screen.findByText("Winter full-arch push")).toBeInTheDocument();
    await open();
    // The summary and the Plan tab both carry the objective, so this reads
    // the plan itself rather than whichever came first.
    const plan = within(screen.getByRole("region", { name: "Campaign plan" }));
    expect(plan.getByText("Book 40 consultations in January")).toBeInTheDocument();
    expect(plan.getByText("instagram, facebook")).toBeInTheDocument();
    expect(plan.getByText(/consultations booked · target 40/)).toBeInTheDocument();
  });

  it("says a campaign is still being planned rather than showing empty fields", async () => {
    show([planned({ built_at: null, objective: null })]);
    expect(await screen.findByText("Awaiting planner")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Campaign plan" })).getAllByText("—").length)
      .toBeGreaterThan(0);
  });
});

describe("campaign pages", () => {
  it("closes the previous client's detail state when the route changes clients", async () => {
    const view = show([planned()], READY);
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    await userEvent.click(screen.getByRole("button", { name: "Launch" }));
    expect(screen.getByRole("dialog", { name: "Confirm campaign action" })).toBeInTheDocument();

    useParams.mockReturnValue({ clientId: "client-2", campaignId: "camp-1" });
    view.rerender(<CampaignExecutionPanel />);
    expect(screen.queryByRole("dialog", { name: "Confirm campaign action" })).not.toBeInTheDocument();
  });

  it("shows the v2 campaign table and opens a campaign through its name", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    show([planned(), planned({ id: "camp-2", name: "Spring whitening" })]);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Winter full-arch push" })).toHaveAttribute("href", "/clients/client-1/delivery/campaign-factory/camp-1");
    expect(screen.getByRole("columnheader", { name: "Date" })).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Actions" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(screen.getByRole("dialog", { name: "Confirm campaign action" })).toHaveTextContent("Archive");
    expect(from).not.toHaveBeenCalledWith("client_campaigns", expect.objectContaining({ archived_at: expect.anything() }));
  });

  it("keeps campaign actions behind a second confirmation in v2", async () => {
    show([planned()], READY);
    expect(await screen.findByRole("heading", { name: "Winter full-arch push" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Overview", "Opportunity", "Plan", "Content", "Launch state"]);
    expect(screen.queryByRole("button", { name: "Action buttons" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    await userEvent.click(screen.getByRole("button", { name: "Launch" }));
    expect(screen.getByRole("dialog", { name: "Confirm campaign action" })).toHaveTextContent("Launch");
    expect(rpc).not.toHaveBeenCalledWith("launch_campaign", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(rpc).not.toHaveBeenCalledWith("launch_campaign", expect.anything());
  });

  it("shows paid build tabs for paid campaigns", async () => {
    show([planned({ acquisition_mode: "paid", paid_platform: "meta" })], READY);
    expect(await screen.findByRole("heading", { name: "Winter full-arch push" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Overview", "Opportunity", "Plan", "Content", "Landing Page", "Sales Agent", "Meta Ads", "Launch state"]);
    expect(screen.getAllByText("Book 40 consultations in January")).toHaveLength(2);
    expect(screen.getByText("Chewing is not a cosmetic problem")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Meta Ads" }));
    await userEvent.click(screen.getByRole("button", { name: "Build functionality" }));
    expect(screen.getByRole("button", { name: "Budget and countries" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Write build sheet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record a hand build" })).toBeEnabled();
  });

  it("shows both route packages and paid build sections for a combined campaign", async () => {
    show([planned({ acquisition_mode: "both", paid_platform: "meta" })], READY);
    expect(await screen.findByRole("heading", { name: "Winter full-arch push" })).toBeInTheDocument();
    expect(screen.getByText("Legacy / unknown · Organic + Paid · Meta Ads")).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Overview", "Opportunity", "Plan", "Content", "Landing Page", "Sales Agent", "Meta Ads", "Launch state",
    ]);
    await userEvent.click(screen.getByRole("tab", { name: "Meta Ads" }));
    expect(screen.getByRole("heading", { name: "Meta paid handoff" })).toBeInTheDocument();
  });

  it("labels a combined campaign correctly in the overview table", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    show([planned({ acquisition_mode: "both", paid_platform: "google" })], READY);
    const row = (await screen.findByRole("link", { name: "Winter full-arch push" })).closest("tr");
    expect(row).toHaveTextContent("Organic + Paid · Google Ads");
    expect(row).toHaveTextContent("Legacy / unknown");
  });

  it("shows only selected modules and routes for a typed standalone organic campaign", async () => {
    fetchCampaignOrigins.mockResolvedValue(new Map());
    show([planned({ campaign_kind: "standalone_organic", acquisition_mode: "organic",
      needs_landing_page: false, needs_sales_agent: false, needs_lead_magnet: true })]);
    expect(await screen.findByRole("heading", { name: "Winter full-arch push" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Overview", "Opportunity", "Plan", "Organic", "Lead Magnet", "Launch",
    ]);
    await userEvent.click(screen.getByRole("tab", { name: "Opportunity" }));
    expect(screen.getByText(/Standalone campaign. To link a market opportunity/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Lead Magnet" }));
    expect(within(screen.getByRole("region", { name: "Campaign lead magnet studio" }))
      .getByTestId("inline-magnet-studio")).toHaveTextContent("camp-1");
  });

  it("opens paid production and the exact operator export from a typed campaign", async () => {
    fetchCampaignOrigins.mockResolvedValue(new Map());
    show([planned({ campaign_kind: "standalone_paid", acquisition_mode: "paid",
      paid_platform: "meta", needs_landing_page: false, needs_sales_agent: false,
      needs_lead_magnet: false })]);
    expect(await screen.findByRole("heading", { name: "Winter full-arch push" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Paid" }));
    expect(screen.getByRole("region", { name: "Campaign production work" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Paid operator pack" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Launch" }));
    expect(screen.getByRole("region", { name: "Campaign package readiness" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Launch paid operator pack" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add operator bundle" })).toBeInTheDocument();
  });

  it("shows route and artifact blockers while keeping a planned campaign's edit form to its name", async () => {
    show([planned({ acquisition_mode: "paid", paid_platform: "meta" })], NOT_READY);
    await userEvent.click(await screen.findByRole("tab", { name: "Opportunity" }));
    expect(await screen.findByRole("region", { name: "Readiness and blockers" })).toHaveTextContent("0 of 2 pieces ready");
    expect(screen.getByText("Legacy / unknown · Paid · Meta Ads")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit campaign" }));
    expect(screen.getByRole("textbox", { name: "Campaign name" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Objective" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Brief" })).not.toBeInTheDocument();
  });

  it("shows the current immutable package and only its own approval state", async () => {
    const manifest = { id: "manifest-3", version: 3, plan_hash: "abc123def456", created_at: "2026-10-16T10:00:00Z" };
    const manifestQuery = rows([]);
    manifestQuery.limit = () => ({ maybeSingle: () => Promise.resolve({ data: manifest, error: null }) });
    from.mockImplementation((table: string) => {
      if (table === "campaign_manifest_versions") return manifestQuery;
      if (table === "campaign_manifest_items") return rows([{ item_key: "creative", module_key: "content_production_factory", required: true, external_activation: false }]);
      if (table === "campaign_action_approvals") return rows([{ id: "approval-1", action_key: "meta_ad_build", status: "pending", destination: "Meta", requested_at: "2026-10-16T11:00:00Z" }]);
      return rows([planned({ acquisition_mode: "paid", paid_platform: "meta" })]);
    });
    rpc.mockResolvedValue({ data: NOT_READY, error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("tab", { name: "Opportunity" }));
    const readiness = await screen.findByRole("region", { name: "Readiness and blockers" });
    expect(readiness).toHaveTextContent("Package v3");
    expect(readiness).toHaveTextContent("creative");
    expect(readiness).toHaveTextContent("meta ad build · pending");
  });

  it("regenerates a built plan as a linked revision instead of replacing its assets", async () => {
    const navigate = vi.fn();
    useNavigate.mockReturnValue(navigate);
    fetchOpportunityOfferVersions.mockResolvedValue([{ id: "offer-v1", label: "Winter offer v1" }]);
    show([planned({ acquisition_mode: "paid", paid_platform: "meta", offer_version_id: "offer-v1" })], READY);
    rpc.mockImplementation((name: string) => name === "create_sourced_campaign_revision_v7"
      ? Promise.resolve({ data: { id: "revision-1" }, error: null })
      : Promise.resolve({ data: READY, error: null }));
    await screen.findByRole("heading", { name: "Winter full-arch push" });
    await userEvent.click(screen.getByRole("button", { name: "Regenerate plan" }));
    expect(rpc).not.toHaveBeenCalledWith("create_sourced_campaign_revision_v7", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_sourced_campaign_revision_v7", expect.objectContaining({
      p_campaign_id: "camp-1", p_offer_version_id: "offer-v1", p_brief: "Fill the January consult diary",
    })));
    expect(rpc).not.toHaveBeenCalledWith("enqueue_agent_job", expect.anything());
    expect(navigate).toHaveBeenCalledWith("/clients/client-1/delivery/campaign-factory/revision-1");
  });

  it("passes edited plan details to the planner of a new revision", async () => {
    fetchOpportunityOfferVersions.mockResolvedValue([{ id: "offer-v1", label: "Winter offer v1" }]);
    show([planned({ acquisition_mode: "paid", paid_platform: "meta", offer_version_id: "offer-v1" })], READY);
    rpc.mockImplementation((name: string) => name === "create_sourced_campaign_revision_v7"
      ? Promise.resolve({ data: { id: "revision-2" }, error: null })
      : Promise.resolve({ data: READY, error: null }));
    await screen.findByRole("heading", { name: "Winter full-arch push" });
    await userEvent.click(screen.getByRole("button", { name: "Edit plan" }));
    const dialog = within(screen.getByRole("dialog", { name: "Edit and regenerate plan" }));
    await waitFor(() => expect(fetchOpportunityOfferVersions).toHaveBeenCalledWith("client-1", "opp-1"));
    expect(dialog.getByRole("option", { name: "Winter offer v1" })).toBeInTheDocument();
    await userEvent.clear(dialog.getByRole("textbox", { name: "Objective" }));
    await userEvent.type(dialog.getByRole("textbox", { name: "Objective" }), "Book 60 consultations");
    await userEvent.click(dialog.getByRole("button", { name: "Save and regenerate" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_sourced_campaign_revision_v7", expect.objectContaining({
      p_brief: expect.stringContaining("Objective: Book 60 consultations"),
    })));
  });

  it("revises a standalone plan with changed producer choices and no invented opportunity", async () => {
    const navigate = vi.fn();
    useNavigate.mockReturnValue(navigate);
    fetchCampaignOrigins.mockResolvedValue(new Map());
    show([planned({ campaign_kind: "standalone_organic", acquisition_mode: "organic",
      offer_version_id: null, needs_landing_page: false, needs_sales_agent: false,
      needs_lead_magnet: false })], READY);
    rpc.mockImplementation((name: string) => name === "create_typed_campaign_revision_v11"
      ? Promise.resolve({ data: { id: "typed-revision-1" }, error: null })
      : Promise.resolve({ data: READY, error: null }));
    await screen.findByRole("heading", { name: "Winter full-arch push" });
    await userEvent.click(screen.getByRole("button", { name: "Edit plan" }));
    const dialog = within(screen.getByRole("dialog", { name: "Edit and regenerate plan" }));
    await userEvent.click(dialog.getByRole("checkbox", { name: "Build landing page" }));
    await userEvent.click(dialog.getByRole("button", { name: "Save and regenerate" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_typed_campaign_revision_v11",
      expect.objectContaining({
        p_campaign_id: "camp-1", p_offer_version_id: "",
        p_needs_landing_page: true, p_needs_sales_agent: false,
        p_needs_lead_magnet: false, p_idempotency_key: expect.any(String),
      })));
    expect(navigate).toHaveBeenCalledWith("/clients/client-1/delivery/campaign-factory/typed-revision-1");
  });

  it("clones a legacy campaign into an explicit route without reusing its activation", async () => {
    show();
    rpc.mockImplementation((name: string) => name === "clone_campaign_for_route"
      ? Promise.resolve({ data: "new-paid", error: null })
      : Promise.resolve({ data: READY, error: null }));
    await open();
    await press("Clone to another route");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "New route" }), "paid");
    await userEvent.selectOptions(screen.getByLabelText(/Paid platform/i), "meta");
    await userEvent.click(screen.getByRole("button", { name: "Create separate campaign" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("clone_campaign_for_route", {
      p_source_campaign_id: "camp-1",
      p_target_mode: "paid",
      p_paid_platform: "meta",
      p_name: "Winter full-arch push · New route",
    }));
  });

  it("shows a paid route, its source, and blocks unapproved external activation", async () => {
    show([planned({ acquisition_mode: "paid", paid_platform: "google", cloned_from_campaign_id: "source-1" })], READY);
    await open();
    const source = screen.getByRole("link", { name: "Source campaign" });
    expect(source).toHaveAttribute("href", "/clients/client-1/delivery/campaign-factory/source-1");
    // One line says both: which route, and which campaign it came from.
    expect(source.closest("p")).toHaveTextContent("Paid · Google Ads");
    // Launch is offered and refused rather than hidden: a paid route goes
    // live through approval, and a missing button does not say that.
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    expect(screen.getByRole("button", { name: "Launch" })).toBeDisabled();
    expect(screen.getByText(/New routes require version-bound human approval/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Meta build")).not.toBeInTheDocument();
  });

  it("lists every campaign as a row that links to its own page, and expands none", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    show([planned(), planned({ id: "camp-2", name: "Spring whitening" })]);
    // One header row and one per campaign. The list is a list, not a stack
    // of expanded campaigns.
    expect(await screen.findAllByRole("row")).toHaveLength(3);
    expect(screen.getByRole("link", { name: /Winter full-arch push/i })).toHaveAttribute("href", "/clients/client-1/delivery/campaign-factory/camp-1");
    expect(screen.getByRole("link", { name: /Spring whitening/i })).toHaveAttribute("href", "/clients/client-1/delivery/campaign-factory/camp-2");
    expect(screen.queryByRole("button", { name: "Action buttons" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Campaign plan" })).not.toBeInTheDocument();
  });

  it("shows only the selected campaign and its actions", async () => {
    show([planned(), planned({ id: "camp-2", name: "Spring whitening" })]);
    await open();
    expect(screen.queryByText("Spring whitening")).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Campaign plan" })).getByText("instagram, facebook")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    expect(screen.getByRole("button", { name: "Launch" })).toBeInTheDocument();
  });
});

describe("readiness", () => {
  it("lists every requirement with the reason it is or is not met", async () => {
    show();
    await open();
    await userEvent.click(await screen.findByRole("tab", { name: "Opportunity" }));
    expect(
      await screen.findByText("No page with any HTML in it is attached to this campaign."),
    ).toBeInTheDocument();
    expect(screen.getByText("0 of 2 pieces ready to distribute.")).toBeInTheDocument();
  });

  it("will not let an unready campaign be launched", async () => {
    show();
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    expect(screen.getByRole("button", { name: "Launch" })).toBeDisabled();
    // Why it is refused, where the requirements are listed.
    await userEvent.click(await screen.findByRole("tab", { name: "Opportunity" }));
    expect(screen.getByRole("region", { name: "Readiness and blockers" }))
      .toHaveTextContent("0 of 2 pieces ready to distribute.");
  });

  it("enables launch only when every requirement is met", async () => {
    show([planned()], READY);
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    expect(screen.getByRole("button", { name: "Launch" })).toBeEnabled();
    expect(screen.queryByText(/still missing/)).not.toBeInTheDocument();
  });

  it("does not treat an unchecked campaign as ready", async () => {
    // No requirements returned means nothing has been verified, which is not
    // the same as everything passing.
    show([planned()], []);
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    expect(screen.getByRole("button", { name: "Launch" })).toBeDisabled();
  });
});

// Launching is the one thing here that changes the outside world, so the
// database's refusal is shown as it was written: it names what is missing.
describe("launching", () => {
  it("shows the database's refusal verbatim, because it names what is missing", async () => {
    rpc.mockImplementation((name: string) => {
      if (name === "campaign_readiness") return Promise.resolve({ data: READY, error: null });
      return Promise.resolve({
        data: null,
        error: { message: "Not ready to launch: 0 of 2 pieces ready to distribute." },
      });
    });
    from.mockImplementation(() => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        order: () => chain,
        maybeSingle: noRow,
        limit: () => limited([]),
        then: (r: (v: { data: unknown }) => unknown) =>
          Promise.resolve({ data: [planned()] }).then(r),
      };
      return chain;
    });
    render(<CampaignExecutionPanel />);

    await open();
    await press("Launch");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not ready to launch: 0 of 2 pieces ready to distribute.",
    );
  });
});

describe("campaign visibility", () => {
  it("labels an unlinked historical campaign without hiding its record", async () => {
    fetchCampaignOrigins.mockResolvedValue(new Map());
    show([planned()]);
    await open();
    await userEvent.click(await screen.findByRole("tab", { name: "Opportunity" }));
    expect(await screen.findByText(/No opportunity source is recorded/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Winter full-arch push" })).toBeInTheDocument();
  });

  it("marks a failed source read as unavailable rather than missing", async () => {
    fetchCampaignOrigins.mockRejectedValue(new Error("source read denied"));
    useParams.mockReturnValue({ clientId: "client-1" });
    show([planned()]);
    expect(await screen.findByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No link recorded")).not.toBeInTheDocument();
  });

  it("renders all 15 planning campaigns for Attract Acquisition", async () => {
    useParams.mockReturnValue({ clientId: "e4b4b001-81f6-4997-8429-ff21f4ee1fbe" });
    show(Array.from({ length: 15 }, (_, i) => planned({ id: `camp-${i}`, name: `Planning ${i}` })));
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(await screen.findAllByRole("row")).toHaveLength(16);
    expect(from).toHaveBeenCalledWith("client_campaigns");
  });
  it("distinguishes a successful empty query", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    show([]);
    expect(await screen.findByText("No campaigns yet")).toBeInTheDocument();
  });
  it.each(["RLS query denied", "column client_campaigns.content_ideas_generated_at does not exist"])("surfaces query errors rather than an empty state: %s", async (message) => {
    const initial = show();
    initial.unmount();
    from.mockImplementation(() => {
      const chain = { select: () => chain, eq: () => chain, is: () => chain, order: () => chain,
        maybeSingle: noRow, limit: () => limited([]),
        then: (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message } }).then(r) };
      return chain;
    });
    // A fresh mount starts the failing request.
    const { unmount } = render(<CampaignExecutionPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent(`Failed to load campaigns: ${message}`);
    expect(screen.queryByText("No campaigns yet")).not.toBeInTheDocument();
    unmount();
  });
  it("shows readiness failure and disables launch", async () => {
    // show() installs its own rpc mock, so the failure has to be set after it.
    show();
    rpc.mockResolvedValue({ data: null, error: { message: "Not permitted" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to load readiness");
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    expect(screen.getByRole("button", { name: "Launch" })).toBeDisabled();
  });
  it("reports a missing route client instead of pretending there are no campaigns", async () => {
    useParams.mockReturnValue({});
    show([]);
    expect(await screen.findByRole("alert")).toHaveTextContent("No client selected");
    expect(screen.queryByText("No campaigns yet")).not.toBeInTheDocument();
  });
  it("launches a ready campaign through the existing RPC", async () => {
    show([planned()], READY);
    await open();
    await press("Launch");
    expect(rpc).toHaveBeenCalledWith("launch_campaign", { p_campaign_id: "camp-1" });
    expect(await screen.findByText(/is live\./)).toBeInTheDocument();
  });
});


// A campaign can exist without ever having been planned: seeded, created
// through the gateway, or left behind by a planner run that failed. New
// Campaign queues the planner at creation and nothing else ever did, so those
// campaigns were unrecoverable — the panel showed an empty card and offered no
// way to ask for the plan it was waiting for.
describe("starting the planner on a campaign that has none", () => {
  const unplanned = () => planned({ built_at: null, objective: null });

  it("offers to run the planner", async () => {
    show([unplanned()]);
    await open();
    expect(plan().getByRole("button", { name: "Run planner" })).toBeEnabled();
  });

  it("queues the planner against that campaign", async () => {
    show([unplanned()]);
    await open();
    await pressInPlan("Run planner");
    expect(rpc).toHaveBeenCalledWith("enqueue_agent_job", {
      p_agent_key: "campaign_plan",
      p_client_id: "client-1",
      p_input_table: "client_campaigns",
      p_input_id: "camp-1",
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/planner is writing/i);
  });

  it("shows the database's refusal, because it names the missing upstream work", async () => {
    show([unplanned()]);
    await open();
    const button = plan().getByRole("button", { name: "Run planner" });
    // Set after render: show() installs its own rpc implementation.
    rpc.mockImplementation((name: string) => {
      if (name === "campaign_readiness") return Promise.resolve({ data: NOT_READY, error: null });
      return Promise.resolve({
        data: null,
        error: { message: "Agent campaign_plan is missing required upstream intelligence" },
      });
    });
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/missing required upstream/i);
  });

});

describe("while the planner is running", () => {
  const running = (inputId: string | null) => ({
    id: "job-1",
    agent_key: "campaign_plan",
    input_id: inputId,
    status: "running",
    attempts: 1,
    error: null,
    created_at: "2026-09-14T10:00:00Z",
    started_at: "2026-09-14T10:00:01Z",
    completed_at: null,
  });

  it("will not queue a second paid run of the same planner", async () => {
    useAgentJobs.mockReturnValue({ inFlight: [running("camp-1")], recentFailures: [] });
    show([planned({ built_at: null, objective: null })]);
    await open();
    expect(plan().getByRole("button", { name: "Run planner" })).toBeDisabled();
  });

  it("says the planner is working rather than that nobody is", async () => {
    // The list is where this shows: its production stage reads Planning,
    // where an unplanned campaign nobody is working on reads Awaiting plan.
    useParams.mockReturnValue({ clientId: "client-1" });
    useAgentJobs.mockReturnValue({ inFlight: [running("camp-1")], recentFailures: [] });
    show([planned({ built_at: null, objective: null })]);
    expect(await screen.findByText("Planning")).toBeInTheDocument();
    expect(screen.queryByText("Awaiting plan")).not.toBeInTheDocument();
  });

  it("only disables the campaign actually being planned", async () => {
    // A job in flight for a different campaign must not lock this one.
    useAgentJobs.mockReturnValue({ inFlight: [running("camp-OTHER")], recentFailures: [] });
    show([planned({ built_at: null, objective: null })]);
    await open();
    expect(plan().getByRole("button", { name: "Run planner" })).toBeEnabled();
  });

  it("ignores another agent's job that happens to be in flight", async () => {
    useAgentJobs.mockReturnValue({
      inFlight: [{ ...running("camp-1"), agent_key: "page_audit" }],
      recentFailures: [],
    });
    show([planned({ built_at: null, objective: null })]);
    await open();
    expect(plan().getByRole("button", { name: "Run planner" })).toBeEnabled();
  });
});

// New Campaign asks for a name and a one-line ask. The answer to "which
// campaign is worth running" is sitting in the client's own records — the
// offer strategy, the ICP, the money model, the competitor work — and nobody
// reads all of it before typing a campaign name.
describe("proposing a campaign", () => {
  const PROPOSAL = {
    name: "January full-arch diary fill",
    brief:
      "Fill the January consultation diary with full-arch patients, using the written plan assessment the offer strategy says nobody is using.",
  };

  it("creates a standalone organic campaign without an opportunity or unselected producers", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    fetchOpportunityApprovalStates.mockResolvedValue(new Map());
    from.mockImplementation(() => rows([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Campaign type" }), "standalone_organic");
    expect(screen.queryByRole("combobox", { name: "Approved market opportunity" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Campaign name" }), "Useful weekly advice");
    await userEvent.type(screen.getByRole("textbox", { name: "What this campaign is for" }), "Help local homeowners");
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_standalone_campaign_plan_v11",
      expect.objectContaining({ p_campaign_kind: "standalone_organic", p_paid_platform: null,
        p_offer_version_id: null, p_needs_landing_page: false,
        p_needs_sales_agent: false, p_needs_lead_magnet: false })));
    expect(rpc).not.toHaveBeenCalledWith("create_opportunity_campaign_plan_v11", expect.anything());
  });

  it("stores the paid destination and selected conversion modules for a standalone campaign", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation(() => rows([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Campaign type" }), "standalone_paid");
    await userEvent.type(screen.getByRole("textbox", { name: "Campaign name" }), "Local paid launch");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Paid platform" }), "meta");
    await userEvent.type(screen.getByRole("textbox", { name: "What this campaign is for" }), "Book local enquiries");
    await userEvent.click(screen.getByRole("checkbox", { name: "Landing page" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Lead magnet" }));
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_standalone_campaign_plan_v11",
      expect.objectContaining({ p_campaign_kind: "standalone_paid", p_paid_platform: "meta",
        p_needs_landing_page: true, p_needs_sales_agent: false,
        p_needs_lead_magnet: true })));
  });

  it("can plan a new campaign without generating content ideas", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation((table: string) => table === "client_content_pillars"
      ? rows([])
      : rows([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await chooseCampaignSources();
    await userEvent.type(screen.getByLabelText(/Campaign name/i), "Editor hiring");
    await userEvent.selectOptions(screen.getByLabelText(/Campaign route/i), "organic");
    await userEvent.type(screen.getByLabelText(/What this campaign is for/i), "Plan the campaign first");
    const toggle = screen.getByRole("checkbox", { name: /Generate content ideas with this plan/i });
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_opportunity_campaign_plan_v11", expect.objectContaining({
      p_opportunity_id: "opp-1", p_offer_version_id: "version-1",
      p_ideate_on_plan: false, p_acquisition_mode: "organic", p_pillar_ids: [],
    })));
    expect(rpc).not.toHaveBeenCalledWith("enqueue_agent_job", expect.anything());
  });

  it("passes the selected approved offer version to the planner campaign", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation(() => rows([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await chooseCampaignSources();
    await userEvent.type(screen.getByLabelText(/Campaign name/i), "Boiler acquisition");
    await userEvent.selectOptions(screen.getByLabelText(/Campaign route/i), "organic");
    await userEvent.type(screen.getByLabelText(/What this campaign is for/i), "Book inspections");
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_opportunity_campaign_plan_v11", expect.objectContaining({
      p_offer_version_id: "version-1", p_acquisition_mode: "organic",
    })));
  });

  it("holds new campaign creation when no opportunity has current approval", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    fetchOpportunityApprovalStates.mockResolvedValue(new Map());
    from.mockImplementation(() => rows([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await userEvent.type(screen.getByLabelText(/Campaign name/i), "Unapproved plan");
    await userEvent.selectOptions(screen.getByLabelText(/Campaign route/i), "organic");
    await userEvent.type(screen.getByLabelText(/What this campaign is for/i), "Do work too soon");
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));
    expect(await screen.findByText(/Choose a currently approved and ready market opportunity/i))
      .toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith("create_opportunity_campaign_plan_v11", expect.anything());
  });

  it("stores a paid Google route without applying Meta's campaign template", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation((table: string) => table === "client_content_pillars"
      ? rows([]) : rows([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await chooseCampaignSources();
    await userEvent.type(screen.getByLabelText(/Campaign name/i), "Search consults");
    await userEvent.selectOptions(screen.getByLabelText(/Campaign route/i), "paid");
    await userEvent.selectOptions(screen.getByLabelText(/Paid platform/i), "google");
    expect(screen.queryByLabelText(/Campaign template/i)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/What this campaign is for/i), "Book consultations from search");
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_opportunity_campaign_plan_v11", expect.objectContaining({
      p_acquisition_mode: "paid", p_paid_platform: "google",
    })));
    expect(rpc.mock.calls.find(([name]) => name === "create_opportunity_campaign_plan_v11")?.[1])
      .toHaveProperty("p_template", null);
  });

  it("creates a coordinated organic and Meta paid campaign with both route flags", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation(() => rows([]));
    rpc.mockResolvedValue({ data: [], error: null });
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await chooseCampaignSources();
    await userEvent.type(screen.getByLabelText(/Campaign name/i), "Combined launch");
    await userEvent.selectOptions(screen.getByLabelText(/Campaign route/i), "both");
    await userEvent.selectOptions(screen.getByLabelText(/Paid platform/i), "meta");
    await userEvent.type(screen.getByLabelText(/What this campaign is for/i), "Coordinate paid and organic");
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_opportunity_campaign_plan_v11", expect.objectContaining({
      p_acquisition_mode: "both", p_paid_platform: "meta",
    })));
    expect(rpc).not.toHaveBeenCalledWith("enqueue_agent_job", expect.anything());
  });

  async function openProposer() {
    useParams.mockReturnValue({ clientId: "client-1" });
    show();
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await userEvent.click(screen.getByRole("button", { name: "Generate with AI" }));
  }

  it("asks the runtime for a proposal and fills the form", async () => {
    callRuntime.mockResolvedValue({ draft: PROPOSAL });
    await openProposer();

    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() =>
      expect(callRuntime).toHaveBeenCalledWith("/admin/campaigns/draft", {
        clientId: "client-1",
        template: "",
        notes: "",
      }),
    );
    expect(await screen.findByDisplayValue(PROPOSAL.name)).toBeInTheDocument();
    expect(screen.getByDisplayValue(PROPOSAL.brief)).toBeInTheDocument();
  });

  it("generates from a blank box, because the strategy is already on file", async () => {
    // Unlike a hiring brief, where the operator knows things written down
    // nowhere, a campaign proposal has the records to work from.
    callRuntime.mockResolvedValue({ draft: PROPOSAL });
    await openProposer();
    expect(screen.getByRole("button", { name: "Generate" })).toBeEnabled();
  });

  it("sends the template the operator picked, and shows what it means", async () => {
    callRuntime.mockResolvedValue({ draft: PROPOSAL });
    await openProposer();

    // Both pickers are mounted: the form behind, the dialog in front.
    const dialog = within(screen.getByRole("dialog", { name: "Propose a campaign" }));
    await userEvent.selectOptions(dialog.getByLabelText(/Campaign template/i), "P3");
    // The choice explains itself rather than leaving a bare code on screen.
    expect(dialog.getByText(/Needs a sales agent/i)).toBeInTheDocument();
    expect(dialog.getByText(/Stranger → Identified/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() =>
      expect(callRuntime).toHaveBeenCalledWith("/admin/campaigns/draft", {
        clientId: "client-1",
        template: "P3",
        notes: "",
      }),
    );
  });

  it("carries the template into the form, so the brief and the template agree", async () => {
    callRuntime.mockResolvedValue({ draft: PROPOSAL });
    await openProposer();
    await userEvent.selectOptions(
      within(screen.getByRole("dialog", { name: "Propose a campaign" })).getByLabelText(
        /Campaign template/i,
      ),
      "P3",
    );
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));

    // The dialog closes; the form behind it is now on the same template.
    expect(await screen.findByDisplayValue(PROPOSAL.name)).toBeInTheDocument();
    const picker = screen.getByLabelText(/Campaign template \(optional\)/i) as HTMLSelectElement;
    expect(picker.value).toBe("P3");
  });

  it("does not offer pillars to a client that has none", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation((table: string) =>
      table === "client_content_pillars"
        ? { select: () => ({ eq: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) }) }
        : rows([planned()]),
    );
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    expect(await screen.findByLabelText(/Campaign name/i)).toBeInTheDocument();
    expect(screen.queryByText(/Content pillars \(optional\)/i)).not.toBeInTheDocument();
  });

  // The sourced creator is one transaction: a rejected pillar rolls the
  // campaign and planner queue back together.
  it("shows a sourced-creation refusal when a selected pillar cannot be attached", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation((table: string) => {
      if (table === "client_content_pillars") {
        return rows([{ id: "pil-1", name: "Honest proof", target_share: 100 }]);
      }
      return rows([planned()]);
    });
    rpc.mockImplementation((name: string) => name === "create_opportunity_campaign_plan_v11"
      ? Promise.resolve({ data: null, error: { message: "pillar write failed" } })
      : Promise.resolve({ data: [], error: null }));

    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    await chooseCampaignSources();
    await userEvent.type(await screen.findByLabelText(/Campaign name/i), "Winter push");
    await userEvent.selectOptions(screen.getByLabelText(/Campaign route/i), "organic");
    await userEvent.type(screen.getByLabelText(/What this campaign is for/i), "Fill the diary");
    await userEvent.click(screen.getByRole("checkbox", { name: /Honest proof/i }));
    await userEvent.click(screen.getByRole("button", { name: "Plan it" }));

    await waitFor(() => expect(rpc).toHaveBeenCalledWith("create_opportunity_campaign_plan_v11",
      expect.objectContaining({ p_pillar_ids: ["pil-1"] })));
    expect(rpc).not.toHaveBeenCalledWith("enqueue_agent_job", expect.anything());
    expect(await screen.findByText(/pillar write failed/i)).toBeInTheDocument();
  });

  // A failed load must not look like "this client has no pillars": somebody
  // would plan without them believing there were none to pick.
  it("says so when the pillars could not be loaded", async () => {
    useParams.mockReturnValue({ clientId: "client-1" });
    from.mockImplementation((table: string) =>
      table === "client_content_pillars"
        ? {
            select: () => ({
              eq: () => ({
                eq: () => ({ order: () => Promise.resolve({ data: null, error: { message: "boom" } }) }),
              }),
            }),
          }
        : rows([planned()]),
    );
    render(<CampaignExecutionPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /New Campaign/i }));
    expect(await screen.findByText(/Could not load this client/i)).toBeInTheDocument();
  });

  it("sends the steer when there is one", async () => {
    callRuntime.mockResolvedValue({ draft: PROPOSAL });
    await openProposer();
    await userEvent.type(screen.getByLabelText(/Anything to steer it/i), "Push the January diary.");
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() =>
      expect(callRuntime).toHaveBeenCalledWith("/admin/campaigns/draft", {
        clientId: "client-1",
        template: "",
        notes: "Push the January diary.",
      }),
    );
  });

  it("shows the runtime's refusal and stays open to try again", async () => {
    callRuntime.mockRejectedValue(new Error("The ask names a budget."));
    await openProposer();
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/names a budget/i);
    expect(screen.getByLabelText(/Anything to steer it/i)).toBeInTheDocument();
  });
});

describe("deleting a campaign", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("deletes through delete_client_campaign and names the cascade in confirm", async () => {
    // Pattern A: intentional RPC delete. Confirm copy must make cascade
    // consequences obvious — ideas, briefs and assets go; pages/agents stay.
    show([planned()], READY);
    await open();
    const confirmSpy = vi.mocked(window.confirm);
    rpc.mockImplementation((name: string) => {
      if (name === "campaign_readiness") return Promise.resolve({ data: READY, error: null });
      if (name === "delete_client_campaign") {
        return Promise.resolve({
          data: [{ deleted_ideas: 2, deleted_briefs: 1, deleted_assets: 1 }],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    // The page asks in its own dialog now, so the cascade is named on screen
    // rather than in a browser prompt nobody can style or read back.
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Confirm campaign action" });
    expect(dialog).toHaveTextContent(/campaign ideas/i);
    expect(dialog).toHaveTextContent(/briefs/i);
    expect(dialog).toHaveTextContent(/generated assets/i);
    expect(dialog).toHaveTextContent(/Linked landing pages and sales agents remain/i);
    expect(confirmSpy).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("delete_client_campaign", { p_campaign_id: "camp-1" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/Deleted "Winter full-arch push"/i);
  });

  it("asks first, and does nothing if the answer is no", async () => {
    show([planned()], READY);
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: "Action buttons" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(rpc).not.toHaveBeenCalledWith("delete_client_campaign", expect.anything()),
    );
  });

  it("surfaces a permission refusal rather than pretending it worked", async () => {
    show([planned()], READY);
    await open();
    rpc.mockImplementation((name: string) => {
      if (name === "campaign_readiness") return Promise.resolve({ data: READY, error: null });
      return Promise.resolve({
        data: null,
        error: { message: "Only an admin can delete a campaign." },
      });
    });
    await press("Delete");
    expect(await screen.findByRole("alert")).toHaveTextContent(/Only an admin can delete a campaign/i);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

// Launch, Run planner and Clone were on every card in the old page, then only
// on a campaign's own page for a while. Reading down the list and acting on
// what you see is how this screen is used.
describe("acting on a campaign from the list", () => {
  beforeEach(() => useParams.mockReturnValue({ clientId: "client-1" }));

  async function rowActions(row = 0) {
    await userEvent.click((await screen.findAllByRole("button", { name: "Actions" }))[row]!);
    return within(screen.getByRole("group", { name: "Campaign actions" }));
  }

  it("offers the same five actions a campaign's own page does", async () => {
    show([planned()], READY);
    const actions = await rowActions();
    expect(actions.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Archive", "Delete", "Run planner", "Launch", "Clone to another route",
    ]);
  });

  it("opens one row's actions at a time", async () => {
    show([planned(), planned({ id: "camp-2", name: "Spring whitening" })], READY);
    await rowActions(0);
    expect(screen.getAllByRole("group", { name: "Campaign actions" })).toHaveLength(1);
    await rowActions(1);
    expect(screen.getAllByRole("group", { name: "Campaign actions" })).toHaveLength(1);
  });

  it("launches a ready campaign, through the same confirmation", async () => {
    show([planned()], READY);
    const actions = await rowActions();
    await userEvent.click(actions.getByRole("button", { name: "Launch" }));
    expect(screen.getByRole("dialog", { name: "Confirm campaign action" }))
      .toHaveTextContent("This changes its status to live.");
    expect(rpc).not.toHaveBeenCalledWith("launch_campaign", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(rpc).toHaveBeenCalledWith("launch_campaign", { p_campaign_id: "camp-1" });
  });

  it("refuses to launch from the list exactly where the campaign's page would", async () => {
    // The gating is the campaign's, not the view's: an unready campaign and a
    // paid route are both refused here for the reasons they are refused there.
    show([planned()], NOT_READY);
    expect((await rowActions()).getByRole("button", { name: "Launch" })).toBeDisabled();
    expect(screen.getByText(/New routes require version-bound human approval/)).toBeInTheDocument();
  });

  it("queues the planner for the row it was pressed on", async () => {
    show([planned({ built_at: null, objective: null }), planned({ id: "camp-2", name: "Spring whitening" })]);
    const actions = await rowActions(0);
    await userEvent.click(actions.getByRole("button", { name: "Run planner" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(rpc).toHaveBeenCalledWith("enqueue_agent_job", {
      p_agent_key: "campaign_plan",
      p_client_id: "client-1",
      p_input_table: "client_campaigns",
      p_input_id: "camp-1",
    });
  });

  it("will not queue a planner already running for that campaign", async () => {
    useAgentJobs.mockReturnValue({
      inFlight: [{ id: "job-1", agent_key: "campaign_plan", input_id: "camp-1", status: "running",
        attempts: 1, error: null, created_at: "2026-10-29T10:00:00Z",
        started_at: "2026-10-29T10:00:01Z", completed_at: null }],
      recentFailures: [],
    });
    show([planned({ built_at: null, objective: null })]);
    expect((await rowActions()).getByRole("button", { name: "Run planner" })).toBeDisabled();
  });

  it("clones into another route from the list", async () => {
    show([planned()], READY);
    rpc.mockImplementation((name: string) => name === "clone_campaign_for_route"
      ? Promise.resolve({ data: "new-paid", error: null })
      : Promise.resolve({ data: READY, error: null }));
    const actions = await rowActions();
    await userEvent.click(actions.getByRole("button", { name: "Clone to another route" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "New route" }), "paid");
    await userEvent.selectOptions(screen.getByLabelText(/Paid platform/i), "meta");
    await userEvent.click(screen.getByRole("button", { name: "Create separate campaign" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("clone_campaign_for_route", {
      p_source_campaign_id: "camp-1",
      p_target_mode: "paid",
      p_paid_platform: "meta",
      p_name: "Winter full-arch push · New route",
    }));
  });
});

describe("the plan review gate", () => {
  it("says a planned campaign has not been reviewed", async () => {
    // save_campaign_plan_* sets built_at itself, so before migration 309 the
    // planner marked its own work approved and nothing stood between a
    // model's plan and the pages and agents it causes.
    show([planned()]);
    expect(await screen.findByText("This plan has not been reviewed")).toBeInTheDocument();
    expect(
      screen.getByText(/Nothing is built from a plan until a person has read it/),
    ).toBeInTheDocument();
  });

  it("approves the plan by id, and records an optional note", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    show([planned()]);
    await userEvent.click(await screen.findByRole("button", { name: "Approve this plan" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Review note (optional)" }), "Budget matches what we agreed.");
    await userEvent.click(screen.getByRole("button", { name: /^Approve plan$/ }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("approve_campaign_plan_v6", {
        p_campaign_id: "camp-1",
        p_note: "Budget matches what we agreed.",
      }),
    );
  });

  it("sends no note when none is given", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    show([planned()]);
    await userEvent.click(await screen.findByRole("button", { name: "Approve this plan" }));
    await userEvent.click(screen.getByRole("button", { name: /^Approve plan$/ }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("approve_campaign_plan_v6", { p_campaign_id: "camp-1" }),
    );
  });

  it("shows an approved plan as approved, with its note", async () => {
    show([planned({
      plan_approved_at: "2026-11-05T09:00:00Z",
      plan_approved_fingerprint: "abc",
      plan_review_note: "Budget matches what we agreed.",
    })]);
    expect(await screen.findByText("Plan approved")).toBeInTheDocument();
    expect(screen.getByText(/Budget matches what we agreed\./)).toBeInTheDocument();
    // Re-approvable, because correcting a plan withdraws its approval and the
    // corrected plan has to be read again.
    expect(screen.getByRole("button", { name: "Approve again" })).toBeInTheDocument();
  });

  // Not tested here: that a refusal renders. The approval uses the panel's
  // existing setProblem path, shared with provision and launch, and proving a
  // mechanism I did not write was costing more than it was worth. What the
  // refusals SAY is covered where they are raised -- the PGlite test asserts
  // "has not been reviewed" and "changed after it was approved" against real
  // Postgres.
  it("offers nothing to review on a campaign with no plan", async () => {
    show([planned({ built_at: null, objective: null })]);
    await screen.findByText("Winter full-arch push");
    expect(screen.queryByText("This plan has not been reviewed")).not.toBeInTheDocument();
  });

});

describe("sweeping a plan into work", () => {
  const approved = (over: Record<string, unknown> = {}) => planned({
    plan_approved_at: "2026-11-05T09:00:00Z",
    plan_approved_fingerprint: "abc",
    ...over,
  });

  it("offers one Generate Assets action for an approved typed campaign", async () => {
    show([approved({ campaign_kind: "standalone_organic", acquisition_mode: "organic",
      needs_landing_page: false, needs_sales_agent: false, needs_lead_magnet: false })]);
    await open();
    expect(plan().queryByRole("button", { name: "Generate campaign assets" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Organic" }));
    await userEvent.click(await screen.findByRole("button", { name: "Generate campaign assets" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("request_campaign_sweep_v6",
      { p_campaign_id: "camp-1" }));
    expect(rpc).not.toHaveBeenCalledWith("create_workflow_run", expect.anything());
  });

  it("queues only the campaign magnet from the Lead Magnet tab", async () => {
    show([approved({ campaign_kind: "standalone_organic", acquisition_mode: "organic",
      needs_lead_magnet: true })]);
    await open();
    await userEvent.click(screen.getByRole("tab", { name: "Lead Magnet" }));
    await userEvent.click(screen.getByRole("button", { name: "Build lead magnet" }));
    expect(rpc).toHaveBeenCalledWith("request_campaign_magnet_build_v12", { p_campaign_id: "camp-1" });
    expect(rpc).not.toHaveBeenCalledWith("request_campaign_sweep_v6", expect.anything());
  });

  it("will not sweep an unreviewed plan, and says why", async () => {
    // A sweep is the moment a plan becomes work, so 309's gate is exactly what
    // it has to respect. The button says so rather than letting a person press
    // it and read a refusal.
    show([planned()]);
    await open();
    expect(await plan().findByRole("button", { name: "Sweep into work" })).toBeDisabled();
    expect(plan().getByText(/Approve the plan first/)).toBeInTheDocument();
  });

  it("queues the sweep by campaign id, and nothing else", async () => {
    // Deliberately not create_workflow_run: that needs service_role, and a
    // definer function does not change auth.role(), so the browser cannot
    // compose a run however the function is declared. It asks; the runtime
    // composes.
    show([approved()]);
    await open();
    await userEvent.click(await plan().findByRole("button", { name: "Sweep into work" }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("request_campaign_sweep_v6", { p_campaign_id: "camp-1" }),
    );
    expect(rpc).not.toHaveBeenCalledWith("create_workflow_run", expect.anything());
    expect(rpc).not.toHaveBeenCalledWith("add_workflow_agent_step", expect.anything());
  });

  it("says how many pieces the chain will cover", async () => {
    show([approved({ content_count: 1 })]);
    await open();
    expect(await plan().findByText(/1 piece\b/)).toBeInTheDocument();
  });

  it("will not queue a second while one is in flight", async () => {
    // request_campaign_sweep_v6 refuses a concurrent sweep anyway; this is so
    // the button says so before it is pressed. Read from the job queue rather
    // than local state, so it survives a reload and is still right when the
    // sweep was started from somewhere else.
    useAgentJobs.mockReturnValue({
      inFlight: [{ agent_key: "campaign_sweep", input_id: "camp-1", status: "queued" }],
      recentFailures: [],
    });
    show([approved()]);
    await open();
    expect(await plan().findByRole("button", { name: "Sweeping…" })).toBeDisabled();
    expect(plan().getByText(/A sweep of this campaign is queued/)).toBeInTheDocument();
  });

  it("is not confused by a sweep of a different campaign", async () => {
    useAgentJobs.mockReturnValue({
      inFlight: [{ agent_key: "campaign_sweep", input_id: "camp-other", status: "queued" }],
      recentFailures: [],
    });
    show([approved()]);
    await open();
    expect(await plan().findByRole("button", { name: "Sweep into work" })).toBeEnabled();
  });

  it("offers no sweep on a campaign with no plan", async () => {
    show([planned({ built_at: null, objective: null })]);
    await screen.findByText("Winter full-arch push");
    expect(screen.queryByText("Sweep into work")).not.toBeInTheDocument();
  });
});
