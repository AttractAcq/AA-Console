import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { from, rpc, useParams, useAgentJobs, createEndpoint, inserts, deletes, rows } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  useParams: vi.fn(),
  useAgentJobs: vi.fn(),
  createEndpoint: vi.fn(),
  inserts: [] as Array<{ table: string; value: unknown }>,
  deletes: [] as Array<{ table: string; filters: Array<[string, unknown]> }>,
  rows: {
    pages: [] as Array<{ id: string; title: string; status: string; html: string | null; published_url: string | null }>,
    links: [] as Array<{ id: string; page_id: string; campaign_id: string }>,
    routes: [] as Array<{ id: string; campaign_id: string; route: string; paid_platform: string | null; version: number; plan_fingerprint: string }>,
  },
}));

vi.mock("../../lib/supabase", () => ({
  supabase: { from, rpc },
}));
vi.mock("react-router-dom", () => ({
  useParams,
  // Link renders as an anchor so tests can still find navigation by role.
  Link: ({ to, children, ...rest }: { to: string; children?: unknown }) =>
    createElement("a", { href: to, ...rest }, children as never),
}));
vi.mock("../../lib/useAgentJobs", () => ({ useAgentJobs }));
vi.mock("../../lib/leadCapture", () => ({ createEndpoint }));
vi.mock("../../components/pages/PagePreview", () => ({ PagePreview: () => null }));

import { PageBuilderPanel } from "./PageBuilderPanel";

const campaign = { id: "campaign-1", name: "Christmas Sale", status: "planning" };

beforeEach(() => {
  vi.clearAllMocks();
  inserts.length = 0;
  deletes.length = 0;
  rows.pages = [];
  rows.links = [];
  rows.routes = [];
  useParams.mockReturnValue({ clientId: "client-1" });
  useAgentJobs.mockReturnValue({ inFlight: [], recentFailures: [] });
  rpc.mockResolvedValue({ error: null });
  createEndpoint.mockResolvedValue({ endpointId: "endpoint-1", token: "a".repeat(64) });
  from.mockImplementation((table: string) => {
    let deleting = false;
    const filters: Array<[string, unknown]> = [];
    const chain = {
      select: () => chain,
      eq: (field: string, value: unknown) => { filters.push([field, value]); return chain; },
      in: (field: string, value: unknown) => { filters.push([field, value]); return chain; },
      is: (field: string, value: unknown) => { filters.push([field, value]); return chain; },
      order: () => chain,
      limit: () => chain,
      single: () => Promise.resolve({ data: { id: "page-1" }, error: null }),
      delete: () => { deleting = true; deletes.push({ table, filters }); return chain; },
      insert: (value: unknown) => {
        inserts.push({ table, value });
        if (table === "campaign_artifacts") {
          const link = value as { page_id: string; campaign_id: string };
          rows.links.push({ id: "link-1", page_id: link.page_id, campaign_id: link.campaign_id });
          return Promise.resolve({ error: null });
        }
        return chain;
      },
      then: (resolve: (value: unknown) => unknown) => {
        const deletedLinks = deleting && table === "campaign_artifacts" ? [...rows.links] : [];
        if (deletedLinks.length) rows.links = [];
        return Promise.resolve({
          error: null,
          data: deleting
            ? table === "client_pages" ? [{ id: "page-1" }] : deletedLinks.map((link) => ({ id: link.id }))
            : table === "client_campaigns" ? [campaign]
              : table === "campaign_route_packages_v6" ? rows.routes
              : table === "campaign_action_approvals" || table === "campaign_manifest_versions" ? []
              : table === "client_pages" ? rows.pages : rows.links,
        }).then(resolve);
      },
    };
    return chain;
  });
});

it("links an already-built page to a campaign and can clear that link", async () => {
  rows.pages = [{ id: "page-1", title: "Existing page", status: "approved", html: "<html>Ready</html>", published_url: null }];
  render(<PageBuilderPanel />);
  const selector = await screen.findByLabelText("Campaign for Existing page");
  await screen.findByRole("option", { name: "Christmas Sale · planning" });
  fireEvent.change(selector, { target: { value: "campaign-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Save campaign" }));
  await waitFor(() => expect(inserts).toEqual(expect.arrayContaining([
    expect.objectContaining({ table: "campaign_artifacts", value: expect.objectContaining({ page_id: "page-1", campaign_id: "campaign-1", client_id: "client-1" }) }),
  ])));

  await screen.findByRole("status");
  fireEvent.change(selector, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save campaign" }));
  await waitFor(() => expect(deletes).toEqual(expect.arrayContaining([
    expect.objectContaining({ table: "campaign_artifacts", filters: expect.arrayContaining([["client_id", "client-1"], ["page_id", "page-1"], ["id", ["link-1"]]]) }),
  ])));
});

it("confirms and deletes only the selected client's page", async () => {
  rows.pages = [{ id: "page-1", title: "Old page", status: "approved", html: "<html>Ready</html>", published_url: null }];
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<PageBuilderPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Delete page" }));
  await waitFor(() => expect(deletes).toEqual(expect.arrayContaining([
    expect.objectContaining({ table: "client_pages", filters: expect.arrayContaining([["id", "page-1"], ["client_id", "client-1"], ["page_type", "landing"]]) }),
  ])));
  expect(confirm).toHaveBeenCalled();
  confirm.mockRestore();
});

it("uploads a built HTML page and links it to the selected campaign without queueing the agent", async () => {
  render(<PageBuilderPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Build Page" }));
  fireEvent.change(await screen.findByLabelText(/Page title/), { target: { value: "Christmas Sale landing" } });
  await screen.findByText("Christmas Sale · planning");
  fireEvent.change(screen.getByLabelText(/Campaign/), { target: { value: "campaign-1" } });
  fireEvent.change(screen.getByLabelText(/Built HTML file/), {
    target: { files: [new File(["<!doctype html><html><body>Ready</body></html>"], "landing.html", { type: "text/html" })] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save page" }));

  await waitFor(() => expect(inserts).toEqual(expect.arrayContaining([
    expect.objectContaining({
      table: "client_pages",
      value: expect.objectContaining({
        client_id: "client-1",
        title: "Christmas Sale landing",
        html: "<!doctype html><html><body>Ready</body></html>",
        built_at: expect.any(String),
      }),
    }),
    expect.objectContaining({
      table: "campaign_artifacts",
      value: {
        campaign_id: "campaign-1",
        client_id: "client-1",
        kind: "landing_page",
        page_id: "page-1",
      },
    }),
  ])));
  expect(rpc).not.toHaveBeenCalledWith("enqueue_agent_job", expect.anything());
});

it("locks the build page form to its Campaign Factory campaign", async () => {
  render(<PageBuilderPanel campaignId="campaign-1" />);
  fireEvent.click(screen.getByRole("button", { name: "Build Page" }));
  fireEvent.change(await screen.findByLabelText(/Page title/), { target: { value: "Campaign landing" } });
  expect(screen.getByLabelText("Campaign")).toHaveValue("campaign-1");
  fireEvent.change(screen.getByLabelText(/What this page is for/), { target: { value: "Book consults" } });
  fireEvent.click(screen.getByRole("button", { name: "Save page" }));
  await waitFor(() => expect(inserts).toEqual(expect.arrayContaining([
    expect.objectContaining({ table: "campaign_artifacts", value: expect.objectContaining({ campaign_id: "campaign-1", kind: "landing_page" }) }),
  ])));
});

it("shows only pages linked to the selected campaign after creation", async () => {
  rows.pages = [
    { id: "page-1", title: "Campaign landing", status: "approved", html: "<h1>Ready</h1>", published_url: null },
    { id: "page-2", title: "Other landing", status: "approved", html: "<h1>Other</h1>", published_url: null },
  ];
  rows.links = [
    { id: "link-1", page_id: "page-1", campaign_id: "campaign-1" },
    { id: "link-2", page_id: "page-2", campaign_id: "campaign-2" },
  ];
  render(<PageBuilderPanel campaignId="campaign-1" />);
  expect(await screen.findByText("Campaign landing")).toBeInTheDocument();
  expect(screen.queryByText("Other landing")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open the page" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Build Page" })).toBeInTheDocument();
});

it("queues the page agent when no HTML file is uploaded and still links the campaign", async () => {
  render(<PageBuilderPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Build Page" }));
  fireEvent.change(await screen.findByLabelText(/Page title/), { target: { value: "Agent-built page" } });
  await screen.findByText("Christmas Sale · planning");
  fireEvent.change(screen.getByLabelText(/Campaign/), { target: { value: "campaign-1" } });
  fireEvent.change(screen.getByLabelText(/What this page is for/), { target: { value: "Write the festive campaign page." } });
  fireEvent.click(screen.getByRole("button", { name: "Save page" }));

  await waitFor(() => expect(rpc).toHaveBeenCalledWith("enqueue_agent_job", {
    p_agent_key: "landing_page",
    p_client_id: "client-1",
    p_input_table: "client_pages",
    p_input_id: "page-1",
  }));
  expect(inserts).toEqual(expect.arrayContaining([
    expect.objectContaining({
      table: "campaign_artifacts",
      value: expect.objectContaining({ campaign_id: "campaign-1", page_id: "page-1" }),
    }),
  ]));
});

it("requires a brief when there is no uploaded HTML", async () => {
  render(<PageBuilderPanel />);
  fireEvent.click(screen.getByRole("button", { name: "Build Page" }));
  fireEvent.change(await screen.findByLabelText(/Page title/), { target: { value: "No brief" } });
  fireEvent.click(screen.getByRole("button", { name: "Save page" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("required unless you upload a built HTML file");
  expect(inserts).toEqual([]);
});

it("saves the consented form in a page revision before requesting approval", async () => {
  vi.stubEnv("VITE_AGENT_RUNTIME_URL", "https://runtime.example.test");
  try {
    rows.pages = [{ id: "page-1", title: "Campaign landing", status: "approved",
      html: "<!doctype html><html><body><h1>Offer</h1></body></html>", published_url: null }];
    rows.links = [{ id: "link-1", page_id: "page-1", campaign_id: "campaign-1" }];
    rows.routes = [{ id: "route-1", campaign_id: "campaign-1", route: "paid", paid_platform: "meta", version: 1, plan_fingerprint: "a".repeat(32) }];
    render(<PageBuilderPanel campaignId="campaign-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Actions" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add lead form to revision" }));
    fireEvent.change(screen.getByLabelText(/Consent wording shown/), { target: { value: "I agree to be contacted." } });
    fireEvent.change(screen.getByLabelText(/Source channel/), { target: { value: "paid_search" } });
    fireEvent.change(screen.getByLabelText(/Campaign route package/), { target: { value: "route-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add form" }));
    await waitFor(() => expect(createEndpoint).toHaveBeenCalledWith(expect.objectContaining({
      clientId: "client-1", purpose: "page_form", campaignId: "campaign-1", pageId: "page-1",
      sourceChannel: "paid_search", consentWording: "I agree to be contacted.",
      routePackageId: "route-1",
    })));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("record_page_revision", expect.objectContaining({
      p_page_id: "page-1", p_source: "manual_edit",
      p_html: expect.stringContaining(`https://runtime.example.test/public/lead/form/${"a".repeat(64)}`),
    })));
  } finally {
    vi.unstubAllEnvs();
  }
});
