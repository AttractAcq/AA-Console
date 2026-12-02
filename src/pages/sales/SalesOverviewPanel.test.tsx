import { createElement } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, rpc, useParams, getUser, callRuntime } = vi.hoisted(() => ({
  callRuntime: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  useParams: vi.fn(),
  getUser: vi.fn(),
}));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    from,
    rpc,
    auth: { getUser },
    // The activity bar subscribes to job changes; nothing here tests realtime.
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: vi.fn(),
  },
}));
vi.mock("react-router-dom", () => ({
  useParams,
  // Link renders as an anchor so tests can still find navigation by role.
  Link: ({ to, children, ...rest }: { to: string; children?: unknown }) =>
    createElement("a", { href: to, ...rest }, children as never),
}));
vi.mock("../../lib/callRuntime", () => ({ callRuntime }));

import { SalesOverviewPanel } from "./SalesOverviewPanel";
import { liveStateOf, sinceLabel } from "./liveState";

type Conv = Partial<{
  id: string;
  sales_agent_id: string;
  contact_name: string | null;
  contact_email: string | null;
  qualified: boolean;
  handed_over: boolean;
  outcome: string | null;
  lead_id: string | null;
  archive_match_lead_id: string | null;
  archive_match_snapshot: { contact_name?: string | null; contact_email?: string | null; contact_phone?: string | null } | null;
  started_at: string;
}>;

type Job = { status: string; input_id: string | null; created_at: string };

const built = (over: Record<string, unknown> = {}) => ({
  id: "sa-1",
  name: "Consult Qualifier",
  purpose: "Qualify and book full-arch consults",
  status: "live",
  role: "inbound_qualifier",
  page_id: "page-1",
  greeting: "Are you looking into replacing several teeth, or just one?",
  system_prompt: "You are the front desk for a dental practice.",
  qualification: [
    { question: "How long has this been bothering you?", why: "urgency", good_answer: "years", disqualifier: "just curious" },
    { question: "What have you already tried?", why: "history", good_answer: "a plate", disqualifier: "nothing" },
    { question: "Who else is part of this decision?", why: "authority", good_answer: "just me", disqualifier: "unsure" },
  ],
  objections: [{ objection: "It is too expensive", response: "Compare it to what it replaces" }],
  booking_rule: "Book once they confirm they can attend in person.",
  escalation_rule: "Hand over on any clinical question or complaint.",
  guardrails: "Never quote a price. Never promise it is painless.",
  built_at: "2026-09-08T10:00:00Z",
  approved_at: null,
  approved_by: null,
  approved_request_id: null,
  created_at: "2026-09-08T09:00:00Z",
  ...over,
});

const conv = (over: Conv = {}): Conv => ({
  id: "c-1",
  sales_agent_id: "sa-1",
  contact_name: "Thandi M",
  contact_email: "thandi@example.com",
  qualified: false,
  handed_over: false,
  outcome: null,
  lead_id: null,
  archive_match_lead_id: null,
  archive_match_snapshot: null,
  started_at: new Date().toISOString(),
  ...over,
});

const update = vi.fn();
const eq = vi.fn();

function show(agents: unknown[] = [built()], convs: Conv[] = [], jobs: Job[] = [], campaignId?: string) {
  const chain = {
    eq,
    then: (r: (v: { error: null }) => unknown) => Promise.resolve({ error: null }).then(r),
  };
  eq.mockReturnValue(chain);
  update.mockReturnValue(chain);
  from.mockImplementation((table: string) => {
    // agent_jobs is read twice with different column sets: this panel asks for
    // input_id so a build maps to its own agent, while the activity bar asks
    // for agent_key. Answering both from one array crashes the bar, so branch
    // on the select rather than on the table.
    let forActivityBar = false;
    const data = () => {
      if (table === "client_sales_agents") return agents;
      if (table === "client_pages") return [{ id: "page-1", title: "Consult page" }];
      if (table === "sales_agent_conversations") return convs;
      if (table === "campaign_artifacts") return campaignId ? [{ sales_agent_id: "sa-1" }] : [];
      return forActivityBar ? [] : jobs;
    };
    const chain = {
      select: (cols: string) => {
        forActivityBar = cols.includes("agent_key");
        return chain;
      },
      eq: () => chain,
      is: () => chain,
      order: () => chain,
      limit: () => Promise.resolve({ data: data() }),
      update,
      then: (r: (v: { data: unknown }) => unknown) => Promise.resolve({ data: data() }).then(r),
    };
    return chain;
  });
  return render(<SalesOverviewPanel campaignId={campaignId} campaignName={campaignId ? "Winter push" : undefined} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockImplementation((name: string) => Promise.resolve({
    data: name === "list_archived_dm_returns_v11" ? [] : null, error: null,
  }));
  useParams.mockReturnValue({ clientId: "client-1" });
  getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
});

it("links a sales agent built from Campaign Factory to that campaign", async () => {
  show([], [], [], "campaign-1");
  const originalFrom = from.getMockImplementation()!;
  const link = vi.fn(() => Promise.resolve({ error: null }));
  from.mockImplementation((table: string) => table === "client_sales_agents"
    ? { ...originalFrom(table), insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: { id: "new-agent" }, error: null }) }) }) }
    : table === "campaign_artifacts" ? { ...originalFrom(table), insert: link } : originalFrom(table));
  rpc.mockResolvedValue({ error: null });
  await userEvent.click(screen.getByRole("button", { name: "Build Sales Agent" }));
  expect(screen.getByLabelText("Campaign")).toHaveValue("campaign-1");
  await userEvent.type(screen.getByRole("textbox", { name: "Agent name" }), "Winter setter");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "What surface is this agent for" }), "appointment_setter");
  await userEvent.type(screen.getByRole("textbox", { name: "What this agent is for" }), "Book consultations");
  await userEvent.click(screen.getByRole("button", { name: "Build" }));
  await waitFor(() => expect(link).toHaveBeenCalledWith({
    campaign_id: "campaign-1", client_id: "client-1", kind: "sales_agent", sales_agent_id: "new-agent",
  }));
});

describe("finishing a campaign's sales agent", () => {
  const openActions = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Actions" }));
    return screen.getByRole("dialog", { name: /Actions for/ });
  };

  it("names what stops public-use review instead of offering it, for a built draft with no page", async () => {
    show([built({ status: "draft", page_id: null })], [], [], "campaign-1");
    const dialog = await openActions();
    expect(within(dialog).queryByRole("button", { name: "Request public-use review" })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Attach the page it answers on first/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Attach page" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Go live" })).toBeDisabled();
  });

  it("puts a built agent with a page live from the campaign", async () => {
    show([built({ status: "draft" })], [], [], "campaign-1");
    const dialog = await openActions();
    expect(within(dialog).getByText(/Put it live first/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Go live" }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "live" }));
  });

  it("offers public-use review once the agent is live on a page", async () => {
    show([built({ status: "live" })], [], [], "campaign-1");
    const dialog = await openActions();
    expect(within(dialog).getByRole("button", { name: "Request public-use review" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Retire" })).toBeInTheDocument();
  });

  it("does not offer to move an approved agent to another page", async () => {
    show([built({ approved_at: "2026-09-15T12:00:00Z", approved_request_id: "r-1" })], [], [], "campaign-1");
    const dialog = await openActions();
    expect(within(dialog).queryByRole("button", { name: /Attach page|Change page/ })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Revoke approval" })).toBeInTheDocument();
  });
});

it("shows only agents linked to the campaign with their build and approval state", async () => {
  show([built(), built({ id: "sa-2", name: "Other campaign agent" })], [], [], "campaign-1");
  expect(await screen.findByText("Consult Qualifier")).toBeInTheDocument();
  expect(screen.queryByText("Other campaign agent")).not.toBeInTheDocument();
  expect(screen.getByText(/Public approval: not approved/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Build Sales Agent" })).toBeInTheDocument();
});

describe("liveStateOf", () => {
  it("puts a job in flight above everything else, because the card is about to change", () => {
    expect(liveStateOf({ status: "live", built_at: "x" }, { status: "running" }).kind).toBe("building");
    expect(liveStateOf({ status: "draft", built_at: null }, { status: "queued" }).kind).toBe("building");
  });

  it("does not call an agent live when its build failed and it was never built", () => {
    // "Live" here would be the card lying about the only thing it is for.
    const state = liveStateOf({ status: "live", built_at: null }, { status: "failed" });
    expect(state.kind).toBe("failed");
    expect(state.label).toBe("Build failed");
  });

  it("says an unbuilt agent is unbuilt even with no job to explain it", () => {
    expect(liveStateOf({ status: "draft", built_at: null }, undefined).kind).toBe("unbuilt");
  });

  it("distinguishes a draft from a live agent once it is built", () => {
    expect(liveStateOf({ status: "live", built_at: "x" }, undefined).kind).toBe("live");
    expect(liveStateOf({ status: "live", built_at: "x" }, undefined).label).toMatch(
      /not approved/i,
    );
    expect(liveStateOf({ status: "draft", built_at: "x" }, undefined).label).toMatch(
      /not answering anyone/i,
    );
    expect(liveStateOf({ status: "retired", built_at: "x" }, undefined).kind).toBe("retired");
  });

  it("splits live from live-and-approved, because approval is a signature not a status", () => {
    expect(
      liveStateOf({ status: "live", built_at: "x", approved_at: "2026-09-15T12:00:00Z",
        approved_request_id: "request-1" }, undefined),
    ).toEqual({ kind: "approved", label: "Live — Inbox approved" });
    expect(liveStateOf({ status: "live", built_at: "x",
      approved_at: "2026-09-15T12:00:00Z" }, undefined))
      .toEqual({ kind: "approved", label: "Live — legacy approval" });
    expect(liveStateOf({ status: "live", built_at: "x", approved_at: null }, undefined)).toEqual({
      kind: "live",
      label: "Live — not approved",
    });
    // A draft can be approved without going live; the badge stays draft.
    expect(
      liveStateOf({ status: "draft", built_at: "x", approved_at: "2026-09-15T12:00:00Z" }, undefined)
        .kind,
    ).toBe("draft");
  });

  it("keeps a completed job from being read as still building", () => {
    expect(liveStateOf({ status: "live", built_at: "x" }, { status: "completed" }).kind).toBe("live");
  });
});

describe("sinceLabel", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  it("reads in the unit a person would use", () => {
    expect(sinceLabel("2026-09-08T11:59:30Z", now)).toBe("just now");
    expect(sinceLabel("2026-09-08T11:30:00Z", now)).toBe("30m ago");
    expect(sinceLabel("2026-09-08T09:00:00Z", now)).toBe("3h ago");
    expect(sinceLabel("2026-09-05T12:00:00Z", now)).toBe("3d ago");
  });
  it("says never rather than showing an invalid date", () => {
    expect(sinceLabel(null, now)).toBe("never");
  });
});

describe("the overview grid", () => {
  it("shows archived-contact sales conversations awaiting identity review", async () => {
    rpc.mockImplementation((name: string) => name === "archived_return_batch_review_packet_v11"
      ? Promise.resolve({ data: {
        archived_lead_id: "archived-1", archived_name: "Archived original",
        source_hash: "b".repeat(64), source_count: 1, dm_count: 0,
        decision_state: "single_source", blocker: "One source is pending.",
        sources: [{ kind: "sales_agent", conversation_id: "c-1", source_hash: "a".repeat(64) }], dms: [],
      }, error: null })
      : name === "sales_agent_return_review_packet_v11"
      ? Promise.resolve({ data: {
        source_hash: "a".repeat(64), conversation_id: "c-1", archived_lead_id: "archived-1",
        archived_name: "Archived original", archived_email: "original@example.invalid",
        archived_phone: null, archived_source: "sales_agent", archived_at: "2026-11-01T00:00:00Z",
        matched: { contact_name: "Original contact", contact_email: "original@example.invalid",
          outcome: "Original inquiry" }, current_name: "Updated contact",
        current_email: "original@example.invalid", current_phone: null,
        current_outcome: "Later inquiry",
      }, error: null })
      : Promise.resolve({ data: "resolved-lead", error: null }));
    show([built()], [conv({ archive_match_lead_id: "archived-1", lead_id: null,
      contact_name: "Updated contact",
      archive_match_snapshot: { contact_name: "Original contact", contact_email: "original@example.invalid" } })]);
    expect(await screen.findByText(/1 archived-contact return awaiting identity review/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByText(/archived contact — identity review needed/)).toBeInTheDocument();
    expect(screen.getByText(/Match-time contact: Original contact/)).toHaveTextContent("original@example.invalid");
    await userEvent.click(screen.getByRole("button", { name: "Review archived contact" }));
    expect(await screen.findByText(/Archived record: Archived original/)).toBeInTheDocument();
    expect(screen.getByText(/Current conversation contact: Updated contact/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Reviewed outcome" }), "recover");
    await userEvent.type(screen.getByRole("textbox", { name: "Reason for this decision" }), "Reviewed exact identity");
    await userEvent.click(screen.getByRole("button", { name: "Record AAL2 decision" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("resolve_sales_agent_return_v11",
      expect.objectContaining({ p_conversation_id: "c-1", p_action: "recover",
        p_expected_hash: "a".repeat(64) })));
  });
  it("shows related arrivals and withholds the sales decision for a grouped return", async () => {
    rpc.mockImplementation((name: string) => name === "archived_return_batch_review_packet_v11"
      ? Promise.resolve({ data: {
        archived_lead_id: "archived-1", archived_name: "Archived original",
        source_hash: "b".repeat(64), source_count: 2, dm_count: 0,
        decision_state: "grouped_hold", blocker: "All arrivals need one exact coordinated AAL2 identity decision.",
        sources: [
          { kind: "sales_agent", conversation_id: "c-1", current_name: "Updated contact",
            source_hash: "a".repeat(64) },
          { kind: "form", submission_id: "s-2", submitted_name: "Form arrival",
            submitted_email: "form@example.invalid", consent_wording: "I agree to a reply",
            source_snapshot: { purpose: "page_form", source_channel: "organic" },
            source_hash: "c".repeat(64) },
        ], dms: [],
      }, error: null }) : name === "resolve_archived_return_batch_v11"
        ? Promise.resolve({ data: "resolved-lead", error: null })
        : Promise.resolve({ data: null, error: null }));
    show([built()], [conv({ archive_match_lead_id: "archived-1", lead_id: null,
      archive_match_snapshot: { contact_name: "Original contact" } })]);
    await screen.findByText(/1 archived-contact return awaiting identity review/);
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await userEvent.click(screen.getByRole("button", { name: "Review archived contact" }));
    expect(await screen.findByRole("dialog", { name: "Related archived-contact arrivals" })).toBeInTheDocument();
    expect(screen.getByText("Form arrival")).toBeInTheDocument();
    expect(screen.getByText(/Consent: I agree to a reply/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Reviewed outcome" }), "new_lead");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Primary source for attribution" }), "form:s-2");
    await userEvent.type(screen.getByRole("textbox", { name: "Reason for this decision" }),
      "These arrivals are one new relationship");
    await userEvent.click(screen.getByRole("button", { name: "Record grouped AAL2 decision" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("resolve_archived_return_batch_v11",
      expect.objectContaining({ p_archived_lead_id: "archived-1", p_action: "new_lead",
        p_primary_kind: "form", p_primary_id: "s-2" })));
    expect(rpc).not.toHaveBeenCalledWith("sales_agent_return_review_packet_v11", expect.anything());
  });
  it("shows a card per agent with what it has actually done", async () => {
    show(
      [built()],
      [
        conv({ id: "c-1", qualified: true, lead_id: "lead-1" }),
        conv({ id: "c-2", qualified: false, lead_id: "lead-2" }),
        conv({ id: "c-3", qualified: false, lead_id: null }),
      ],
    );
    expect(await screen.findByText("Consult Qualifier")).toBeInTheDocument();
    expect(screen.getByText("Inbound qualifier")).toBeInTheDocument();
    const card = screen.getByText("Consult Qualifier").closest("div") as HTMLElement;
    const cell = (label: string) =>
      within(card.parentElement as HTMLElement).getByText(label).parentElement?.textContent;
    // Talked to 3, qualified 1, leads 2 — three different questions.
    expect(cell("Talked to")).toContain("3");
    expect(cell("Qualified")).toContain("1");
    expect(cell("Leads")).toContain("2");
  });

  it("calls out a live agent that has not spoken to anyone, which a zero alone would hide", async () => {
    show([built({ status: "live" })], []);
    expect(await screen.findByText(/live, but has not spoken to anyone yet/i)).toBeInTheDocument();
  });

  it("shows a build in flight against the agent it belongs to, not the others", async () => {
    show(
      [built({ id: "sa-1", built_at: null, name: "Being built" }), built({ id: "sa-2", name: "Already built" })],
      [],
      [{ status: "running", input_id: "sa-1", created_at: "2026-09-08T11:00:00Z" }],
    );
    expect(await screen.findByText("Building…")).toBeInTheDocument();
    // Exactly one card claims to be building.
    expect(screen.getAllByText("Building…")).toHaveLength(1);
    expect(screen.getByText("Live — not approved")).toBeInTheDocument();
  });

  it("shows an empty state when nothing has been built", async () => {
    show([]);
    expect(await screen.findByText(/no sales agents built yet/i)).toBeInTheDocument();
  });
});

describe("putting an agent live", () => {
  it("offers Go live on a draft and Retire on a live one, never both", async () => {
    show([built({ status: "draft" })]);
    expect(await screen.findByRole("button", { name: "Go live" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retire" })).not.toBeInTheDocument();
  });

  it("writes the new status when an agent is put live", async () => {
    show([built({ status: "draft" })]);
    await userEvent.click(await screen.findByRole("button", { name: "Go live" }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ status: "live" }));
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty("approved_at");
    expect(await screen.findByText(/is live/i)).toBeInTheDocument();
  });
});

describe("opening an agent", () => {
  it("leads with what the agent may never say, above the script", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    // Assert both are present before comparing positions: indexOf returns -1
    // for a missing heading, which would make the ordering pass vacuously.
    expect(headings).toContain("Never says");
    expect(headings).toContain("Qualification");
    expect(headings.indexOf("Never says")).toBeLessThan(headings.indexOf("Qualification"));
  });

  it("numbers the qualification questions in the order they are asked", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("1. How long has this been bothering you?")).toBeInTheDocument();
    expect(dialog.getByText("3. Who else is part of this decision?")).toBeInTheDocument();
  });

  it("shows the conversations this agent had, and only this agent's", async () => {
    show([built()], [conv({ id: "c-1", contact_name: "Thandi M" }), conv({ id: "c-9", sales_agent_id: "other", contact_name: "Someone Else" })]);
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Thandi M")).toBeInTheDocument();
    expect(dialog.queryByText("Someone Else")).not.toBeInTheDocument();
  });

  it("says why the conversation list is empty rather than implying failure", async () => {
    show([built()], []);
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    expect(
      within(screen.getByRole("dialog")).getByText(/once this agent is answering visitors/i),
    ).toBeInTheDocument();
  });
});

describe("approving an agent for public use", () => {
  it("shows approval state on a built card, and not on an unbuilt one", async () => {
    show([
      built({ id: "sa-1", name: "Ready" }),
      built({ id: "sa-2", name: "Still writing", built_at: null, status: "draft" }),
    ]);
    expect(await screen.findByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("Not approved for public use")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Request public-use review" })).toHaveLength(1);
  });

  it("distinguishes live-unapproved from live-approved on the card", async () => {
    show([
      built({ id: "sa-1", name: "Waiting", approved_at: null }),
      built({
        id: "sa-2",
        name: "Signed off",
        approved_at: "2026-09-15T12:00:00Z",
        approved_by: "user-1",
        approved_request_id: "request-1",
      }),
    ]);
    expect(await screen.findByText("Live — not approved")).toBeInTheDocument();
    expect(screen.getByText("Live — Inbox approved")).toBeInTheDocument();
    expect(screen.getByText("Inbox approved for public use")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revoke approval" })).toBeInTheDocument();
  });

  it("does not write approval until the operator confirms, and the confirm shows the script", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Request public-use review" }));
    expect(update).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "Request public-use review" });
    expect(dialog).toHaveTextContent("Consult Qualifier");
    expect(dialog).toHaveTextContent("Are you looking into replacing several teeth, or just one?");
    expect(dialog).toHaveTextContent("How long has this been bothering you?");
    expect(dialog).toHaveTextContent("It is too expensive");
    expect(dialog).toHaveTextContent("Never quote a price");
  });

  it("requests an exact-script Inbox decision without writing a signature", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Request public-use review" }));
    const dialog = await screen.findByRole("dialog", { name: "Request public-use review" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Send to Approval Inbox" }));
    expect(rpc).toHaveBeenCalledWith("request_sales_agent_public_use_v6", { p_agent_id: "sa-1" });
    expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ approved_at: expect.anything() }));
    expect(await screen.findByText(/sent to Approval Inbox/i)).toBeInTheDocument();
  });

  it("offers approve from the detail drawer as well as the card", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    const drawer = within(screen.getByRole("dialog", { name: "Consult Qualifier" }));
    expect(drawer.getByText(/not approved for public use/i)).toBeInTheDocument();
    expect(drawer.getByRole("button", { name: "Request public-use review" })).toBeInTheDocument();
  });
});

describe("revoking approval", () => {
  it("requests AAL2 revocation from the source owner with a reason", async () => {
    show([
      built({
        approved_at: "2026-09-15T12:00:00Z",
        approved_by: "user-1",
      }),
    ]);
    await userEvent.click(await screen.findByRole("button", { name: "Revoke approval" }));
    const dialog = await screen.findByRole("dialog", { name: "Revoke approval" });
    expect(dialog).toHaveTextContent(/does not change its status \(live\)/);
    const prompt = vi.spyOn(window, "prompt").mockReturnValue("Incorrect advice");
    await userEvent.click(within(dialog).getByRole("button", { name: "Revoke approval" }));
    expect(rpc).toHaveBeenCalledWith("revoke_sales_agent_public_use_v6", {
      p_agent_id: "sa-1", p_reason: "Incorrect advice",
    });
    expect(update).not.toHaveBeenCalledWith(expect.objectContaining({ approved_at: null }));
    expect(await screen.findByText(/has been revoked/i)).toBeInTheDocument();
    prompt.mockRestore();
  });
});

// The builder already reads the offer strategy, the ICP, the brand voice and
// the cleared proof. The purpose field is what it starts from — the moment
// this agent works in and where it has to stop.
describe("briefing a sales agent", () => {
  const ASK = {
    ask: "Meets somebody who has just read the full-arch page and is deciding whether to phone. Gets a time in the diary for a paid assessment. Never discusses price — the practice prices after imaging.",
  };

  async function openBriefer() {
    render(<SalesOverviewPanel />);
    await userEvent.click(await screen.findByRole("button", { name: /Build Sales Agent/i }));
    await userEvent.click(screen.getByRole("button", { name: "Generate with AI" }));
  }

  it("asks the runtime for the surface it was told to brief", async () => {
    callRuntime.mockResolvedValue({ draft: ASK });
    await openBriefer();

    await userEvent.selectOptions(screen.getByLabelText(/Which surface/i), "appointment_setter");
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));

    await waitFor(() =>
      expect(callRuntime).toHaveBeenCalledWith("/admin/briefs/draft", {
        clientId: "client-1",
        kind: "sales_agent",
        variant: "appointment_setter",
        notes: "",
      }),
    );
  });

  it("puts the ask into the purpose field", async () => {
    callRuntime.mockResolvedValue({ draft: ASK });
    await openBriefer();
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByDisplayValue(ASK.ask)).toBeInTheDocument();
  });

  it("shows the runtime's refusal and stays open", async () => {
    callRuntime.mockRejectedValue(new Error("The ask is written in marketing register rather than saying anything."));
    await openBriefer();
    await userEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/marketing register/i);
  });
});
