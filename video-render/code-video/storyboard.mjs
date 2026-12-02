// Compile an approved video storyboard (client_briefs.video_storyboard, the
// contract in agent-runtime/src/agents/brief/storyboard.ts) into a render
// timeline for the scene stage (scene-stage.mjs).
//
// The brief agent already enforced the contract; this re-checks only what the
// renderer depends on, so a malformed row fails loudly here instead of
// rendering garbage.

export const FPS = 30;

/** Output size per aspect. */
export const ASPECT_SIZE = Object.freeze({
  "9:16": [1080, 1920],
  "4:5": [1080, 1350],
  "1:1": [1080, 1080],
  "16:9": [1920, 1080],
});

/** Which aspect each filing profile renders. */
export const PROFILE_ASPECT = Object.freeze({ social: "9:16", motion: "16:9" });

export const TEMPLATES = new Set([
  "kinetic_type", "headline_support", "big_number", "stat_stack", "checklist", "steps",
  "problem_list", "compare", "before_after", "phone_screen", "quote", "proof_photo",
  "split_reveal", "logo_end_card",
]);
export const TRANSITIONS = new Set(["cut", "slide_left", "slide_up", "mask_wipe", "zoom_through", "whip", "fade"]);

/** How long an incoming scene takes to arrive over the outgoing one. */
export const TRANSITION_SECONDS = 0.3;

/** Light or dark backdrop by the scene's job, so the video has rhythm. */
const TONE_BY_PURPOSE = {
  hook: "dark", problem: "dark", agitate: "dark", objection: "dark",
  insight: "light", mechanism: "light", offer: "light", proof: "light",
  cta: "accent",
};

const text = (value, max, label) => {
  const s = typeof value === "string" ? value.trim() : "";
  if (s.length > max) throw new Error(`${label} is longer than ${max} characters.`);
  return s;
};

/**
 * Spread the voiceover's words across the scene, weighted by word length.
 * Phase 3 replaces this with real alignment from the synthesised voice.
 */
export function estimateWordTimes(voiceover, seconds) {
  const words = voiceover.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const start = 0.15;
  const span = Math.max(0.5, seconds - start - 0.35);
  const weights = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  let at = start;
  return words.map((word, i) => {
    const dur = (weights[i] / total) * span;
    const out = { text: word, at: +at.toFixed(3), end: +(at + dur).toFixed(3) };
    at += dur;
    return out;
  });
}

export function compileStoryboard(storyboard, profile) {
  if (!Object.hasOwn(PROFILE_ASPECT, profile)) throw new Error("Choose the social or motion render profile.");
  if (!storyboard || storyboard.version !== 1 || !Array.isArray(storyboard.scenes)
    || storyboard.scenes.length < 1 || storyboard.scenes.length > 20) {
    throw new Error("Expected a version 1 storyboard with 1–20 scenes.");
  }
  const aspect = PROFILE_ASPECT[profile];
  const [width, height] = ASPECT_SIZE[aspect];
  const voiced = storyboard.voice?.mode === "voiceover";
  const captions = voiced ? (storyboard.captions ?? "word_highlight") : "none";

  let start = 0;
  const scenes = storyboard.scenes.map((raw, index) => {
    const label = `Scene ${index + 1}`;
    if (!TEMPLATES.has(raw?.template)) throw new Error(`${label} uses an unknown template.`);
    const seconds = Number(raw.seconds);
    if (!Number.isFinite(seconds) || seconds < 0.5 || seconds > 30) throw new Error(`${label} needs a length of 0.5–30 seconds.`);
    const frames = Math.round(seconds * FPS);
    const transition = index === 0 ? "cut" : TRANSITIONS.has(raw.transition_in) ? raw.transition_in : "cut";
    const voiceover = text(raw.voiceover, 400, `${label} voiceover`);
    const scene = {
      index,
      id: `scene-${index + 1}`,
      start,
      end: start + frames,
      frames,
      seconds,
      template: raw.template,
      purpose: raw.purpose ?? "insight",
      tone: raw.template === "logo_end_card" ? "accent" : TONE_BY_PURPOSE[raw.purpose] ?? "light",
      transition,
      sfx: raw.sfx ?? "none",
      headline: text(raw.headline, 120, `${label} headline`),
      support: text(raw.support, 200, `${label} support`),
      voiceover,
      emphasis: Array.isArray(raw.emphasis) ? raw.emphasis.filter((w) => typeof w === "string" && w.trim()).slice(0, 3) : [],
      items: Array.isArray(raw.items) ? raw.items.map((item, i) => text(item, 120, `${label} item ${i + 1}`)).filter(Boolean).slice(0, 6) : [],
      stat_value: text(raw.stat_value, 24, `${label} figure`),
      stat_label: text(raw.stat_label, 80, `${label} figure label`),
      proof_ref: text(raw.proof_ref, 40, `${label} proof reference`),
      // Real timings from the narration (narrate.mjs) when present; an
      // estimate otherwise, so a preview without audio still has captions.
      words: !voiced ? [] : Array.isArray(raw.words) && raw.words.length
        ? raw.words
          .filter((w) => w && typeof w.text === "string" && Number.isFinite(w.at) && Number.isFinite(w.end))
          .map((w) => ({ text: w.text.slice(0, 60), at: Math.max(0, w.at), end: Math.min(seconds, Math.max(w.at, w.end)) }))
        : estimateWordTimes(voiceover, seconds),
    };
    if (!scene.headline && scene.template !== "proof_photo") throw new Error(`${label} has no headline.`);
    start += frames;
    return scene;
  });
  if (start > FPS * 600) throw new Error("The video must be 10 minutes or shorter.");

  return {
    version: 2,
    profile,
    aspect,
    width,
    height,
    fps: FPS,
    totalFrames: start,
    transitionFrames: Math.round(TRANSITION_SECONDS * FPS),
    captions,
    voice: storyboard.voice ?? null,
    music: storyboard.music ?? null,
    scenes,
  };
}
