import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { maybeSingle, upsert } = vi.hoisted(() => ({ maybeSingle: vi.fn(), upsert: vi.fn() }));
vi.mock("../../lib/supabase", () => ({
  supabase: { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle }) }), upsert,
  }) },
}));

import { VideoBrandPanel, VOICE_OPTIONS } from "./VideoBrandPanel";

beforeEach(() => {
  vi.clearAllMocks();
  maybeSingle.mockResolvedValue({ data: null, error: null });
  upsert.mockResolvedValue({ error: null });
});

describe("Video brand settings", () => {
  it("offers every worker voice", () => {
    expect(VOICE_OPTIONS).toHaveLength(11);
    expect(VOICE_OPTIONS[0]).toEqual({ value: "af_heart", label: "American woman, warm and natural (default) (af_heart)" });
  });

  it("shows the chosen narrator and flags one the worker does not have", async () => {
    maybeSingle.mockResolvedValue({ data: { narrator_voice_id: "bm_george", video_rulebook_notes: null }, error: null });
    const { unmount } = render(<VideoBrandPanel clientId="client-1" />);
    expect(await screen.findByText(/Narrator: British man, authoritative/)).toBeInTheDocument();
    unmount();
    maybeSingle.mockResolvedValue({ data: { narrator_voice_id: "eleven-123", video_rulebook_notes: null }, error: null });
    render(<VideoBrandPanel clientId="client-1" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/eleven-123/);
  });

  it("saves the narrator voice and rules", async () => {
    const user = userEvent.setup();
    render(<VideoBrandPanel clientId="client-1" />);
    await user.click(await screen.findByRole("button", { name: "Edit video brand" }));
    await user.selectOptions(screen.getByRole("combobox", { name: /Narrator voice/ }), "am_michael");
    await user.type(screen.getByRole("textbox", { name: /Additional visual rules/ }), "Never show prices");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(upsert).toHaveBeenCalledWith({
      client_id: "client-1", narrator_voice_id: "am_michael", video_rulebook_notes: "Never show prices",
    }, { onConflict: "client_id" }));
  });
});
