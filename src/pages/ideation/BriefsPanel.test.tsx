import { fireEvent, render, screen } from "@testing-library/react";
import { composeBody, composeAvatarBody, composeEditorBody } from "../../../agent-runtime/src/agents/brief/fields";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

function savedReel() {
  const frames = [4, 5].map(duration_sec => ({ beat: "Pan to the bench.", opening_state: "Start at the window.",
    duration_sec, shot_source_kind: "ai_generated", motion_preset: "slow_pan" }));
  const input = { frames, hook: "Old hook", argument: "Old argument", script: "SHOT 1: Start here.\nSHOT 2: Finish here.",
    call_to_action: "Book a visit.", visual_direction: "Overhead.", shot_requirements: "Opening frames." };
  return { ...input, content_format: "reel", format_code: "F6", frame_count: 2, frame_plan: frames.map(f => JSON.stringify(f)),
    body: composeBody("video", input, "reel"), avatar_brief: composeAvatarBody(input), editor_brief: composeEditorBody(input) };
}

const { briefStatus, update, eq, resultRow, excludeProof } = vi.hoisted(() => ({
  briefStatus: { value: "in_production", media: "text" }, update: vi.fn(), eq: vi.fn(),
  resultRow: { found: true, independent: false }, excludeProof: vi.fn(),
}));

vi.mock("../../lib/useAgentJobs", () => ({ useAgentJobs: () => ({ inFlight: [], recentFailures: [] }) }));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    rpc: excludeProof,
    from: (table: string) => {
      const data = table === "client_briefs" ? [{
        id: "brief-1", title: "Founder video", body: "Record the founder", media_type: "video",
        content_format: "single", target_platform: "instagram", brief_ref: "BR-1",
        ...(briefStatus.value === "draft" ? {
          media_type: briefStatus.media, argument: "Old argument", script: "Old script", updated_at: "revision-1",
          body: "## Argument\n\nOld argument\n\n## Script\n\nOld script", purpose: "client", archived_at: null,
          ...(briefStatus.media === "video" ? savedReel() : {}),
          ...(briefStatus.media === "image" ? {
            visual_direction: "Old art direction", proof_asset_id: resultRow.independent ? null : "raw",
            excluded_artwork_proof_id: resultRow.independent ? "raw" : null,
            body: "## Visual direction\n\nOld art direction\n\n## Argument\n\nOld argument\n\n## Script\n\nOld script",
          } : {}),
        } : {}),
        status: briefStatus.value, source_idea_id: "idea-1", created_at: "2026-10-10",
      }] : table === "job_assignments" ? (briefStatus.value === "draft" ? [] : [{
        id: "assignment-1", brief_id: "brief-1", stage: "delivered", asset_id: "asset-1",
        team_members: { name: "Taylor" },
      }]) : [{ assignment_id: "assignment-1", email_status: "skipped" }];
      const result = { data, error: null };
      const chain = {
        update: (payload: unknown) => { update(payload); return chain; },
        maybeSingle: () => Promise.resolve({ data: resultRow.found ? { id: "brief-1" } : null, error: null }),
        select: () => chain, eq: (...args: unknown[]) => { eq(...args); return chain; }, neq: () => chain, is: () => chain,
        order: () => chain, limit: () => chain, in: () => Promise.resolve(result),
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
      };
      return chain;
    },
  },
}));
vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()),
  useParams: () => ({ clientId: "client-1" }),
}));

import { BriefsPanel } from "./BriefsPanel";

describe("BriefsPanel human Create handoff", () => {
  beforeEach(() => { briefStatus.value = "in_production"; });
  it("shows the delivered assignment and missing email without hiding the work", async () => {
    render(<MemoryRouter initialEntries={["/?tab=briefs&brief=brief-1"]}><BriefsPanel /></MemoryRouter>);
    expect(await screen.findByText(/Taylor: delivered/)).toBeInTheDocument();
    expect(screen.getByText(/assigned, email not sent/)).toBeInTheDocument();
    // The row's actions moved behind one menu, named after the brief.
    fireEvent.click(screen.getByRole("button", { name: /^Actions for / }));
    expect(await screen.findByRole("menuitem", { name: "View delivery" })).toBeInTheDocument();
  });
  it("shows an archived production brief on Create", async () => {
    render(<MemoryRouter initialEntries={["/?brief=brief-1"]}><BriefsPanel stage="create" /></MemoryRouter>);
    expect(await screen.findByText(/Taylor: delivered/)).toBeInTheDocument();
    expect(screen.getByLabelText("Content production stages")).toHaveTextContent("Create");
  });
  it.each(["approved", "in_production", "complete"])("queues the local video worker from a %s video brief", async (status) => {
    briefStatus.value = status;
    excludeProof.mockClear();
    excludeProof.mockResolvedValue({ data: "job-1", error: null });
    render(<MemoryRouter><BriefsPanel /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Video" }));
    expect(await screen.findByText("Founder video")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Actions for / }));
    expect(screen.queryByRole("menuitem", { name: "Start code video from brief" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Generate video" }));
    expect(await screen.findByText(/Video render queued/)).toBeInTheDocument();
    expect(excludeProof).toHaveBeenCalledWith("request_local_video_v1", expect.objectContaining({ p_brief_id: "brief-1" }));
  });
});

describe("reviewing the source brief before building", () => {
  it.each([true, false])("saves both fields and the worker body only on the same draft revision (found=%s)", async found => {
    briefStatus.value = "draft";
    briefStatus.media = "text";
    resultRow.found = found;
    update.mockClear();
    eq.mockClear();
    render(<MemoryRouter initialEntries={["/?tab=briefs&brief=brief-1"]}><BriefsPanel /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /^Actions for / }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit draft copy" }));
    fireEvent.change(screen.getByDisplayValue("Old argument"), { target: { value: "New argument" } });
    fireEvent.change(screen.getByDisplayValue("Old script"), { target: { value: "New script" } });
    fireEvent.click(screen.getByRole("button", { name: "Save brief" }));
    expect(await screen.findByText(found ? "Brief saved." : /Refresh before saving/)).toBeInTheDocument();
    expect(update).toHaveBeenCalledExactlyOnceWith({
      argument: "New argument", script: "New script", body: "## Argument\n\nNew argument\n\n## Script\n\nNew script",
    });
    for (const filter of [["id", "brief-1"], ["client_id", "client-1"], ["updated_at", "revision-1"], ["status", "draft"]]) {
      expect(eq).toHaveBeenCalledWith(...filter);
    }
  });
  it("saves art direction with both copy fields on the reviewed single image", async () => {
    briefStatus.value = "draft";
    briefStatus.media = "image";
    resultRow.found = true;
    update.mockClear();
    render(<MemoryRouter initialEntries={["/?brief=brief-1"]}><BriefsPanel /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /^Actions for / }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit draft copy" }));
    fireEvent.change(screen.getByDisplayValue("Old art direction"), { target: { value: "Use the original PNG." } });
    fireEvent.click(screen.getByRole("button", { name: "Save brief" }));
    expect(await screen.findByText("Brief saved.")).toBeInTheDocument();
    expect(update).toHaveBeenCalledExactlyOnceWith({
      script: "Old script", argument: "Old argument", visual_direction: "Use the original PNG.",
      body: "## Visual direction\n\nUse the original PNG.\n\n## Argument\n\nOld argument\n\n## Script\n\nOld script",
    });
    expect(eq).toHaveBeenCalledWith("media_type", "image");
  });
});

it("removes the exact active source from artwork and displays the independent generation hold", async () => {
  briefStatus.value = "draft";
  briefStatus.media = "image";
  resultRow.independent = false;
  excludeProof.mockImplementation(async () => {
    resultRow.independent = true;
    return { error: null };
  });
  render(<MemoryRouter initialEntries={["/?brief=brief-1"]}><BriefsPanel /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /^Actions for / }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Exclude proof from artwork" }));
  expect(await screen.findByText("Independent artwork · generation held")).toBeInTheDocument();
  expect(excludeProof.mock.calls.filter(([name]) => name === "exclude_brief_artwork_proof")).toHaveLength(1);
  expect(excludeProof).toHaveBeenCalledWith("exclude_brief_artwork_proof", {
    p_client_id: "client-1", p_brief_id: "brief-1", p_revision: "revision-1", p_proof_id: "raw",
  });
  fireEvent.click(screen.getByRole("button", { name: /^Actions for / }));
  expect(screen.queryByRole("menuitem", { name: "Approve & build" })).toBeNull();
  resultRow.independent = false;
});

it("queues one permitted image without a reference picker and reopens the filed result", async () => {
  briefStatus.value = "draft";
  briefStatus.media = "image";
  resultRow.independent = true;
  let queued = false;
  excludeProof.mockImplementation(async name => {
    if (name === "queue_reviewed_image_attempt") queued = true;
    return { data: name === "reviewed_image_attempt_state"
      ? [{ brief_id: "brief-1", job_id: queued ? "job" : null, asset_id: queued ? "asset" : null }]
      : "job", error: null };
  });
  render(<MemoryRouter initialEntries={["/?brief=brief-1"]}><BriefsPanel /></MemoryRouter>);
  await screen.findByText("Independent artwork");
  fireEvent.click(screen.getByRole("button", { name: /^Actions for / }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Generate one image draft" }));
  await screen.findByText(/Image draft queued/);
  fireEvent.click(screen.getByRole("button", { name: /^Actions for / }));
  expect(await screen.findByRole("menuitem", { name: "Open image draft" })).toBeInTheDocument();
  expect(screen.queryByRole("menuitem", { name: "Generate one image draft" })).toBeNull();
  resultRow.independent = false;
});


it("saves the current client’s draft reel and renderer inputs together through the reviewer form", async () => {
  briefStatus.value = "draft";
  briefStatus.media = "video";
  resultRow.found = true;
  update.mockClear();
  render(<MemoryRouter initialEntries={["/?brief=brief-1"]}><BriefsPanel /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /^Actions for / }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit draft reel" }));
  fireEvent.change(screen.getByDisplayValue("Book a visit."), { target: { value: "Finish here." } });
  fireEvent.change(screen.getAllByDisplayValue("Start at the window.")[0], { target: { value: "Start at the cart." } });
  fireEvent.click(screen.getByRole("button", { name: "Save reel brief" }));
  expect(await screen.findByText("Reel brief saved.")).toBeInTheDocument();
  const patch = update.mock.calls[0][0];
  expect(update).toHaveBeenCalledTimes(1);
  expect(patch.call_to_action).toBe("Finish here.");
  for (const doc of [patch.body, patch.editor_brief, patch.avatar_brief]) expect(doc).not.toContain("Book a visit.");
  expect(patch.body).toContain("## Call to action\n\nFinish here.");
  expect(JSON.parse(patch.frame_plan[0]).opening_state).toBe("Start at the cart.");
  for (const text of [patch.avatar_brief, patch.editor_brief, patch.body]) expect(text).toContain("Start at the cart.");
  for (const filter of [["id", "brief-1"], ["client_id", "client-1"], ["updated_at", "revision-1"], ["status", "draft"], ["content_format", "reel"]]) {
    expect(eq).toHaveBeenCalledWith(...filter);
  }
});
