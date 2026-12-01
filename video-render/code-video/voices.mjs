// The narrator voices a video can use: Kokoro-82M (Apache-2.0), run on the
// worker's CPU through kokoro-js. No per-video provider cost.
//
// The list is curated to the voices with the strongest grades in the model
// card. agent-runtime/src/video/voices.ts holds the same ids for the brief
// agent's schema; a test keeps the two equal.

export const TTS_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";

export const VOICES = Object.freeze([
  { id: "af_heart", label: "Heart", accent: "American", gender: "female", note: "Warm, natural. The default." },
  { id: "af_bella", label: "Bella", accent: "American", gender: "female", note: "Bright, energetic." },
  { id: "af_nicole", label: "Nicole", accent: "American", gender: "female", note: "Close, intimate, soft." },
  { id: "af_sarah", label: "Sarah", accent: "American", gender: "female", note: "Clear, even." },
  { id: "am_michael", label: "Michael", accent: "American", gender: "male", note: "Steady, confident." },
  { id: "am_fenrir", label: "Fenrir", accent: "American", gender: "male", note: "Deep, punchy." },
  { id: "am_puck", label: "Puck", accent: "American", gender: "male", note: "Lively, friendly." },
  { id: "bf_emma", label: "Emma", accent: "British", gender: "female", note: "Polished, calm." },
  { id: "bf_isabella", label: "Isabella", accent: "British", gender: "female", note: "Warm, professional." },
  { id: "bm_george", label: "George", accent: "British", gender: "male", note: "Authoritative." },
  { id: "bm_fable", label: "Fable", accent: "British", gender: "male", note: "Storyteller." },
]);

export const DEFAULT_VOICE = "af_heart";
const IDS = new Set(VOICES.map((v) => v.id));

/** Speaking speed for each storyboard pace. */
export const PACE_SPEED = Object.freeze({ calm: 0.92, natural: 1.0, brisk: 1.08 });

/**
 * The voice to use: the storyboard's choice, else the client's default on its
 * brand profile, else the house default. Anything not in the library is ignored.
 */
export function resolveVoice(storyboardVoiceId, clientDefault) {
  if (IDS.has(storyboardVoiceId)) return storyboardVoiceId;
  if (IDS.has(clientDefault)) return clientDefault;
  return DEFAULT_VOICE;
}
