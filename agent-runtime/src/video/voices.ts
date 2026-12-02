// The narrator voices the local video worker can speak in (Kokoro-82M,
// Apache-2.0). The worker's video-render/code-video/voices.mjs is the full
// library with labels; a test keeps these ids identical to it.

export const VOICE_IDS = [
  "af_heart", "af_bella", "af_nicole", "af_sarah", "am_michael", "am_fenrir", "am_puck",
  "bf_emma", "bf_isabella", "bm_george", "bm_fable",
] as const;
export type VoiceId = (typeof VOICE_IDS)[number];

/** One line per voice, for the storyboard writer. */
export const VOICE_MENU = [
  "af_heart: American woman, warm and natural (default)",
  "af_bella: American woman, bright and energetic",
  "af_nicole: American woman, close and soft",
  "af_sarah: American woman, clear and even",
  "am_michael: American man, steady and confident",
  "am_fenrir: American man, deep and punchy",
  "am_puck: American man, lively and friendly",
  "bf_emma: British woman, polished and calm",
  "bf_isabella: British woman, warm and professional",
  "bm_george: British man, authoritative",
  "bm_fable: British man, a storyteller",
].join("\n");

export function isVoiceId(value: unknown): value is VoiceId {
  return typeof value === "string" && (VOICE_IDS as readonly string[]).includes(value);
}
