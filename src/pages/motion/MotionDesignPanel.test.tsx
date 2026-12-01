import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, rpc, update } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), update: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from, rpc } }));
vi.mock("react-router-dom", () => ({ useParams: () => ({ clientId: "client-1" }) }));
vi.mock("../../lib/useSignedPreviewPaths", () => ({
  useSignedPreviewPaths: () => new Map([["client-1/vsl.mp4", "https://example.test/vsl.mp4"]]),
}));
vi.mock("../../components/video/VideoRevisions", () => ({
  VideoRevisions: ({ assetId }: { assetId: string }) => <p>revisions:{assetId}</p>,
}));

import { MotionDesignPanel } from "./MotionDesignPanel";

type Tables = Record<string, unknown[]>;

/** A query builder that resolves to the rows for its table, whatever the filters. */
function serve(tables: Tables) {
  from.mockImplementation((table: string) => {
    const result = Promise.resolve({ data: tables[table] ?? [], error: null });
    const query: Record<string, unknown> = {
      select: () => query, eq: () => query, in: () => query, order: () => query,
      limit: () => result, then: result.then.bind(result),
      update: (patch: unknown) => { update(table, patch); return query; },
      maybeSingle: () => Promise.resolve({ data: { id: "brief-1" }, error: null }),
    };
    return query;
  });
}

const request = (over: Record<string, unknown> = {}) => ({
  id: "vsl-1", prompt: "Sell the scope sheet to builders who lose weekends to quotes.",
  target_seconds: 60, status: "written", brief_id: "brief-1", error: null, created_at: "2026-12-01T10:00:00Z", ...over,
});
const brief = (status: string) => ({ id: "brief-1", title: "The scope sheet VSL", status,
  updated_at: "2026-12-01T10:05:00Z", body: "## Storyboard\n\n1. Hook" });

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockResolvedValue({ data: "id", error: null });
});

describe("Motion Design VSLs", () => {
  it("requests a VSL from a prompt and a length", async () => {
    serve({ vsl_requests: [] });
    const user = userEvent.setup();
    render(<MotionDesignPanel />);
    expect(await screen.findByText("No VSLs yet for this client.")).toBeInTheDocument();
    const write = screen.getByRole("button", { name: "Write storyboard" });
    expect(write).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: /What should this VSL do/ }), "A ninety second VSL for the scope sheet offer.");
    await user.selectOptions(screen.getByRole("combobox", { name: /Length/ }), "90");
    await user.click(write);
    expect(rpc).toHaveBeenCalledWith("request_vsl_v1", {
      p_client_id: "client-1", p_prompt: "A ninety second VSL for the scope sheet offer.", p_target_seconds: 90,
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/VSL requested/);
  });

  it("shows a storyboard for approval and approves only that exact draft", async () => {
    serve({ vsl_requests: [request()], client_briefs: [brief("draft")] });
    const user = userEvent.setup();
    render(<MotionDesignPanel />);
    expect(await screen.findByText("The scope sheet VSL")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Render VSL" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "View storyboard" }));
    expect(screen.getByText("Storyboard")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve storyboard" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith("client_briefs", { status: "approved" }));
  });

  it("renders an approved VSL and shows the cut with its revisions", async () => {
    serve({
      vsl_requests: [request()], client_briefs: [brief("approved")],
      client_media_assets: [{ id: "asset-1", brief_id: "brief-1", render_path: "client-1/vsl.mp4",
        review_status: "pending", created_at: "2026-12-01T11:00:00Z" }],
      agent_jobs: [{ input_id: "brief-1", status: "completed", error: null, created_at: "2026-12-01T10:30:00Z" }],
    });
    const user = userEvent.setup();
    render(<MotionDesignPanel />);
    const video = await screen.findByLabelText("The scope sheet VSL video");
    expect(video).toHaveAttribute("src", "https://example.test/vsl.mp4");
    expect(screen.getByText("revisions:asset-1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Render again" }));
    expect(rpc).toHaveBeenCalledWith("request_local_video_v1", {
      p_brief_id: "brief-1", p_expected_updated_at: "2026-12-01T10:05:00Z",
    });
  });

  it("says why a storyboard failed and holds the render button while one runs", async () => {
    serve({ vsl_requests: [request({ status: "failed", brief_id: null, error: "The storyboard did not meet the contract." })] });
    const { unmount } = render(<MotionDesignPanel />);
    expect(await screen.findByText("The storyboard did not meet the contract.")).toBeInTheDocument();
    unmount();
    serve({ vsl_requests: [request()], client_briefs: [brief("approved")],
      agent_jobs: [{ input_id: "brief-1", status: "running", error: null, created_at: "2026-12-01T10:30:00Z" }] });
    render(<MotionDesignPanel />);
    expect(await screen.findByRole("button", { name: "Rendering…" })).toBeDisabled();
  });
});
