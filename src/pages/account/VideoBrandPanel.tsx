import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { Panel } from "../../components/Panel";
import { FormModal } from "../../components/forms/FormModal";
import type { FieldDef, FormValues } from "../../components/forms/fields";
import { supabase } from "../../lib/supabase";
import { isVoiceId, VOICE_MENU } from "../../../agent-runtime/src/video/voices";

type VideoBrandRow = {
  narrator_voice_id: string | null;
  video_rulebook_notes: string | null;
};

/** "af_heart: American woman, warm and natural (default)" → value and label. */
export const VOICE_OPTIONS = VOICE_MENU.split("\n").map((line) => {
  const [id, description] = line.split(": ");
  return { value: id!, label: `${description} (${id})` };
});

const FIELDS: FieldDef[] = [
  { name: "narrator_voice_id", label: "Narrator voice", kind: "select", options: VOICE_OPTIONS,
    hint: "Every video for this client is narrated in this voice unless its storyboard picks another. Leave blank to let the storyboard choose." },
  { name: "video_rulebook_notes", label: "Additional visual rules", kind: "textarea", rows: 5,
    hint: "Client-specific additions the storyboard writer follows." },
];

function field(values: FormValues, key: string): string {
  return typeof values[key] === "string" ? values[key] as string : "";
}

/**
 * The client's video voice and rules. Colours, type and imagery come from the
 * client's landing page, the same theme the page builder uses.
 */
export function VideoBrandPanel({ clientId }: { clientId: string }) {
  const [row, setRow] = useState<VideoBrandRow | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    setLoadError(null);
    try {
      const { data, error } = await supabase.from("client_brand_profiles")
        .select("narrator_voice_id, video_rulebook_notes")
        .eq("client_id", clientId).maybeSingle();
      if (error) throw error;
      if (request !== requestId.current) return;
      setRow(data as VideoBrandRow | null);
      setLoadedFor(clientId);
    } catch (error) {
      if (request !== requestId.current) return;
      setLoadError(error instanceof Error ? error.message : "Could not read video brand settings.");
      setLoadedFor(clientId);
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [clientId]);

  useEffect(() => { void refresh();
    return () => { requestId.current += 1; };
  }, [refresh]);

  if (loading || loadedFor !== clientId) return <Panel title="Video brand"><p>Loading video settings…</p></Panel>;
  if (loadError) return <Panel title="Video brand"><div role="alert">
    <p>Video settings could not be loaded: {loadError}</p>
    <Button onClick={() => void refresh()}>Retry</Button>
  </div></Panel>;

  const voice = VOICE_OPTIONS.find((option) => option.value === row?.narrator_voice_id);
  const initialValues: FormValues = {
    narrator_voice_id: voice ? voice.value : "",
    video_rulebook_notes: row?.video_rulebook_notes ?? "",
  };

  return <Panel title="Video brand">
    <p className="mb-3 text-sm text-muted-foreground">
      Videos take their colours, type and images from this client's landing page. Set the narrator here.
    </p>
    <p className="text-sm">Narrator: {voice ? voice.label : "Chosen by each storyboard"}</p>
    {row?.narrator_voice_id && !voice && <p role="alert" className="mt-1 text-xs text-destructive">
      The stored voice “{row.narrator_voice_id}” is not one the video worker has. Pick a voice to replace it.
    </p>}
    <Button className="mt-3" onClick={() => setOpen(true)}>Edit video brand</Button>
    <FormModal open={open} onClose={() => setOpen(false)} title="Video brand" fields={FIELDS}
      draftKey={`video-brand:${clientId}`} initialValues={initialValues}
      onSubmit={async (values) => {
        const narratorVoiceId = field(values, "narrator_voice_id").trim() || null;
        const notes = field(values, "video_rulebook_notes").trim() || null;
        if (narratorVoiceId && !isVoiceId(narratorVoiceId)) throw new Error("Pick a narrator voice from the list.");
        if (notes && notes.length > 4000) throw new Error("Additional visual rules exceed 4,000 characters.");
        const { error } = await supabase.from("client_brand_profiles").upsert({
          client_id: clientId, narrator_voice_id: narratorVoiceId, video_rulebook_notes: notes,
        }, { onConflict: "client_id" });
        if (error) throw error;
      }} onSaved={refresh} />
  </Panel>;
}
