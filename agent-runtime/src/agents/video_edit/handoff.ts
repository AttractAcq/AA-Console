// What an edit planner reads from a brief, shared by the source-footage cut
// (source_video_edit) and QA.

export interface BriefForEdit {
  id: string;
  title: string | null;
  media_type: string | null;
  content_format: string | null;
  format_code: string | null;
  frame_plan: string[] | null;
  visual_direction?: string | null;
  hook: string | null;
  script: string | null;
  call_to_action: string | null;
  proof: string | null;
  channel_intent: string | null;
  sound_treatment?: "captions_only" | "licensed_music" | "approved_narration";
  sound_asset_id?: string | null;
}

/** Brand never_do as phrases the validator can match. One per line or comma. */
export function bannedPhrases(neverDo: string | null | undefined): string[] {
  return (neverDo ?? "")
    .split(/[\n,;.]+/)
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length >= 3);
}
