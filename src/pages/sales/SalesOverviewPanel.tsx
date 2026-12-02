import { Modal } from "../../components/Modal";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { FormModal, ConfirmModal } from "../../components/forms/FormModal";
import type { FieldDef } from "../../components/forms/fields";
import { AgentActivityBar } from "../../components/agents/AgentActivityBar";
import { useAgentJobs } from "../../lib/useAgentJobs";
import { supabase } from "../../lib/supabase";
import { fetchArchivedReturnBatchPacket, type ArchivedReturnBatchPacket } from "../../lib/archivedReturnBatch";
import { ArchivedReturnBatchModal } from "./ArchivedReturnBatchModal";
import { ArchivedDmReturnsPanel } from "./ArchivedDmReturnsPanel";
import { ArchiveAction } from "../../components/ArchiveAction";
import { GenerateWithAIDialog } from "../../components/forms/GenerateWithAIDialog";
import { cn } from "../../lib/cn";
import { liveStateOf, publicUseBlocker, sinceLabel, STATE_TONE } from "./liveState";
import {
  fetchSalesAgentReturnPacket, resolveSalesAgentReturn,
  type SalesAgentReturnPacket,
} from "../../lib/salesAgentReturn";
import {
  approvalConfirmBody,
  revokeConfirmBody,
} from "./approval";

type QualificationStep = {
  question: string;
  why: string;
  good_answer: string;
  disqualifier: string;
};

type Objection = { objection: string; response: string };

const ROLE_LABEL: Record<string, string> = {
  inbound_qualifier: "Inbound qualifier",
  appointment_setter: "Appointment setter",
  nurture: "Nurture",
  reactivation: "Reactivation",
  closer_assist: "Closer assist",
};

type SalesAgent = {
  id: string;
  name: string;
  purpose: string;
  status: string;
  role: string | null;
  page_id: string | null;
  greeting: string | null;
  system_prompt: string | null;
  qualification: QualificationStep[] | null;
  objections: Objection[] | null;
  booking_rule: string | null;
  escalation_rule: string | null;
  guardrails: string | null;
  built_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  approved_request_id: string | null;
  created_at: string;
};

type Conversation = {
  id: string;
  sales_agent_id: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  qualified: boolean;
  handed_over: boolean;
  outcome: string | null;
  lead_id: string | null;
  archive_match_lead_id: string | null;
  archive_match_snapshot: { contact_name?: string | null; contact_email?: string | null; contact_phone?: string | null } | null;
  started_at: string;
};

type PageOption = { id: string; title: string };

export function SalesOverviewPanel({ campaignId, campaignName }: { campaignId?: string; campaignName?: string } = {}) {
  const { clientId } = useParams<{ clientId: string }>();
  const [agents, setAgents] = useState<SalesAgent[]>([]);
  const [pages, setPages] = useState<PageOption[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [builds, setBuilds] = useState<Record<string, { status: string }>>({});
  const [linkedAgentIds, setLinkedAgentIds] = useState<string[]>([]);
  const [linkedAgentVersions, setLinkedAgentVersions] = useState<Record<string, number | null>>({});
  const [buildOpen, setBuildOpen] = useState(false);
  const [briefing, setBriefing] = useState(false);
  const [aiPurpose, setAiPurpose] = useState<string | null>(null);
  // Which surface the brief is for — the generator writes a different ask for
  // a setter than for a nurture agent.
  const [briefRole, setBriefRole] = useState("inbound_qualifier");
  const [actionsAgentId, setActionsAgentId] = useState<string | null>(null);
  const [editingAgent, setEditingAgent] = useState<SalesAgent | null>(null);
  const [pagingAgent, setPagingAgent] = useState<SalesAgent | null>(null);
  const [buildingAgent, setBuildingAgent] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "approve" | "revoke"; agent: SalesAgent } | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [returnReview, setReturnReview] = useState<SalesAgentReturnPacket | null>(null);
  const [batchReview, setBatchReview] = useState<ArchivedReturnBatchPacket | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!clientId) {
      setLoading(false);
      return;
    }
    const [agentRes, pageRes, convRes, jobRes, linkRes, versionRes] = await Promise.all([
      supabase
        .from("client_sales_agents")
        .select(
          "id, name, purpose, status, role, page_id, greeting, system_prompt, qualification, objections, booking_rule, escalation_rule, guardrails, built_at, approved_at, approved_by, approved_request_id, created_at",
        )
        .eq("client_id", clientId)
        // A retired agent is archived, not listed.
        .is("archived_at", null)
        .order("created_at", { ascending: false }),
      supabase
        .from("client_pages")
        .select("id, title")
        .eq("client_id", clientId)
        .order("created_at", { ascending: false }),
      supabase
        .from("sales_agent_conversations")
        .select(
          "id, sales_agent_id, contact_name, contact_email, contact_phone, qualified, handed_over, outcome, lead_id, archive_match_lead_id, archive_match_snapshot, started_at",
        )
        .eq("client_id", clientId)
        .order("started_at", { ascending: false }),
      // Build jobs carry input_id, so each card can speak for its own agent.
      // useAgentJobs is client-wide and has no input_id, which would put
      // "Building…" on whichever card happened to render.
      supabase
        .from("agent_jobs")
        .select("status, input_id, created_at")
        .eq("client_id", clientId)
        .eq("agent_key", "sales_agent")
        .order("created_at", { ascending: false }),
      campaignId ? supabase.from("campaign_artifacts")
        .select("sales_agent_id, manifest_id").eq("client_id", clientId)
        .eq("campaign_id", campaignId).eq("kind", "sales_agent")
        : Promise.resolve({ data: [], error: null }),
      campaignId ? supabase.from("campaign_manifest_versions")
        .select("id, version").eq("client_id", clientId).eq("campaign_id", campaignId)
        : Promise.resolve({ data: [], error: null }),
    ]);

    setAgents((agentRes.data ?? []) as SalesAgent[]);
    setPages((pageRes.data ?? []) as PageOption[]);
    setConversations((convRes.data ?? []) as Conversation[]);
    setLinkedAgentIds((linkRes.data ?? []).flatMap((link) => link.sales_agent_id ? [link.sales_agent_id] : []));
    const versions = new Map((versionRes.data ?? []).map((row) => [row.id, row.version]));
    setLinkedAgentVersions(Object.fromEntries((linkRes.data ?? []).filter((link) => link.sales_agent_id)
      .map((link) => [link.sales_agent_id!, link.manifest_id ? versions.get(link.manifest_id) ?? null : null])));

    // Newest first, so the first sighting of an agent id is its latest job.
    const latest: Record<string, { status: string }> = {};
    for (const j of (jobRes.data ?? []) as { status: string; input_id: string | null }[]) {
      if (j.input_id && !latest[j.input_id]) latest[j.input_id] = { status: j.status };
    }
    setBuilds(latest);
    setLoading(false);
  }, [clientId, campaignId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const { inFlight, recentFailures } = useAgentJobs(clientId, refresh);

  const open = agents.find((a) => a.id === openId);
  const visibleAgents = campaignId ? agents.filter((agent) => linkedAgentIds.includes(agent.id)) : agents;
  const openConversations = conversations.filter((c) => c.sales_agent_id === openId);

  const setStatus = async (agent: SalesAgent, status: string) => {
    setBusy(true);
    const { error } = await supabase
      .from("client_sales_agents")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", agent.id);
    setBusy(false);
    if (error) {
      setNotice(`Could not change that: ${error.message}`);
      return;
    }
    setNotice(
      status === "live"
        ? agent.approved_at
          ? `"${agent.name}" is live. It will answer visitors on the page it is attached to.`
          : `"${agent.name}" is live. Approve it for public use before it can be put on a site.`
        : `"${agent.name}" is ${status}.`,
    );
    void refresh();
  };

  const applyApproval = async (agent: SalesAgent, kind: "approve" | "revoke") => {
    if (!clientId) throw new Error("No client selected.");
    if (kind === "approve") {
      const { error } = await supabase.rpc("request_sales_agent_public_use_v6", {
        p_agent_id: agent.id,
      });
      if (error) throw new Error(error.message);
      setNotice(`"${agent.name}" was sent to Approval Inbox for exact-script review.`);
      return;
    }
    const reason = window.prompt("Why is this agent's public approval being revoked?")?.trim();
    if (!reason) throw new Error("Enter a reason before revoking public use.");
    const { error } = await supabase.rpc("revoke_sales_agent_public_use_v6", {
      p_agent_id: agent.id, p_reason: reason,
    });
    if (error) throw new Error(error.message);
    setNotice(
      `Public approval for "${agent.name}" has been revoked. Status is unchanged.`,
    );
  };

  const pageField: FieldDef = {
    name: "page_id",
    label: "Page it lives on",
    kind: "select",
    options: [
      { value: "", label: "Not attached to a page yet" },
      ...pages.map((p) => ({ value: p.id, label: p.title })),
    ],
  };
  const fields: FieldDef[] = [
    { name: "name", label: "Agent name", kind: "text", required: true },
    {
      name: "role",
      label: "What surface is this agent for",
      kind: "select",
      required: true,
      options: Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label })),
      hint: "Each agent covers one execution surface — build a separate agent for each one you need.",
    },
    {
      name: "purpose",
      label: "What this agent is for",
      kind: "textarea",
      rows: 4,
      required: true,
      hint: "It is built from this plus your offer strategy, ICP, brand voice and whatever proof is cleared for use.",
    },
    pageField,
  ];

  return (
    <div>
      {!campaignId && <AgentActivityBar inFlight={inFlight} failures={recentFailures} />}

      {!campaignId && clientId && <ArchivedDmReturnsPanel key={clientId} clientId={clientId} />}

      <div className="mb-4 flex justify-end">
        <Button icon={Plus} onClick={() => setBuildOpen(true)}>
          Build Sales Agent
        </Button>
      </div>

      {notice && (
        <p role="status" className="mb-4 text-sm text-brand-strong">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : visibleAgents.length === 0 ? (
        <EmptyState label={campaignId ? "No sales agent linked to this campaign yet" : "No sales agents built yet"} />
      ) : campaignId ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted"><tr><th className="p-3">Sales agent</th><th className="p-3">Status</th><th className="p-3">Package</th><th className="p-3">Actions</th></tr></thead>
            <tbody>{visibleAgents.map((agent) => <tr key={agent.id} className="border-t border-border">
              <td className="p-3 font-medium">{agent.name}</td>
              <td className="p-3">{liveStateOf(agent, builds[agent.id]).label}<span className="block text-xs text-muted-foreground">Public approval: {agent.approved_at ? "approved" : "not approved"}</span></td>
              <td className="p-3">{linkedAgentVersions[agent.id] ? `v${linkedAgentVersions[agent.id]}` : "—"}</td>
              <td className="p-3">
                <Button aria-haspopup="dialog" onClick={() => setActionsAgentId(agent.id)}>Actions</Button>
                {actionsAgentId === agent.id && <Modal open title={`Actions for ${agent.name}`} onClose={() => setActionsAgentId(null)}>
                  <div className="flex flex-wrap gap-2">
                    {agent.built_at && <Button onClick={() => { setActionsAgentId(null); setOpenId(agent.id); }}>Open agent</Button>}
                    {agent.built_at && !agent.approved_at && <Button onClick={() => { setActionsAgentId(null); setPagingAgent(agent); }}>
                      {agent.page_id ? "Change page" : "Attach page"}
                    </Button>}
                    {agent.built_at && (agent.status !== "live"
                      ? <Button disabled={busy || !agent.page_id} onClick={() => { setActionsAgentId(null); void setStatus(agent, "live"); }}>Go live</Button>
                      : <Button disabled={busy} onClick={() => { setActionsAgentId(null); void setStatus(agent, "retired"); }}>Retire</Button>)}
                    {agent.built_at && (agent.approved_at || !publicUseBlocker(agent)) && <Button disabled={busy} onClick={() => {
                      setActionsAgentId(null);
                      setConfirm({ kind: agent.approved_at ? "revoke" : "approve", agent });
                    }}>{agent.approved_at ? "Revoke approval" : "Request public-use review"}</Button>}
                    {agent.built_at && !agent.approved_at && publicUseBlocker(agent) && <p className="w-full text-xs text-muted-foreground">
                      Public-use review: {publicUseBlocker(agent)}
                    </p>}
                    {!agent.built_at && !["queued", "running"].includes(builds[agent.id]?.status ?? "") && <>
                      <Button onClick={() => { setActionsAgentId(null); setEditingAgent(agent); }}>Edit draft</Button>
                      <Button disabled={busy || !clientId} onClick={async () => {
                        if (!clientId || !window.confirm("Delete this unbuilt sales agent draft?")) return;
                        setBusy(true);
                        try {
                          const { data, error } = await supabase.from("client_sales_agents").delete()
                            .eq("client_id", clientId).eq("id", agent.id).is("built_at", null).select("id").maybeSingle();
                          setNotice(error?.message ?? (data ? "Sales agent draft deleted." : "This draft is no longer available to delete."));
                          setActionsAgentId(null);
                          void refresh();
                        } finally { setBusy(false); }
                      }}>Delete draft</Button>
                    </>}
                    {!agent.built_at && <Button disabled={buildingAgent || !clientId || ["queued", "running"].includes(builds[agent.id]?.status ?? "")} onClick={async () => {
                      if (!clientId) return;
                      setBuildingAgent(true);
                      try {
                        const { error } = await supabase.rpc("enqueue_agent_job", {
                          p_agent_key: "sales_agent", p_client_id: clientId, p_input_table: "client_sales_agents", p_input_id: agent.id,
                        });
                        setActionsAgentId(null);
                        setNotice(error?.message ?? "Sales agent build queued.");
                        void refresh();
                      } finally { setBuildingAgent(false); }
                    }}>Build</Button>}
                    <ArchiveAction clientId={clientId} table="client_sales_agents" id={agent.id} archived={false}
                      noun="sales agent" onDone={() => { setActionsAgentId(null); void refresh(); }} onError={setNotice} />
                  </div>
                </Modal>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {visibleAgents.map((a) => {
            const mine = conversations.filter((c) => c.sales_agent_id === a.id);
            const captured = mine.filter((c) => c.lead_id).length;
            const heldReturns = mine.filter((c) => c.archive_match_lead_id && !c.lead_id).length;
            const qualified = mine.filter((c) => c.qualified).length;
            const state = liveStateOf(a, builds[a.id]);
            const questions = a.qualification?.length ?? 0;

            return (
              <div
                key={a.id}
                className="flex flex-col rounded-lg border border-border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-card-foreground">{a.name}</h3>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                      STATE_TONE[state.kind],
                    )}
                  >
                    {state.label}
                  </span>
                </div>

                {a.role && (
                  <p className="mt-1 text-xs font-medium text-brand-strong">
                    {ROLE_LABEL[a.role] ?? a.role}
                  </p>
                )}
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{a.purpose}</p>
                {campaignId && <p className="mt-1 text-xs text-muted-foreground">Build: {a.built_at ? new Date(a.built_at).toLocaleString() : "pending"} · Package: {linkedAgentVersions[a.id] ? `v${linkedAgentVersions[a.id]}` : "not version-bound"} · Public approval: {a.approved_at ? "approved" : "not approved"} · Exact-version deploy approval: not available yet</p>}

                {a.built_at ? (
                  <>
                    <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
                      <div>
                        <dt className="text-xs text-muted-foreground">Talked to</dt>
                        <dd className="text-lg font-semibold text-card-foreground">{mine.length}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Qualified</dt>
                        <dd className="text-lg font-semibold text-card-foreground">{qualified}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">Leads</dt>
                        <dd className="text-lg font-semibold text-card-foreground">{captured}</dd>
                      </div>
                    </dl>

                    {/* An agent marked live that has said nothing is the thing
                        this page exists to surface, so last activity is stated
                        outright rather than left to be inferred from a zero. */}
                    <p className="mt-2 text-xs text-muted-foreground">
                      {mine.length === 0
                        ? a.status === "live"
                          ? "Live, but has not spoken to anyone yet"
                          : "No conversations yet"
                        : `Last conversation ${sinceLabel(mine[0]?.started_at ?? null)}`}
                    </p>
                    {heldReturns > 0 && <p className="mt-1 text-xs text-foreground">
                      {heldReturns} archived-contact return{heldReturns === 1 ? "" : "s"} awaiting identity review
                    </p>}

                    <p className="mt-1 text-xs text-muted-foreground">
                      {questions} question{questions === 1 ? "" : "s"} ·{" "}
                      {a.objections?.length ?? 0} objection
                      {(a.objections?.length ?? 0) === 1 ? "" : "s"}
                    </p>

                    <p className="mt-1 text-xs text-muted-foreground">
                      {a.approved_at
                        ? a.approved_request_id ? "Inbox approved for public use" : "Legacy public approval (pre-Inbox)"
                        : "Not approved for public use"}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                      <button
                        type="button"
                        onClick={() => setOpenId(a.id)}
                        className="rounded text-xs font-medium text-brand-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Open
                      </button>
                      {a.status !== "live" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void setStatus(a, "live")}
                          className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Go live
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void setStatus(a, "retired")}
                          className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-accent disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Retire
                        </button>
                      )}
                      {a.approved_at ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirm({ kind: "revoke", agent: a })}
                          className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-accent disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Revoke approval
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          title={publicUseBlocker(a) ?? undefined}
                          onClick={() => {
                            const blocker = publicUseBlocker(a);
                            if (blocker) { setNotice(`"${a.name}" can't go to public-use review yet. ${blocker}`); return; }
                            setConfirm({ kind: "approve", agent: a });
                          }}
                          className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Request public-use review
                        </button>
                      )}
                      {/* Retiring an agent takes it off live; it is usually
                          being edited. Archiving is the separate decision
                          that it is finished with for good. */}
                      <ArchiveAction
                        clientId={clientId}
                        table="client_sales_agents"
                        id={a.id}
                        archived={false}
                        noun="sales agent"
                        onDone={() => void refresh()}
                        onError={setNotice}
                      />
                    </div>
                  </>
                ) : (
                  <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
                    {state.kind === "failed"
                      ? "The last build failed. The agent activity bar above says why."
                      : "Waiting for the builder to write this."}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <FormModal
        open={editingAgent !== null}
        onClose={() => setEditingAgent(null)}
        title="Edit sales agent draft"
        submitLabel="Save"
        fields={[
          { name: "name", label: "Name", kind: "text", required: true },
          { name: "purpose", label: "Purpose", kind: "textarea", required: true },
          pageField,
        ]}
        initialValues={editingAgent ? { name: editingAgent.name, purpose: editingAgent.purpose, page_id: editingAgent.page_id ?? "" } : undefined}
        onSubmit={async (values) => {
          if (!clientId || !editingAgent) throw new Error("No sales agent selected.");
          const { data, error } = await supabase.from("client_sales_agents").update({
            name: String(values.name).trim(), purpose: String(values.purpose).trim(),
            page_id: (values.page_id as string) || null,
          }).eq("client_id", clientId).eq("id", editingAgent.id).is("built_at", null).select("id").maybeSingle();
          if (error) throw new Error(error.message);
          if (!data) throw new Error("This draft is no longer available to edit.");
        }}
        onSaved={() => { setEditingAgent(null); void refresh(); }}
      />

      {/* A built agent answers on one page, and the public-use review is bound
          to it, so the page can change only until that approval. */}
      <FormModal
        open={pagingAgent !== null}
        onClose={() => setPagingAgent(null)}
        title={pagingAgent?.page_id ? "Change the page this agent answers on" : "Attach the page this agent answers on"}
        submitLabel="Save page"
        fields={[{ ...pageField, required: true }]}
        initialValues={pagingAgent ? { page_id: pagingAgent.page_id ?? "" } : undefined}
        onSubmit={async (values) => {
          if (!clientId || !pagingAgent) throw new Error("No sales agent selected.");
          const pageId = (values.page_id as string) || null;
          if (!pageId) throw new Error("Choose a page.");
          const { data, error } = await supabase.from("client_sales_agents").update({
            page_id: pageId, updated_at: new Date().toISOString(),
          }).eq("client_id", clientId).eq("id", pagingAgent.id).is("approved_at", null).select("id").maybeSingle();
          if (error) throw new Error(error.message);
          if (!data) throw new Error("This agent is approved for public use; revoke the approval before moving it.");
        }}
        onSaved={() => { setPagingAgent(null); setNotice("Page attached."); void refresh(); }}
      />

      <FormModal
        open={buildOpen}
        onClose={() => {
          setBuildOpen(false);
          setAiPurpose(null);
        }}
        title="Build Sales Agent"
        draftKey={campaignId ? undefined : `sales-agent:${clientId}`}
        intro="Queues the Sales Agent Builder. It needs your offer strategy and ICP, takes a couple of minutes, and this page fills in on its own when it finishes."
        fields={campaignId ? [
          { name: "campaign_id", label: "Campaign", kind: "select", options: [{ value: campaignId, label: campaignName ?? "Current campaign" }] } as FieldDef,
          ...fields,
        ] : fields}
        submitLabel="Build"
        initialValues={campaignId ? { campaign_id: campaignId, ...(aiPurpose ? { purpose: aiPurpose, role: briefRole } : {}) } : aiPurpose ? { purpose: aiPurpose, role: briefRole } : undefined}
        resetKey={aiPurpose}
        actions={
          <button
            type="button"
            onClick={() => setBriefing(true)}
            className="rounded-md border border-border px-3 py-2 text-sm font-medium text-card-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Generate with AI
          </button>
        }
        onSubmit={async (v) => {
          if (!clientId) throw new Error("No client selected.");
          const { data, error } = await supabase
            .from("client_sales_agents")
            .insert({
              client_id: clientId,
              name: (v.name as string).trim(),
              role: (v.role as string) || null,
              purpose: (v.purpose as string).trim(),
              page_id: (v.page_id as string) || null,
            })
            .select("id")
            .single();
          if (error) throw error;

          if (campaignId) {
            const { error: linkError } = await supabase.from("campaign_artifacts").insert({
              campaign_id: campaignId, client_id: clientId, kind: "sales_agent", sales_agent_id: data.id,
            });
            if (linkError) throw new Error(linkError.message);
          }

          const { error: jobError } = await supabase.rpc("enqueue_agent_job", {
            p_agent_key: "sales_agent",
            p_client_id: clientId,
            p_input_table: "client_sales_agents",
            p_input_id: data.id,
          });
          if (jobError) throw new Error(jobError.message);
          setNotice("Queued. The builder is writing the agent now.");
        }}
        onSaved={() => {
          setAiPurpose(null);
          void refresh();
        }}
      />

      {clientId && (
        <GenerateWithAIDialog<{ ask: string }>
          open={briefing}
          title="Brief the sales agent"
          intro="The builder already reads your offer strategy, ICP, brand voice and cleared proof. This writes the ask it starts from — the moment this agent works in and where it has to stop."
          label="Anything to steer it (optional)"
          placeholder="What this one is for, what it must never say, what counts as a win. Leave it blank and it will propose what the records say this surface should do."
          footnote="It will not name a price or a timeframe. Agents you already have are read, so this one is briefed to do something they do not."
          endpoint="/admin/briefs/draft"
          payload={{ clientId, kind: "sales_agent", variant: briefRole }}
          requireNotes={false}
          extra={
            <>
              {/* Which surface first: the ask for a setter is a different ask
                  from the one for a nurture agent. */}
              <label htmlFor="brief-role" className="mb-1 block text-sm font-medium text-card-foreground">
                Which surface
              </label>
              <select
                id="brief-role"
                value={briefRole}
                onChange={(e) => setBriefRole(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {Object.entries(ROLE_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </>
          }
          onClose={() => setBriefing(false)}
          onGenerated={(draft) => {
            setAiPurpose(draft.ask);
          }}
        />
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close"
            className="absolute inset-0 bg-foreground/40"
            onClick={() => setOpenId(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={open.name}
            className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-card-foreground">{open.name}</h2>
                {open.role && (
                  <p className="text-xs text-muted-foreground">{ROLE_LABEL[open.role] ?? open.role}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpenId(null)}
                className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Close
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
              <section>
                <h3 className="text-sm font-semibold text-foreground">Public use</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {open.approved_at
                    ? open.approved_request_id ? "Inbox approved for public use."
                      : "Legacy public approval (pre-Inbox). Review and replace this signature."
                    : "Not approved for public use. Site deployment waits for exact-script review in Approval Inbox."}
                </p>
                {!open.approved_at && clientId && <Link
                  to={`/clients/${clientId}/delivery/approval-inbox?tab=unified`}
                  className="mt-1 inline-block text-xs underline">Open Approval Inbox</Link>}
                {open.built_at && (
                  <div className="mt-2">
                    {open.approved_at ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setOpenId(null);
                          setConfirm({ kind: "revoke", agent: open });
                        }}
                        className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-accent disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Revoke approval
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const blocker = publicUseBlocker(open);
                          setOpenId(null);
                          if (blocker) { setNotice(`"${open.name}" can't go to public-use review yet. ${blocker}`); return; }
                          setConfirm({ kind: "approve", agent: open });
                        }}
                        className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Request public-use review
                      </button>
                    )}
                  </div>
                )}
              </section>

              <section>
                <h3 className="text-sm font-semibold text-foreground">Opens with</h3>
                <p className="mt-1 text-sm text-muted-foreground">{open.greeting}</p>
              </section>

              {/* Guardrails lead, above everything else it will say. This is
                  the section that decides whether the agent is safe to put in
                  front of a client's customers, so it is not buried under the
                  script. */}
              <section>
                <h3 className="text-sm font-semibold text-destructive">Never says</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                  {open.guardrails}
                </p>
              </section>

              <section>
                <h3 className="text-sm font-semibold text-foreground">Qualification</h3>
                <ol className="mt-2 space-y-3">
                  {(open.qualification ?? []).map((q, i) => (
                    <li key={i} className="rounded-lg border border-border p-3">
                      <p className="text-sm font-medium text-card-foreground">
                        {i + 1}. {q.question}
                      </p>
                      {q.why && <p className="mt-1 text-xs text-muted-foreground">Establishes: {q.why}</p>}
                      {q.disqualifier && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Not a fit if: {q.disqualifier}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>

              {(open.objections ?? []).length > 0 && (
                <section>
                  <h3 className="text-sm font-semibold text-foreground">Objections</h3>
                  <dl className="mt-2 space-y-2">
                    {(open.objections ?? []).map((o, i) => (
                      <div key={i}>
                        <dt className="text-sm font-medium text-card-foreground">{o.objection}</dt>
                        <dd className="text-sm text-muted-foreground">{o.response}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              <section>
                <h3 className="text-sm font-semibold text-foreground">Books when</h3>
                <p className="mt-1 text-sm text-muted-foreground">{open.booking_rule}</p>
              </section>

              <section>
                <h3 className="text-sm font-semibold text-foreground">Hands over to a person when</h3>
                <p className="mt-1 text-sm text-muted-foreground">{open.escalation_rule}</p>
              </section>

              <section>
                <h3 className="text-sm font-semibold text-foreground">Conversations</h3>
                {openConversations.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Nothing yet. Conversations appear here once this agent is answering visitors on
                    a live page.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {openConversations.map((c) => (
                      <li key={c.id} className="rounded-lg border border-border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-card-foreground">
                            {c.contact_name ?? "Anonymous visitor"}
                          </p>
                          <span className="text-xs text-muted-foreground">
                            {sinceLabel(c.started_at)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {c.qualified ? "Qualified" : "Not qualified"}
                          {c.archive_match_lead_id && !c.lead_id
                            ? " · archived contact — identity review needed"
                            : c.lead_id ? " · became a lead" : " · no lead"}
                          {c.handed_over ? " · handed to a person" : ""}
                          {c.contact_email || c.contact_phone
                            ? ` · ${c.contact_email ?? c.contact_phone}`
                            : ""}
                        </p>
                        {c.outcome && (
                          <p className="mt-1 text-xs text-muted-foreground">{c.outcome}</p>
                        )}
                        {c.archive_match_lead_id && !c.lead_id && c.archive_match_snapshot && (
                          <div className="mt-1 text-xs text-muted-foreground">
                            <p>Match-time contact: {c.archive_match_snapshot.contact_name ?? "Unnamed"}
                              {c.archive_match_snapshot.contact_email || c.archive_match_snapshot.contact_phone
                                ? ` · ${c.archive_match_snapshot.contact_email ?? c.archive_match_snapshot.contact_phone}`
                                : ""}</p>
                            <button type="button"
                              className="mt-1 rounded font-medium text-brand-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              onClick={() => void (async () => {
                                const batch = await fetchArchivedReturnBatchPacket(c.archive_match_lead_id!);
                                setOpenId(null);
                                if (batch.decision_state === "grouped_hold") setBatchReview(batch);
                                else setReturnReview(await fetchSalesAgentReturnPacket(c.id));
                              })().catch((cause: unknown) => setNotice(cause instanceof Error
                                ? cause.message : "Could not load the identity review."))}>
                              Review archived contact
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="text-sm font-semibold text-foreground">Operating instructions</h3>
                <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                  {open.system_prompt}
                </pre>
              </section>
            </div>
          </div>
        </div>
      )}

      <ArchivedReturnBatchModal packet={batchReview} onClose={() => setBatchReview(null)}
        onSaved={() => {
          setBatchReview(null);
          setNotice("Grouped lead identity decision recorded.");
          void refresh();
        }} />

      <FormModal
        open={returnReview !== null}
        onClose={() => setReturnReview(null)}
        title="Review sales-agent return"
        submitLabel="Record AAL2 decision"
        intro={returnReview && <div className="space-y-2 text-sm">
          <p>Matched contact: {returnReview.matched.contact_name ?? "Unnamed"} · {returnReview.matched.contact_email
            ?? returnReview.matched.contact_phone ?? "no contact"}.</p>
          <p>Archived record: {returnReview.archived_name ?? returnReview.archived_lead_id} · {returnReview.archived_email
            ?? returnReview.archived_phone ?? "no contact"} · original source {returnReview.archived_source ?? "unknown"}.</p>
          <p>Current conversation contact: {returnReview.current_name ?? "Unnamed"} · {returnReview.current_email
            ?? returnReview.current_phone ?? "no contact"}. The conversation may have changed since the match.</p>
          <p>Match-time outcome: {returnReview.matched.outcome ?? "unknown"}. A changed conversation or archived record makes this review stale.</p>
          <p>Reopen keeps the historical lead identity. Start a separate lead keeps the archive and records a new identity. Both require current AAL2 and a reason.</p>
        </div>}
        fields={[
          { name: "action", label: "Reviewed outcome", kind: "select", required: true,
            options: [
              { value: "recover", label: "Reopen archived lead" },
              { value: "new_lead", label: "Start separate lead" },
            ] },
          { name: "reason", label: "Reason for this decision", kind: "textarea", required: true,
            rows: 3, hint: "Explain why this is the same continuing relationship or a separate acquisition journey." },
        ]}
        onSubmit={async (values) => {
          if (!returnReview) throw new Error("The review packet is unavailable.");
          const action = String(values.action);
          if (action !== "recover" && action !== "new_lead") throw new Error("Choose a reviewed outcome.");
          await resolveSalesAgentReturn({
            conversationId: returnReview.conversation_id,
            action,
            sourceHash: returnReview.source_hash,
            reason: String(values.reason ?? ""),
          });
        }}
        onSaved={() => {
          setReturnReview(null);
          setNotice("Reviewed sales-agent identity transition recorded.");
          void refresh();
        }}
      />

      <ConfirmModal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm?.kind === "revoke" ? "Revoke approval" : "Request public-use review"
        }
        body={
          confirm?.kind === "revoke"
            ? revokeConfirmBody(confirm.agent)
            : confirm
              ? approvalConfirmBody(confirm.agent)
              : ""
        }
        confirmLabel={
          confirm?.kind === "revoke" ? "Revoke approval" : "Send to Approval Inbox"
        }
        onConfirm={async () => {
          if (!confirm) return;
          await applyApproval(confirm.agent, confirm.kind);
        }}
        onDone={refresh}
      />
    </div>
  );
}
