import { useCallback, useEffect, useState } from "react";
import Markdown from "react-markdown";
import { useParams } from "react-router-dom";
import { VideoRevisions } from "../../components/video/VideoRevisions";
import { supabase } from "../../lib/supabase";
import { useSignedPreviewPaths } from "../../lib/useSignedPreviewPaths";

type Request = {
  id: string; prompt: string; target_seconds: number;
  status: "queued" | "writing" | "written" | "failed";
  brief_id: string | null; error: string | null; created_at: string;
};
type Brief = { id: string; title: string; status: string; updated_at: string; body: string | null };
type Render = { id: string; brief_id: string | null; render_path: string | null; review_status: string; created_at: string };
type RenderJob = { input_id: string | null; status: string; error: string | null; created_at: string };

const VSL_LENGTHS = [30, 45, 60, 90, 120] as const;

const REQUEST_STATUS: Record<Request["status"], string> = {
  queued: "Waiting for the storyboard writer",
  writing: "Writing the storyboard",
  written: "Storyboard ready",
  failed: "Storyboard failed",
};

const button = "rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50";
const primary = "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50";

/**
 * Motion Design: 16:9 VSLs. Describe one, approve its storyboard, render it on
 * the local worker, and revise the rendered video with comments.
 */
export function MotionDesignPanel() {
  const { clientId } = useParams<{ clientId: string }>();
  const [prompt, setPrompt] = useState("");
  const [seconds, setSeconds] = useState<number>(60);
  const [requests, setRequests] = useState<Request[]>([]);
  const [briefs, setBriefs] = useState<Map<string, Brief>>(new Map());
  const [renders, setRenders] = useState<Render[]>([]);
  const [jobs, setJobs] = useState<RenderJob[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const urls = useSignedPreviewPaths("client-media", renders.map((render) => render.render_path));

  const refresh = useCallback(async () => {
    if (!clientId) return;
    const result = await supabase.from("vsl_requests")
      .select("id, prompt, target_seconds, status, brief_id, error, created_at")
      .eq("client_id", clientId).order("created_at", { ascending: false }).limit(30);
    if (result.error) { setError(result.error.message); return; }
    const rows = (result.data ?? []) as Request[];
    const briefIds = rows.map((row) => row.brief_id).filter((id): id is string => Boolean(id));
    const [briefResult, renderResult, jobResult] = briefIds.length ? await Promise.all([
      supabase.from("client_briefs").select("id, title, status, updated_at, body").in("id", briefIds),
      supabase.from("client_media_assets").select("id, brief_id, render_path, review_status, created_at")
        .eq("client_id", clientId).eq("media_type", "video").in("brief_id", briefIds)
        .order("created_at", { ascending: false }),
      supabase.from("agent_jobs").select("input_id, status, error, created_at")
        .eq("client_id", clientId).eq("agent_key", "local_video_render").in("input_id", briefIds)
        .order("created_at", { ascending: false }),
    ]) : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
    const failed = briefResult.error ?? renderResult.error ?? jobResult.error;
    if (failed) { setError(failed.message); return; }
    setRequests(rows);
    setBriefs(new Map(((briefResult.data ?? []) as Brief[]).map((brief) => [brief.id, brief])));
    setRenders((renderResult.data ?? []) as Render[]);
    setJobs((jobResult.data ?? []) as RenderJob[]);
    setError(null);
  }, [clientId]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function act(key: string, run: () => Promise<{ error: { message: string } | null }>, done: string) {
    setBusy(key);
    setNotice(null);
    const { error: failure } = await run();
    setBusy(null);
    if (failure) { setError(failure.message); return; }
    setError(null);
    setNotice(done);
    await refresh();
  }

  const create = () => act("create", async () => {
    const { error: failure } = await supabase.rpc("request_vsl_v1", {
      p_client_id: clientId!, p_prompt: prompt.trim(), p_target_seconds: seconds,
    });
    if (!failure) setPrompt("");
    return { error: failure };
  }, "VSL requested. Its storyboard appears below when it is written.");

  const approve = (brief: Brief) => act(brief.id, async () => {
    const { data, error: failure } = await supabase.from("client_briefs").update({ status: "approved" })
      .eq("id", brief.id).eq("client_id", clientId!).eq("status", "draft").eq("media_type", "video")
      .eq("updated_at", brief.updated_at).select("id").maybeSingle();
    if (failure) return { error: failure };
    return { error: data ? null : { message: "The storyboard changed or you lack approval access. Refresh and try again." } };
  }, "Storyboard approved. Render the VSL when you are ready.");

  const render = (brief: Brief) => act(brief.id, async () => {
    const { error: failure } = await supabase.rpc("request_local_video_v1", {
      p_brief_id: brief.id, p_expected_updated_at: brief.updated_at,
    });
    return { error: failure };
  }, "VSL render queued. The video appears here for review when it is done.");

  if (!clientId) return null;
  const promptLength = prompt.trim().length;

  return (
    <div className="space-y-6">
      <section aria-label="New VSL" className="space-y-3 rounded-lg border border-border bg-card p-4">
        <div>
          <h2 className="font-semibold">New VSL</h2>
          <p className="text-sm text-muted-foreground">
            A 16:9 video sales letter: animated scenes, a voiceover, a music bed and sound effects, in this client's brand.
            Social videos are made in Content Production and Campaign Factory.
          </p>
        </div>
        <label className="block text-sm">
          What should this VSL do?
          <textarea rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)}
            className="mt-1 block w-full rounded-md border border-input bg-background p-2 text-sm"
            placeholder="Who it is for, the offer, the one action to take, and anything it must or must not say." />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Length
            <select value={seconds} onChange={(event) => setSeconds(Number(event.target.value))}
              className="ml-2 rounded-md border border-input bg-background px-2 py-1.5 text-sm">
              {VSL_LENGTHS.map((value) => <option key={value} value={value}>{value < 60 ? `${value} seconds` : `${value / 60} minute${value === 60 ? "" : "s"}`}</option>)}
            </select>
          </label>
          <button type="button" className={primary} disabled={busy !== null || promptLength < 20 || promptLength > 4000}
            onClick={() => void create()}>
            {busy === "create" ? "Requesting…" : "Write storyboard"}
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      </section>

      <section aria-label="VSLs" className="space-y-3">
        <h2 className="font-semibold">VSLs</h2>
        {requests.length === 0 && <p className="text-sm text-muted-foreground">No VSLs yet for this client.</p>}
        {requests.map((request) => {
          const brief = request.brief_id ? briefs.get(request.brief_id) : undefined;
          const latest = brief ? renders.find((row) => row.brief_id === brief.id) : undefined;
          const job = brief ? jobs.find((row) => row.input_id === brief.id) : undefined;
          const rendering = job && ["queued", "claimed", "running"].includes(job.status);
          const approved = brief && ["approved", "in_production", "complete"].includes(brief.status);
          return (
            <article key={request.id} className="space-y-3 rounded-lg border border-border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-medium">{brief?.title ?? request.prompt.slice(0, 90)}</h3>
                  <p className="text-xs text-muted-foreground">
                    {request.target_seconds}s · {new Date(request.created_at).toLocaleString()} ·{" "}
                    {brief ? (approved ? "Approved" : "Storyboard awaiting approval") : REQUEST_STATUS[request.status]}
                  </p>
                  {request.status === "failed" && request.error && <p className="text-xs text-destructive">{request.error}</p>}
                </div>
                {brief && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={button} onClick={() => setOpen(open === brief.id ? null : brief.id)}>
                      {open === brief.id ? "Hide storyboard" : "View storyboard"}
                    </button>
                    {brief.status === "draft" && <button type="button" className={primary} disabled={busy !== null}
                      onClick={() => void approve(brief)}>{busy === brief.id ? "Approving…" : "Approve storyboard"}</button>}
                    {approved && <button type="button" className={primary} disabled={busy !== null || Boolean(rendering)}
                      onClick={() => void render(brief)}>
                      {rendering ? "Rendering…" : busy === brief.id ? "Queueing…" : latest ? "Render again" : "Render VSL"}
                    </button>}
                  </div>
                )}
              </div>
              {brief && open === brief.id && (
                <div className="space-y-3 break-words rounded-md bg-secondary/40 p-3 text-sm [&_h2]:text-base [&_h2]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
                  <Markdown skipHtml disallowedElements={["img", "a"]} unwrapDisallowed>{brief.body ?? ""}</Markdown>
                </div>
              )}
              {job?.status === "failed" && <p className="text-xs text-destructive">Last render failed: {job.error ?? "no reason recorded"}</p>}
              {latest && (
                <div className="space-y-3">
                  {latest.render_path && urls.get(latest.render_path)
                    ? <video controls preload="metadata" aria-label={`${brief?.title ?? "VSL"} video`}
                        className="aspect-video w-full max-w-3xl rounded-md bg-black" src={urls.get(latest.render_path)} />
                    : <p className="text-xs text-muted-foreground">Preview loading…</p>}
                  <p className="text-xs text-muted-foreground">Review: {latest.review_status}</p>
                  <VideoRevisions assetId={latest.id} />
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
