import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { MediaLibrary } from "../../components/MediaLibrary";
import { supabase } from "../../lib/supabase";

/**
 * Every video for the client. Rendered videos open in the media viewer,
 * where they are reviewed and revised; source footage waiting for an edit
 * is pointed at Edit / Repurpose.
 */
export function VideoLibraryPanel() {
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const [rawFootage, setRawFootage] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    void (async () => {
      const { count, error: queryError } = await supabase.from("client_media_assets")
        .select("id", { count: "exact", head: true })
        .eq("client_id", clientId)
        .eq("media_type", "video")
        .in("edit_stage", ["needs_edit", "editing"]);
      if (cancelled) return;
      if (queryError) setError(queryError.message);
      else setRawFootage(count ?? 0);
    })();
    return () => { cancelled = true; };
  }, [clientId]);

  return (
    <div>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
      {rawFootage > 0 && <p className="mb-4 text-sm text-muted-foreground">
        {rawFootage} source video{rawFootage === 1 ? " is" : "s are"} in Edit / Repurpose.{" "}
        <button type="button" className="font-medium text-brand-strong hover:underline"
          onClick={() => navigate(`/clients/${clientId}/delivery/content-production-factory?tab=edit`)}>
          Open editing work
        </button>
      </p>}
      <MediaLibrary mediaType="video" contentFormat="any" />
    </div>
  );
}
