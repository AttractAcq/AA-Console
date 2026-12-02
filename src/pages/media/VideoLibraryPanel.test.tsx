import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, useParams, navigate } = vi.hoisted(() => ({
  from: vi.fn(), useParams: vi.fn(), navigate: vi.fn(),
}));
vi.mock("../../lib/supabase", () => ({ supabase: { from } }));
vi.mock("react-router-dom", () => ({ useParams, useNavigate: () => navigate }));
vi.mock("../../components/MediaLibrary", () => ({
  MediaLibrary: ({ mediaType, contentFormat }: { mediaType: string; contentFormat?: string }) => <div>library:{mediaType}:{contentFormat}</div>,
}));

import { VideoLibraryPanel } from "./VideoLibraryPanel";

function show(count: number) {
  const query = {
    select: () => query,
    eq: () => query,
    in: () => Promise.resolve({ count, error: null }),
  };
  from.mockReturnValue(query);
  return render(<VideoLibraryPanel />);
}

beforeEach(() => {
  vi.clearAllMocks();
  useParams.mockReturnValue({ clientId: "client-1" });
});

describe("the video library", () => {
  it("routes source footage to Edit / Repurpose", async () => {
    show(1);
    expect(await screen.findByText(/1 source video is in Edit \/ Repurpose/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open editing work" }));
    expect(navigate).toHaveBeenCalledWith("/clients/client-1/delivery/content-production-factory?tab=edit");
  });

  it("lists every video in the media library", async () => {
    show(0);
    expect(await screen.findByText("library:video:any")).toBeInTheDocument();
    expect(screen.queryByText(/Edit \/ Repurpose/)).toBeNull();
  });
});
