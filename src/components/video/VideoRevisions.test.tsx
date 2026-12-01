import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { rpc, rows } = vi.hoisted(() => ({ rpc: vi.fn(), rows: { value: [] as unknown[] } }));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    rpc,
    from: () => {
      const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: rows.value, error: null }) };
      return q;
    },
  },
}));
import { parseRevisionComments, VideoRevisions } from "./VideoRevisions";

describe("parsing review comments", () => {
  it("pins lines that start with a time and keeps the rest whole-video", () => {
    expect(parseRevisionComments("0:03 Bigger hook\n1:05 - Say foreman\n12s: slower\nWarmer music\n\n")).toEqual([
      { at_seconds: 3, text: "Bigger hook" },
      { at_seconds: 65, text: "Say foreman" },
      { at_seconds: 12, text: "slower" },
      { at_seconds: null, text: "Warmer music" },
    ]);
  });
});

describe("requesting changes to a rendered video", () => {
  it("sends the parsed comments and shows the request's progress", async () => {
    rows.value = [];
    rpc.mockResolvedValue({ data: "req-1", error: null });
    render(<VideoRevisions assetId="asset-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Request changes" }));
    fireEvent.change(screen.getByRole("textbox", { name: /What should change/ }), { target: { value: "0:03 Bigger hook\nWarmer music" } });
    rows.value = [{ id: "req-1", status: "revising", comments: [{ text: "Bigger hook", at_seconds: 3 }, { text: "Warmer music" }], notes: null, created_at: "2026-12-01T10:00:00Z" }];
    fireEvent.click(screen.getByRole("button", { name: /Send 2 changes/ }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("request_video_revision_v1", {
      p_asset_id: "asset-1",
      p_comments: [{ at_seconds: 3, text: "Bigger hook" }, { at_seconds: null, text: "Warmer music" }],
    }));
    expect(await screen.findByText(/Revising the storyboard/)).toBeInTheDocument();
    expect(screen.getByText("0:03 Bigger hook")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Revision in progress" })).toBeDisabled();
  });
});
