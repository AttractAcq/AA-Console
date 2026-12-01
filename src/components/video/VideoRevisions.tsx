import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

type Request = {
  id: string;
  status: "queued" | "revising" | "rendering" | "done" | "failed";
  comments: Array<{ text: string; at_seconds?: number | null }>;
  notes: string | null;
  created_at: string;
};

export type RevisionComment = { text: string; at_seconds: number | null };

/**
 * One comment per line. A line that starts with a time (0:12, 1:05, 12s) is
 * pinned to that moment of the video; any other line is about the whole video.
 */
export function parseRevisionComments(input: string): RevisionComment[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const clock = /^(\d{1,2}):(\d{2})\s*[-–:]?\s*(.+)$/.exec(line);
      if (clock) return { at_seconds: Number(clock[1]) * 60 + Number(clock[2]), text: clock[3]!.trim() };
      const secs = /^(\d{1,3})s\s*[-–:]?\s*(.+)$/i.exec(line);
      if (secs) return { at_seconds: Number(secs[1]), text: secs[2]!.trim() };
      return { at_seconds: null, text: line };
    })
    .filter((c) => c.text.length > 0)
    .slice(0, 30);
}

const STATUS: Record<Request["status"], string> = {
  queued: "Queued",
  revising: "Revising the storyboard",
  rendering: "Re-rendering",
  done: "New version filed for review",
  failed: "Failed",
};

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Request changes to a video the local worker rendered, and see past requests. */
export function VideoRevisions({ assetId }: { assetId: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requests, setRequests] = useState<Request[]>([]);

  const load = useCallback(async () => {
    const { data } = await supabase.from("video_revision_requests")
      .select("id,status,comments,notes,created_at").eq("asset_id", assetId)
      .order("created_at", { ascending: false }).limit(10);
    setRequests((data ?? []) as Request[]);
  }, [assetId]);
  useEffect(() => { void load(); }, [load]);

  const comments = parseRevisionComments(text);
  const inProgress = requests.some((r) => r.status === "queued" || r.status === "revising" || r.status === "rendering");

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc("request_video_revision_v1", { p_asset_id: assetId, p_comments: comments });
    setBusy(false);
    if (rpcError) { setError(rpcError.message); return; }
    setText("");
    setOpen(false);
    await load();
  };

  return (
    <section aria-label="Video revisions" className="space-y-3 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Revisions</h3>
        {!open && (
          <button type="button" className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
            disabled={inProgress} onClick={() => setOpen(true)}>
            {inProgress ? "Revision in progress" : "Request changes"}
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <label className="block text-sm">
            What should change?
            <textarea rows={5} className="mt-1 block w-full rounded-md border border-input bg-background p-2 text-sm"
              placeholder={"0:03 Make the hook bigger and faster\n0:12 Say 'your foreman's phone' instead\nWarmer music overall"}
              value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          <p className="text-xs text-muted-foreground">One change per line. Start a line with a time (0:12) to point at that moment.</p>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50"
              disabled={busy || comments.length === 0} onClick={() => void submit()}>
              {busy ? "Sending…" : `Send ${comments.length || ""} change${comments.length === 1 ? "" : "s"}`.replace("  ", " ")}
            </button>
            <button type="button" className="rounded-md border border-border px-3 py-1.5 text-sm" onClick={() => { setOpen(false); setError(null); }}>Cancel</button>
          </div>
        </div>
      )}
      {requests.length > 0 && (
        <ol className="space-y-2">
          {requests.map((r) => (
            <li key={r.id} className="rounded-md bg-secondary/40 p-2 text-xs">
              <p className="font-medium">{STATUS[r.status]} · {new Date(r.created_at).toLocaleString()}</p>
              <ul className="mt-1 list-disc pl-4">
                {r.comments.map((c, i) => <li key={i}>{typeof c.at_seconds === "number" ? `${clock(c.at_seconds)} ` : ""}{c.text}</li>)}
              </ul>
              {r.notes && <p className="mt-1 text-muted-foreground">{r.notes}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
