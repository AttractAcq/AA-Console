import { useCallback, useEffect, useState } from "react";
import { Bot, ExternalLink, FileText, Repeat, User } from "lucide-react";
import { REVIEW_TONE, shortDate } from "../lib/media";
import type { MediaAsset } from "../lib/media";
import { StatusBadge } from "./MediaCard";
import { supabase } from "../lib/supabase";
import { cn } from "../lib/cn";
import { RepurposeModal } from "./RepurposeModal";
import { FrameStrip } from "./FrameStrip";
import { VideoRevisions } from "./video/VideoRevisions";

type Review = {
  id: string;
  decision: string;
  reason: string | null;
  created_at: string;
  reviewer: string | null;
};

type Provenance = {
  briefTitle: string | null;
  briefRef: string | null;
  memberName: string | null;
  generated: boolean;
  conceptModel: string | null;
  imageModel: string | null;
  quality: string | null;
};

/**
 * A single asset, large enough to actually judge.
 *
 * The tile in a library is a thumbnail; deciding whether something is good
 * needs the full thing plus where it came from. Provenance matters most:
 * an asset made by an agent and one uploaded by an editor look identical in
 * the grid and are not the same thing at all.
 */
export function MediaDetailModal({
  asset,
  url,
  sourceUrl,
  body,
  open,
  onClose,
  onChanged,
}: {
  asset: MediaAsset | null;
  url?: string;
  sourceUrl?: string;
  body?: string | null;
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [provenance, setProvenance] = useState<Provenance | null>(null);
  const [repurposeOpen, setRepurposeOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [rights, setRights] = useState("");
  const [rightsBasis, setRightsBasis] = useState("");
  const [recordedRights, setRecordedRights] = useState<string | null>(null);
  const [rightsBusy, setRightsBusy] = useState(false);
  const [rightsError, setRightsError] = useState<string | null>(null);

  useEffect(() => {
    setRights("");
    setRightsBasis("");
    setRecordedRights(asset?.usage_rights ?? null);
    setRightsError(null);
  }, [asset?.id, asset?.usage_rights]);

  async function declareRights() {
    if (!asset || rightsBusy) return;
    setRightsBusy(true);
    setRightsError(null);
    try {
      const { error } = await supabase.rpc("declare_generated_creative_rights_v8", {
        p_asset_id: asset.id, p_rights: rights, p_basis: rightsBasis.trim(),
      });
      if (error) throw error;
      setRecordedRights(rights);
      setNotice("Rights declaration recorded for this exact file. Request its separate creative review next.");
      onChanged?.();
    } catch (cause) {
      setRightsError(cause instanceof Error ? cause.message
        : (cause as { message?: string }).message ?? "Could not record rights.");
    } finally {
      setRightsBusy(false);
    }
  }

  const load = useCallback(async () => {
    if (!asset) return;
    const [briefRes, memberRes, renderRes] = await Promise.all([
      asset.brief_id
        ? supabase.from("client_briefs").select("title, brief_ref").eq("id", asset.brief_id).maybeSingle()
        : Promise.resolve({ data: null }),
      asset.member_id
        ? supabase.from("team_members").select("name").eq("id", asset.member_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("creative_renders")
        .select("quality, model, generation_id")
        .eq("asset_id", asset.id)
        .maybeSingle(),
    ]);

    const render = renderRes.data as { quality: string; model: string | null; generation_id: string } | null;
    let conceptModel: string | null = null;
    if (render) {
      const { data: gen } = await supabase
        .from("creative_generations")
        .select("concept_model")
        .eq("id", render.generation_id)
        .maybeSingle();
      conceptModel = (gen?.concept_model as string | null) ?? null;
    }

    // The decision history. Written since the beginning and shown nowhere
    // until now, which meant "rejected" arrived without the reason attached.
    const { data: reviewRows } = await supabase
      .from("client_asset_reviews")
      .select("id, decision, reason, created_at, reviewed_by")
      .eq("asset_id", asset.id)
      .order("created_at", { ascending: false });

    const reviewerIds = [
      ...new Set((reviewRows ?? []).map((r) => r.reviewed_by).filter(Boolean) as string[]),
    ];
    const { data: reviewers } = reviewerIds.length
      ? await supabase.from("profiles").select("id, full_name").in("id", reviewerIds)
      : { data: [] as Array<{ id: string; full_name: string | null }> };
    const nameById = new Map((reviewers ?? []).map((p) => [p.id, p.full_name]));

    setReviews(
      (reviewRows ?? []).map((r) => ({
        id: r.id as string,
        decision: r.decision as string,
        reason: r.reason as string | null,
        created_at: r.created_at as string,
        reviewer: r.reviewed_by ? (nameById.get(r.reviewed_by) ?? null) : null,
      })),
    );

    setProvenance({
      briefTitle: (briefRes.data as { title?: string } | null)?.title ?? null,
      briefRef: (briefRes.data as { brief_ref?: string } | null)?.brief_ref ?? null,
      memberName: (memberRes.data as { name?: string } | null)?.name ?? null,
      generated: Boolean(render),
      conceptModel,
      imageModel: render?.model ?? null,
      quality: render?.quality ?? null,
    });
  }, [asset]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !asset) return null;

  const rows: Array<[string, string | null]> = [
    ["Reference", asset.ref_number],
    ["Type", asset.media_type],
    ["Added", shortDate(asset.created_at)],
    ["From brief", provenance?.briefRef ? `${provenance.briefRef} — ${provenance.briefTitle}` : null],
    ["Made by", provenance?.generated ? null : (provenance?.memberName ?? null)],
    ["Render quality", provenance?.quality ?? null],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-foreground/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={asset.title ?? "Media"}
        className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-card-foreground">
              {asset.title ?? "Untitled"}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <StatusBadge status={asset.review_status} tone={REVIEW_TONE[asset.review_status]} />
              {provenance?.generated && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-brand-strong">
                  <Bot className="h-3 w-3" aria-hidden="true" /> Generated
                </span>
              )}
              {provenance && !provenance.generated && provenance.memberName && (
                <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                  <User className="h-3 w-3" aria-hidden="true" /> {provenance.memberName}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Close
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex items-center justify-center bg-cool-surface p-4">
            {asset.media_type === "image" && url ? (
              <img src={url} alt={asset.title ?? ""} className="max-h-[55vh] w-auto object-contain" />
            ) : asset.media_type === "video" && url ? (
              <video src={url} controls className="max-h-[55vh] w-auto" />
            ) : asset.media_type === "text" ? (
              <div className="max-h-[55vh] w-full overflow-y-auto rounded-md bg-card p-4">
                {body ? (
                  <p className="whitespace-pre-wrap text-sm text-foreground">{body}</p>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <FileText className="h-4 w-4" aria-hidden="true" /> The copy could not be loaded.
                  </p>
                )}
              </div>
            ) : (
              <p className="py-12 text-sm text-muted-foreground">Preview unavailable.</p>
            )}
          </div>

          {asset.media_type === "video" && asset.edit_plan?.renderer === "local-html-ffmpeg" && (
            <div className="border-b border-border px-5 py-4"><VideoRevisions assetId={asset.id} /></div>
          )}

          {asset.source_asset_id && <section className="border-b border-border px-5 py-4">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Original footage</h3>
            {sourceUrl ? <video src={sourceUrl} controls preload="metadata" className="w-full max-w-xl rounded-md"
              aria-label="Original footage before editing" />
              : <p className="text-xs text-muted-foreground">Original footage preview unavailable.</p>}
          </section>}

          <dl className="grid gap-x-6 gap-y-2 px-5 py-4 sm:grid-cols-2">
            {rows.map(([label, value]) =>
              value ? (
                <div key={label} className="flex min-w-0 gap-2 text-sm">
                  <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words capitalize text-card-foreground">{value}</dd>
                </div>
              ) : null,
            )}
          </dl>

          {/* A set is judged on all of its frames. Before this, the modal
              showed the cover and a count, so frame five was approved
              sight unseen. */}
          {asset.content_format && asset.content_format !== "single" && (
            <FrameStrip assetId={asset.id} onQueued={setNotice} onError={setNotice} />
          )}

          {provenance?.generated && asset.review_status === "pending"
            && (asset.media_type === "image" || asset.media_type === "text")
            && ["single", "carousel", "story"].includes(asset.content_format ?? "single") && (
            <section className="space-y-3 border-t border-border px-5 py-4" aria-label="Generated creative usage rights">
              <h3 className="text-sm font-semibold">Usage rights for this generated asset</h3>
              <p className="text-xs text-muted-foreground">A person must confirm the rights to the generated file and any source materials before exact creative review. Publication needs another approval.</p>
              {recordedRights && <p className="text-xs">Recorded category: {recordedRights.replaceAll("_", " ")}</p>}
              {!asset.delivery_bytes_sha256 ? <p className="text-xs text-muted-foreground">Stored-file verification is pending. Rights cannot be declared until its bytes are attested.</p> : <>
                <label className="block text-xs font-medium">Rights category
                  <select className="mt-1 block w-full rounded-md border border-input bg-background p-2 text-sm" value={rights} onChange={(event) => setRights(event.target.value)}>
                    <option value="">Choose the verified rights</option>
                    <option value="client_owned">Client owned</option>
                    <option value="licensed">Licensed for this use</option>
                    <option value="agency_owned">Agency owned</option>
                  </select>
                </label>
                <label className="block text-xs font-medium">Evidence and source of rights
                  <textarea className="mt-1 block w-full rounded-md border border-input bg-background p-2 text-sm" value={rightsBasis} onChange={(event) => setRightsBasis(event.target.value)} maxLength={1000} rows={3} placeholder="Record who owns or licensed every supplied reference, logo and other source material." />
                </label>
                <button type="button" className="rounded-md border border-border px-3 py-2 text-sm disabled:opacity-50" disabled={!rights || rightsBasis.trim().length < 20 || rightsBusy} onClick={() => void declareRights()}>{rightsBusy ? "Recording…" : "Record rights declaration"}</button>
                {rightsError && <p role="alert" className="text-sm text-destructive">{rightsError}</p>}
              </>}
            </section>
          )}

          {reviews.length > 0 && (
            <div className="border-t border-border px-5 py-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Decisions
              </h3>
              <ul className="space-y-2">
                {reviews.map((review) => (
                  <li key={review.id} className="text-sm">
                    <span className="flex flex-wrap items-baseline gap-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-medium capitalize",
                          review.decision === "approved"
                            ? "bg-primary/10 text-brand-strong"
                            : "bg-destructive/10 text-destructive",
                        )}
                      >
                        {review.decision}
                      </span>
                      <span className="text-muted-foreground">
                        {review.reviewer ?? "Someone"} · {shortDate(review.created_at)}
                      </span>
                    </span>
                    {review.reason && (
                      <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                        {review.reason}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {provenance?.generated && (
            <p className="px-5 pb-4 text-xs text-muted-foreground">
              Written by {provenance.conceptModel ?? "an agent"}
              {provenance.imageModel ? `, rendered by ${provenance.imageModel}` : ""}. The concept and
              every other render of it are on the brief.
            </p>
          )}
        </div>

        {notice && (
          <p role="status" className="border-t border-border px-5 py-2 text-sm text-brand-strong">
            {notice}
          </p>
        )}

        {(url || asset.review_status === "approved") && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">
            {/* Approved only: the RPC refuses anything else, and offering a
                control that will be refused is worse than not offering it. */}
            {asset.review_status === "approved" && (
              <button
                type="button"
                onClick={() => setRepurposeOpen(true)}
                className={cn(
                  "mr-auto inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium",
                  "text-brand-strong hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <Repeat className="h-4 w-4" aria-hidden="true" />
                Repurpose
              </button>
            )}
            {/* The bucket is private, so this is a signed URL and it expires.
                Opening a tab is honest about that; a "download" button that
                dies in an hour is not. */}
            {url && (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground",
                "hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              )}
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Open the full file
            </a>
            )}
          </footer>
        )}

        <RepurposeModal
          assetId={asset.id}
          assetTitle={asset.title ?? "this asset"}
          open={repurposeOpen}
          onClose={() => setRepurposeOpen(false)}
          onQueued={() =>
            setNotice("Queued. The briefs appear under Ideation → Briefs as the agent writes them.")
          }
        />
      </div>
    </div>
  );
}
