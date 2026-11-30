import { Modal } from "../../components/Modal";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "../../components/Button";
import { Panel } from "../../components/Panel";
import { EmptyState } from "../../components/EmptyState";
import { FormModal } from "../../components/forms/FormModal";
import { GenerateWithAIDialog } from "../../components/forms/GenerateWithAIDialog";
import type { FieldDef } from "../../components/forms/fields";
import { AgentActivityBar } from "../../components/agents/AgentActivityBar";
import { useAgentJobs } from "../../lib/useAgentJobs";
import { supabase } from "../../lib/supabase";
import { ArchiveAction } from "../../components/ArchiveAction";
import { PublishButton } from "../../components/sites/PublishButton";
import { PageApprovalButton } from "../../components/sites/PageApprovalButton";
import type { SiteRepo } from "../sites/readiness";
import { htmlSafetyProblem } from "../../../agent-runtime/src/agents/landing_page/safety";
import { PagePreview } from "../../components/pages/PagePreview";
import { PagePolish } from "./PagePolish";
import { createEndpoint } from "../../lib/leadCapture";
import { appendPageCaptureForm } from "../../lib/pageCaptureForm";

type Page = {
  id: string;
  title: string;
  status: string;
  body: string | null;
  published_url: string | null;
  reference_asset_id: string | null;
  publish_status: string;
  site_repository_id: string | null;
  created_at: string;
  html: string | null;
  current_revision: number | null;
  meta_title: string | null;
  meta_description: string | null;
  built_at: string | null;
};

type CampaignOption = {
  id: string;
  name: string;
  status: string;
  acquisition_mode: string;
};

type PageCampaignLink = {
  id: string;
  page_id: string;
  campaign_id: string;
  manifest_id: string | null;
};

type RoutePackage = {
  id: string;
  campaign_id: string;
  route: string;
  paid_platform: string | null;
  version: number;
  plan_fingerprint: string;
};

export type PageBuilderType = "landing" | "offer" | "recruitment";

/**
 * @param clientId Overrides the route's client. Recruitment pages live on the
 *   Attract Acquisition house client and are reached from Team, which has no
 *   client in its URL at all.
 */
export function PageBuilderPanel({
  pageType = "landing",
  clientId: clientIdProp,
  campaignId: selectedCampaignId,
  campaignName,
}: {
  pageType?: PageBuilderType;
  clientId?: string;
  /** Campaign Factory v2 embeds the existing build form with a fixed campaign. */
  campaignId?: string;
  campaignName?: string;
}) {
  const [buildOpen, setBuildOpen] = useState(false);
  const [briefing, setBriefing] = useState(false);
  const [aiBrief, setAiBrief] = useState<string | null>(null);
  const [actionsPageId, setActionsPageId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [formPageId, setFormPageId] = useState<string | null>(null);
  const { clientId: routeClientId } = useParams<{ clientId: string }>();
  const clientId = clientIdProp ?? routeClientId;
  // A hiring page has no campaign to belong to. AA is not running a campaign
  // for itself; it is filling a role.
  const isRecruitment = pageType === "recruitment";
  const [pages, setPages] = useState<Page[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [pageLinks, setPageLinks] = useState<PageCampaignLink[]>([]);
  const [routePackages, setRoutePackages] = useState<RoutePackage[]>([]);
  const [pageApprovalState, setPageApprovalState] = useState<Record<string, string>>({});
  const [manifestVersions, setManifestVersions] = useState<Record<string, number>>({});
  const [repos, setRepos] = useState<SiteRepo[]>([]);
  // The approved ads a recruitment page can be the destination for.
  const [ads, setAds] = useState<{ id: string; title: string | null; ref_number: string | null }[]>([]);
  const [campaignSelections, setCampaignSelections] = useState<Record<string, string>>({});
  const [busyPageId, setBusyPageId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoadError(null);
    try {
      if (!clientId) return;
      const [pageRows, campaignRows, linkRows, adRows, repoRows, approvalRows, manifestRows, routeRows] = await Promise.all([
        supabase
          .from("client_pages")
          .select(
            "id, title, status, body, published_url, publish_status, site_repository_id, reference_asset_id, created_at, html, current_revision, meta_title, meta_description, built_at",
          )
          .eq("client_id", clientId)
          .eq("page_type", pageType)
          // Archived pages are filed, not deleted, and not working pages.
          .is("archived_at", null)
          .order("created_at", { ascending: false }),
        isRecruitment
          ? Promise.resolve({ data: [], error: null })
          : supabase
          .from("client_campaigns")
          .select("id, name, status, acquisition_mode")
          .eq("client_id", clientId)
          .order("created_at", { ascending: false }),
        isRecruitment
          ? Promise.resolve({ data: [], error: null })
          : supabase
          .from("campaign_artifacts")
          .select("id, page_id, campaign_id, manifest_id")
          .eq("client_id", clientId)
          .eq("kind", "landing_page"),
        // The site this client's pages publish onto. One site holds many
        // pages, each at its own path.
        isRecruitment
          ? supabase
              .from("client_media_assets")
              .select("id, title, ref_number")
              .eq("client_id", clientId)
              .eq("purpose", "recruitment")
              .eq("review_status", "approved")
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        supabase
          .from("client_site_repositories")
          .select("id, owner, repo, status, pages_url")
          .eq("client_id", clientId),
        selectedCampaignId ? supabase.from("campaign_action_approvals")
          .select("status, scope, manifest_id, requested_at")
          .eq("client_id", clientId).eq("campaign_id", selectedCampaignId)
          .eq("action_key", "page_deploy").order("requested_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        selectedCampaignId ? supabase.from("campaign_manifest_versions")
          .select("id, version").eq("client_id", clientId).eq("campaign_id", selectedCampaignId)
          .order("version", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        isRecruitment ? Promise.resolve({ data: [], error: null })
          : supabase.from("campaign_route_packages_v6")
            .select("id, campaign_id, route, paid_platform, version, plan_fingerprint")
            .eq("client_id", clientId)
            .order("version", { ascending: false }),
      ]);
      if (pageRows.error) throw pageRows.error;
      if (campaignRows.error) throw campaignRows.error;
      if (linkRows.error) throw linkRows.error;
      if (routeRows.error) throw routeRows.error;
      setPages((pageRows.data ?? []) as Page[]);
      setCampaigns((campaignRows.data ?? []) as CampaignOption[]);
      const links = (linkRows.data ?? []) as PageCampaignLink[];
      setPageLinks(links);
      setRoutePackages((routeRows.data ?? []) as RoutePackage[]);
      if (selectedCampaignId && !manifestRows.error) {
        setManifestVersions(Object.fromEntries((manifestRows.data ?? []).map((row) => [row.id, row.version])));
      }
      if (selectedCampaignId && !approvalRows.error && !manifestRows.error) {
        const latestManifest = manifestRows.data?.[0]?.id;
        const states: Record<string, string> = {};
        for (const approval of approvalRows.data ?? []) {
          const pageId = (approval.scope as { page_id?: string } | null)?.page_id;
          if (pageId && !states[pageId] && approval.manifest_id === latestManifest) states[pageId] = approval.status;
        }
        setPageApprovalState(states);
      }
      setRepos((repoRows.data ?? []) as SiteRepo[]);
      setAds((adRows.data ?? []) as { id: string; title: string | null; ref_number: string | null }[]);
      setCampaignSelections((previous) => {
        const selections: Record<string, string> = {};
        for (const page of (pageRows.data ?? []) as Page[]) {
          selections[page.id] = previous[page.id] ?? links.find((link) => link.page_id === page.id)?.campaign_id ?? "";
        }
        return selections;
      });
    } catch (error) {
      setLoadError("Failed to load pages: " + (error instanceof Error ? error.message : (error as { message?: string })?.message ?? "Unknown query error"));
    }
  }, [clientId, pageType, isRecruitment, selectedCampaignId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The page appears minutes after the click that asked for it, so this
  // has to reload itself rather than wait to be reloaded by hand.
  const { inFlight, recentFailures } = useAgentJobs(clientId, refresh);

  const open = pages.find((p) => p.id === openId);
  const visiblePages = selectedCampaignId
    ? pages.filter((page) => pageLinks.some((link) => link.page_id === page.id && link.campaign_id === selectedCampaignId))
    : pages;
  const saveCampaign = async (page: Page) => {
    if (!clientId || busyPageId) return;
    setBusyPageId(page.id);
    setActionError(null);
    setNotice(null);
    try {
      const campaignId = campaignSelections[page.id] ?? "";
      if (campaignId && !campaigns.some((campaign) => campaign.id === campaignId)) {
        throw new Error("That campaign is not available for this client.");
      }
      const existing = pageLinks.filter((link) => link.page_id === page.id);
      if (campaignId && !existing.some((link) => link.campaign_id === campaignId)) {
        const { error } = await supabase.from("campaign_artifacts").insert({
          campaign_id: campaignId,
          client_id: clientId,
          kind: "landing_page",
          page_id: page.id,
        });
        if (error) throw error;
      }
      const removeIds = existing.filter((link) => link.campaign_id !== campaignId).map((link) => link.id);
      if (removeIds.length) {
        const { data, error } = await supabase.from("campaign_artifacts")
          .delete()
          .in("id", removeIds)
          .eq("client_id", clientId)
          .eq("kind", "landing_page")
          .eq("page_id", page.id)
          .select("id");
        if (error) throw error;
        if (data?.length !== removeIds.length) throw new Error("The previous campaign link could not be removed.");
      }
      await refresh();
      setNotice(campaignId ? "Page linked to the campaign." : "Campaign link removed.");
    } catch (error) {
      setActionError("Failed to save campaign: " + (error instanceof Error ? error.message : "Unknown error"));
      setCampaignSelections((previous) => {
        const next = { ...previous };
        delete next[page.id];
        return next;
      });
      await refresh();
    } finally {
      setBusyPageId(null);
    }
  };

  /**
   * Tie a page to the ad it is the destination for, after the fact.
   *
   * The pairing is often decided later — the ad gets approved, and only then
   * does anyone decide which page it should point at.
   */
  const setReferenceAsset = async (page: Page, assetId: string) => {
    if (!clientId || busyPageId) return;
    setBusyPageId(page.id);
    setActionError(null);
    setNotice(null);
    const { error } = await supabase
      .from("client_pages")
      .update({ reference_asset_id: assetId || null })
      .eq("id", page.id)
      .eq("client_id", clientId);
    setBusyPageId(null);
    if (error) {
      setActionError(error.message);
      return;
    }
    setNotice(assetId ? "Linked to that ad." : "No longer tied to an ad.");
    void refresh();
  };

  const deletePage = async (page: Page) => {
    if (!clientId || busyPageId) return;
    const message = page.published_url
      ? `Delete “${page.title}” from Page Builder? Its published URL may remain live until it is unpublished separately.`
      : `Delete “${page.title}” from Page Builder? This also removes its campaign link and cannot be undone.`;
    if (!window.confirm(message)) return;
    setBusyPageId(page.id);
    setActionError(null);
    setNotice(null);
    try {
      const { data, error } = await supabase.from("client_pages")
        .delete()
        .eq("id", page.id)
        .eq("client_id", clientId)
        .eq("page_type", pageType)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("The page could not be deleted.");
      if (openId === page.id) setOpenId(null);
      await refresh();
      setNotice("Page deleted.");
    } catch (error) {
      setActionError("Failed to delete page: " + (error instanceof Error ? error.message : "Unknown error"));
    } finally {
      setBusyPageId(null);
    }
  };
  const fields: FieldDef[] = useMemo(() => [
    { name: "title", label: "Page title", kind: "text", required: true },
    ...(isRecruitment
      ? [
          {
            name: "reference_asset_id",
            label: "The ad this page is for",
            kind: "select" as const,
            options: [
              { value: "", label: "Not tied to an ad" },
              ...ads.map((ad) => ({
                value: ad.id,
                label: `${ad.title ?? "Untitled"}${ad.ref_number ? ` · ${ad.ref_number}` : ""}`,
              })),
            ],
            hint: "Optional. The agent is given that ad's headline and body so the page continues what the reader just clicked.",
          },
        ]
      : [
          {
            name: "campaign_id",
            label: "Campaign",
            kind: "select" as const,
            options: [
              { value: "", label: "Not linked to a campaign" },
              ...campaigns.map((campaign) => ({
                value: campaign.id,
                label: `${campaign.name} · ${campaign.status}`,
              })),
            ],
            hint: "Optional. Linked pages count toward that campaign's landing page requirement.",
          },
        ]),
    {
      name: "html_file",
      label: "Built HTML file",
      kind: "file",
      accept: ".html,.htm,text/html",
      hint: "Optional. Upload this when the page is already built; no page agent will be queued.",
    },
    {
      name: "brief",
      label: "What this page is for",
      kind: "textarea",
      rows: 4,
      hint: "Required if no HTML file is uploaded. The agent writes the page from this, your offer strategy, your ICP and whatever proof is on file.",
    },
  ], [campaigns, ads, isRecruitment]);

  if (loadError) return <div role="alert"><p>{loadError}</p><button type="button" onClick={() => void refresh()}>Retry</button></div>;

  return (
    <div>
      {!selectedCampaignId && <AgentActivityBar inFlight={inFlight} failures={recentFailures} />}

      <div className="mb-4 flex justify-end">
        <Button icon={Plus} onClick={() => setBuildOpen(true)}>
          Build Page
        </Button>
      </div>

      {notice && (
        <p role="status" className="mb-4 text-sm text-brand-strong">
          {notice}
        </p>
      )}
      {actionError && <p role="alert" className="mb-4 text-sm text-destructive">{actionError}</p>}

      {visiblePages.length === 0 ? (
        <EmptyState label={selectedCampaignId ? "No page linked to this campaign yet" : "No pages built yet"} />
      ) : selectedCampaignId ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted"><tr><th className="p-3">Page</th><th className="p-3">Status</th><th className="p-3">Revision</th><th className="p-3">Open</th><th className="p-3">Actions</th></tr></thead>
            <tbody>{visiblePages.map((p) => <tr key={p.id} className="border-t border-border">
              <td className="p-3 font-medium">{p.title}</td>
              <td className="p-3 capitalize">{p.published_url ? "Live" : p.status}</td>
              <td className="p-3">{p.current_revision ?? "—"}</td>
              <td className="p-3">{p.html ? <Button onClick={() => setOpenId(p.id)}>Open the page</Button> : "—"}
                {p.published_url && <a className="ml-2 underline" href={p.published_url} target="_blank" rel="noreferrer">Live page</a>}</td>
              <td className="p-3">
                <Button aria-haspopup="dialog" onClick={() => setActionsPageId(p.id)}>Actions</Button>
                {actionsPageId === p.id && <Modal open title={`Actions for ${p.title}`} onClose={() => setActionsPageId(null)}>
                  <div className="flex flex-wrap items-center gap-2">{p.html && <Button onClick={() => { setActionsPageId(null); setOpenId(p.id); }}>Edit page</Button>}
                  {p.html && <Button disabled={!clientId || busyPageId !== null} onClick={async () => {
                    if (!clientId) return;
                    setBusyPageId(p.id);
                    setActionError(null);
                    try {
                      const { error } = await supabase.rpc("enqueue_agent_job", {
                        p_agent_key: "page_audit", p_client_id: clientId, p_input_table: "client_pages", p_input_id: p.id,
                      });
                      if (error) setActionError(error.message);
                      else setNotice("Page audit queued. Open the page to review suggested edits in Polish.");
                      setActionsPageId(null);
                    } finally { setBusyPageId(null); }
                  }}>Suggest edits</Button>}
                  {!p.html && <Button disabled={busyPageId !== null || !clientId} onClick={async () => {
                    if (!clientId) return;
                    setBusyPageId(p.id);
                    setActionError(null);
                    try {
                      const { error } = await supabase.rpc("enqueue_agent_job", {
                        p_agent_key: "landing_page", p_client_id: clientId, p_input_table: "client_pages", p_input_id: p.id,
                      });
                      if (error) throw error;
                      setActionsPageId(null);
                      setNotice("Page build queued.");
                      void refresh();
                    } catch (error) {
                      setActionError(error instanceof Error ? error.message : String((error as { message?: string }).message ?? error));
                      setActionsPageId(null);
                    } finally { setBusyPageId(null); }
                  }}>Build</Button>}
                {!isRecruitment && p.html && !p.published_url && pageLinks.some((link) => link.page_id === p.id) && (
                  <button
                    type="button"
                    onClick={() => { setActionsPageId(null); setFormPageId(p.id); }}
                    disabled={p.html.includes("<!-- aa-page-capture-form -->") || busyPageId !== null}
                    className="mb-3 rounded text-sm font-medium text-brand-strong hover:underline disabled:opacity-50"
                  >
                    {p.html.includes("<!-- aa-page-capture-form -->") ? "Lead form added" : "Add lead form to revision"}
                  </button>
                )}
                {pageLinks.some((link) => link.page_id === p.id &&
                  campaigns.some((campaign) => campaign.id === link.campaign_id &&
                    // 'both' is a v6 route like the other two; omitting it hid
                    // the approval button on a campaign that has pages to approve.
                    (campaign.acquisition_mode === "organic"
                      || campaign.acquisition_mode === "paid"
                      || campaign.acquisition_mode === "both"))) ? (
                  <PageApprovalButton pageId={p.id}
                    ready={Boolean(p.html && p.current_revision) &&
                      repos.some((repo) => repo.status === "ready" && Boolean(repo.pages_url))} />
                ) : <PublishButton
                  page={{
                    id: p.id,
                    title: p.title,
                    html: p.html,
                    publish_status: p.publish_status,
                    published_url: p.published_url,
                    site_repository_id: p.site_repository_id,
                  }}
                  repos={repos}
                  onPublished={() => void refresh()}
                />}
                    <Button disabled={busyPageId !== null} onClick={() => { setActionsPageId(null); void deletePage(p); }}>Delete page</Button>
                  </div>
                </Modal>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visiblePages.map((p) => (
            <Panel key={p.id} title={p.title}>
              <p className="text-sm capitalize text-muted-foreground">
                {p.status}
                {p.published_url ? " · live" : p.html ? " · built, not published" : ""}
              </p>
              {selectedCampaignId && <p className="mt-1 text-xs text-muted-foreground">Revision: {p.current_revision ?? "not built"} · Package: {(() => { const id = pageLinks.find((link) => link.page_id === p.id && link.campaign_id === selectedCampaignId)?.manifest_id; return id ? `v${manifestVersions[id] ?? "unknown"}` : "not version-bound"; })()} · Review request: {pageApprovalState[p.id] ?? "not requested for current package"}. The exact revision is rechecked before deployment.</p>}
              {p.html ? (
                <>
                  {p.meta_description && (
                    <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">
                      {p.meta_description}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpenId(p.id)}
                    className="mt-2 rounded text-sm font-medium text-brand-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Open the page
                  </button>
                </>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  Waiting for the agent to build this.
                </p>
              )}
              {p.published_url && (
                <p className="mt-1 truncate text-xs text-muted-foreground">{p.published_url}</p>
              )}
              <div className="mt-4 border-t border-border pt-3">
                {!isRecruitment && p.html && !p.published_url && pageLinks.some((link) => link.page_id === p.id) && (
                  <button
                    type="button"
                    onClick={() => setFormPageId(p.id)}
                    disabled={p.html.includes("<!-- aa-page-capture-form -->") || busyPageId !== null}
                    className="mb-3 rounded text-sm font-medium text-brand-strong hover:underline disabled:opacity-50"
                  >
                    {p.html.includes("<!-- aa-page-capture-form -->") ? "Lead form added" : "Add lead form to revision"}
                  </button>
                )}
                {pageLinks.some((link) => link.page_id === p.id &&
                  campaigns.some((campaign) => campaign.id === link.campaign_id &&
                    // 'both' is a v6 route like the other two; omitting it hid
                    // the approval button on a campaign that has pages to approve.
                    (campaign.acquisition_mode === "organic"
                      || campaign.acquisition_mode === "paid"
                      || campaign.acquisition_mode === "both"))) ? (
                  <PageApprovalButton pageId={p.id}
                    ready={Boolean(p.html && p.current_revision) &&
                      repos.some((repo) => repo.status === "ready" && Boolean(repo.pages_url))} />
                ) : <PublishButton
                  page={{
                    id: p.id,
                    title: p.title,
                    html: p.html,
                    publish_status: p.publish_status,
                    published_url: p.published_url,
                    site_repository_id: p.site_repository_id,
                  }}
                  repos={repos}
                  onPublished={() => void refresh()}
                />}
              </div>

              {isRecruitment && (
                <div className="mt-4 border-t border-border pt-3">
                  <label htmlFor={`page-ad-${p.id}`} className="mb-1 block text-xs text-muted-foreground">
                    The ad this page is for
                  </label>
                  {/* Saves on change rather than behind a button: there is one
                      field, and a second click to confirm one choice is a
                      click nobody thanks you for. */}
                  <select
                    id={`page-ad-${p.id}`}
                    value={p.reference_asset_id ?? ""}
                    onChange={(event) => void setReferenceAsset(p, event.target.value)}
                    disabled={busyPageId !== null}
                    className="w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <option value="">Not tied to an ad</option>
                    {ads.map((ad) => (
                      <option key={ad.id} value={ad.id}>
                        {ad.title ?? "Untitled"}
                        {ad.ref_number ? ` · ${ad.ref_number}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="mt-4 border-t border-border pt-3">
                {!isRecruitment && !selectedCampaignId && (
                <label htmlFor={`page-campaign-${p.id}`} className="mb-1 block text-xs text-muted-foreground">
                  Campaign for {p.title}
                </label>
                )}
                {!isRecruitment && !selectedCampaignId && (
                <select
                  id={`page-campaign-${p.id}`}
                  value={campaignSelections[p.id] ?? pageLinks.find((link) => link.page_id === p.id)?.campaign_id ?? ""}
                  onChange={(event) => setCampaignSelections((previous) => ({ ...previous, [p.id]: event.target.value }))}
                  disabled={busyPageId !== null}
                  className="w-full rounded-md border border-border bg-card px-2 py-2 text-sm text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <option value="">Not linked to a campaign</option>
                  {campaigns.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>{campaign.name} · {campaign.status}</option>
                  ))}
                </select>
                )}
                <div className="mt-2 flex items-center gap-3">
                  {!isRecruitment && !selectedCampaignId && (
                  <button
                    type="button"
                    onClick={() => void saveCampaign(p)}
                    disabled={busyPageId !== null || (campaignSelections[p.id] ?? "") === (pageLinks.find((link) => link.page_id === p.id)?.campaign_id ?? "")}
                    className="rounded text-sm font-medium text-brand-strong hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busyPageId === p.id ? "Saving…" : "Save campaign"}
                  </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deletePage(p)}
                    disabled={busyPageId !== null}
                    className="inline-flex items-center gap-1 rounded text-sm text-destructive hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete page
                  </button>
                  {/* Beside Delete on purpose: archiving is the answer almost
                      every time somebody reaches for Delete on a finished
                      page, and it keeps the page and its published URL. */}
                  <ArchiveAction
                    clientId={clientId}
                    table="client_pages"
                    id={p.id}
                    archived={false}
                    noun="page"
                    onDone={() => void refresh()}
                    onError={setActionError}
                  />
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}

      <FormModal
        open={formPageId !== null}
        onClose={() => setFormPageId(null)}
        title="Add a lead form"
        intro="This adds a no-script form to a new page revision before approval. The capture endpoint starts disabled; activate it in Sales OS Capture before testing the published page."
        submitLabel="Add form"
        fields={[
          { name: "route_package_id", label: "Campaign route package", kind: "select", required: true,
            hint: "Choose the exact route version this form measures. A new campaign plan needs a new form revision.",
            options: [
              ...routePackages.filter((route) => {
                const campaignId = pageLinks.find((link) => link.page_id === formPageId)?.campaign_id;
                return route.campaign_id === campaignId
                  && route.version === Math.max(...routePackages.filter((p) => p.campaign_id === campaignId && p.route === route.route).map((p) => p.version));
              }).map((route) => ({ value: route.id,
                label: `${route.route === "paid" ? `Paid ${route.paid_platform ?? ""}` : "Organic"} · v${route.version} · ${route.id.slice(0, 8)}` })),
            ] },
          { name: "consent_wording", label: "Consent wording shown beside the checkbox", kind: "textarea", required: true },
          { name: "source_channel", label: "Source channel", kind: "text", required: true, placeholder: "paid_search" },
        ]}
        onSubmit={async (values) => {
          const page = pages.find((candidate) => candidate.id === formPageId);
          const linkedCampaigns = pageLinks.filter((link) => link.page_id === formPageId);
          const campaignId = linkedCampaigns[0]?.campaign_id;
          const runtimeBase = (import.meta.env.VITE_AGENT_RUNTIME_URL as string | undefined)?.replace(/\/+$/, "");
          if (!clientId || !page?.html || !campaignId || !runtimeBase) throw new Error("A built campaign page and runtime URL are required.");
          if (linkedCampaigns.length !== 1) throw new Error("Link this page to exactly one campaign before adding its form.");
          if (page.published_url) throw new Error("A published page needs a separate republish review.");
          const consentWording = String(values.consent_wording ?? "").trim();
          const sourceChannel = String(values.source_channel ?? "").trim();
          const routePackageId = String(values.route_package_id ?? "").trim();
          if (!routePackages.some((route) => route.id === routePackageId && route.campaign_id === campaignId))
            throw new Error("Select a route package linked to this campaign.");
          if (!sourceChannel) throw new Error("A source channel is required for attribution.");
          appendPageCaptureForm(page.html, runtimeBase, "a".repeat(64), consentWording);
          const endpoint = await createEndpoint({ clientId, purpose: "page_form", consentWording,
            campaignId, pageId: page.id, sourceChannel, routePackageId });
          const html = appendPageCaptureForm(page.html, runtimeBase, endpoint.token, consentWording);
          const { error } = await supabase.rpc("record_page_revision", {
            p_page_id: page.id, p_html: html, p_source: "manual_edit",
            p_summary: "Added reviewed lead capture form", p_reason: "Connect the page to consented Sales OS capture",
          });
          if (error) throw new Error(`The page revision failed; disable unused capture endpoint ${endpoint.endpointId}. ${error.message}`);
          setNotice("Lead form saved as a new revision. Activate its endpoint in Sales OS Capture, then request approval of this exact page version.");
        }}
        onSaved={() => { setFormPageId(null); void refresh(); }}
      />

      <FormModal
        open={buildOpen}
        onClose={() => {
          setBuildOpen(false);
          setAiBrief(null);
        }}
        title="Build Page"
        draftKey={selectedCampaignId ? undefined : `page:${pageType}:${clientId}`}
        intro="Upload finished HTML when the page already exists, or leave the file empty to queue the page agent."
        fields={selectedCampaignId ? fields.map((field) => field.name === "campaign_id"
          ? { ...field, options: [{ value: selectedCampaignId, label: campaignName ?? "Current campaign" }] }
          : field) : fields}
        submitLabel="Save page"
        initialValues={selectedCampaignId ? { campaign_id: selectedCampaignId, ...(aiBrief ? { brief: aiBrief } : {}) } : aiBrief ? { brief: aiBrief } : undefined}
        resetKey={aiBrief}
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
          const title = (v.title as string).trim();
          const brief = typeof v.brief === "string" ? v.brief.trim() : "";
          const campaignId = selectedCampaignId ?? (typeof v.campaign_id === "string" ? v.campaign_id : "");
          const referenceAssetId =
            typeof v.reference_asset_id === "string" && v.reference_asset_id
              ? v.reference_asset_id
              : null;
          const htmlFile = v.html_file instanceof File ? v.html_file : null;
          const html = htmlFile ? await htmlFile.text() : "";
          if (!htmlFile && !brief) {
            throw new Error("What this page is for is required unless you upload a built HTML file.");
          }
          if (htmlFile && !html.trim()) {
            throw new Error("That HTML file is empty.");
          }

          const { data, error } = await supabase
            .from("client_pages")
            .insert({
              client_id: clientId,
              page_type: pageType,
              title,
              brief: brief || null,
              html: htmlFile ? html : null,
              body: htmlFile ? `# ${title}\n\nImported from ${htmlFile.name}.` : null,
              meta_title: htmlFile ? title : null,
              meta_description: htmlFile && brief ? brief : null,
              built_at: htmlFile ? new Date().toISOString() : null,
              reference_asset_id: referenceAssetId,
            })
            .select("id")
            .single();
          if (error) throw error;

          if (campaignId) {
            const { error: linkError } = await supabase.from("campaign_artifacts").insert({
              campaign_id: campaignId,
              client_id: clientId,
              kind: "landing_page",
              page_id: data.id,
            });
            if (linkError) throw new Error(linkError.message);
          }

          if (htmlFile) {
            setNotice(campaignId ? "Page uploaded and linked to the campaign." : "Page uploaded.");
            return;
          }

          const { error: jobError } = await supabase.rpc("enqueue_agent_job", {
            p_agent_key: "landing_page",
            p_client_id: clientId,
            p_input_table: "client_pages",
            p_input_id: data.id,
          });
          if (jobError) throw new Error(jobError.message);
          setNotice(campaignId ? "Queued. The agent is writing the campaign page now." : "Queued. The agent is writing the page now.");
        }}
        onSaved={() => {
          setAiBrief(null);
          void refresh();
        }}
      />

      {clientId && (
        <GenerateWithAIDialog<{ ask: string }>
          open={briefing}
          title="Brief the page"
          intro="The page agent already reads your offer strategy, ICP, brand voice and cleared proof. This writes the ask it starts from — what this page is doing that your other pages are not."
          label="Anything to steer it (optional)"
          placeholder="What this page is for, the one action it should ask for, anything it must not promise. Leave it blank and it will propose what the records say this page should do."
          footnote="It will not name a price or a guarantee. Pages you already have are read, so this one is briefed to do something they do not."
          endpoint="/admin/briefs/draft"
          payload={{ clientId, kind: "page", variant: pageType }}
          requireNotes={false}
          onClose={() => setBriefing(false)}
          onGenerated={(draft) => {
            setAiBrief(draft.ask);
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
            className="relative flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
              <h2 className="text-base font-semibold text-card-foreground">{open.title}</h2>
              <button
                type="button"
                onClick={() => setOpenId(null)}
                className="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <PagePreview
                html={open.html}
                publishedUrl={open.published_url}
                builtAt={open.built_at}
                title={open.title}
                key={`${open.id}:${open.current_revision}`}
                onSaveHtml={async (html) => {
                  const problem = htmlSafetyProblem(html);
                  if (problem) throw new Error(problem);
                  const { data: current, error: readError } = await supabase.from("client_pages")
                    .select("current_revision, meta_title, meta_description, body").eq("id", open.id).single();
                  if (readError) throw new Error(readError.message);
                  if (current.current_revision !== open.current_revision) {
                    throw new Error("The page has a newer revision. Reopen the editor before saving.");
                  }
                  const { error } = await supabase.rpc("record_page_revision", {
                    p_page_id: open.id,
                    p_html: html,
                    p_source: "manual_edit",
                    p_summary: "Edited HTML in the page builder",
                    p_meta_title: current.meta_title ?? undefined,
                    p_meta_description: current.meta_description ?? undefined,
                    p_body: current.body ?? undefined,
                  });
                  if (error) throw new Error(error.message);
                  await refresh();
                }}
              />
              {/* Polish happens here, before anything is pushed to a repo. A
                  page on a Pages-served branch is public the instant it lands,
                  so the place to fix gaps is before the push, not after. */}
              {clientId && open.html && (
                <div className="mt-6">
                  <PagePolish
                    pageId={open.id}
                    clientId={clientId}
                    currentRevision={open.current_revision}
                    onChanged={refresh}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
