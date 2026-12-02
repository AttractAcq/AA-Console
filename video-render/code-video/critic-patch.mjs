// What the automatic critic may change before a video is filed for review.
//
// The words on screen and the voiceover were approved by a person, so the
// critic may only change how they are presented: scene length, the template
// within a group that takes the same inputs, the transition, the sound cue,
// the emphasised words, the caption style and the music. Anything else in an
// adjustment is ignored. The result must still compile.

import { compileAny } from "./stages.mjs";

const GROUPS = [
  ["kinetic_type", "headline_support", "split_reveal"],
  ["checklist", "steps", "problem_list", "stat_stack"],
];
const TRANSITIONS = new Set(["cut", "slide_left", "slide_up", "mask_wipe", "zoom_through", "whip", "fade"]);
const SFX = new Set(["none", "whoosh", "pop", "click", "tick", "riser", "impact", "swoosh_up", "ding"]);
const MOODS = new Set(["uplifting", "confident", "calm", "urgent", "warm", "playful", "dramatic", "minimal"]);

const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");

/**
 * Apply a critic's adjustments to a storyboard. Returns the adjusted
 * storyboard and the list of changes actually made.
 * @param {object} storyboard the approved storyboard
 * @param {{scenes?: object[], music?: object, captions?: string}} adjustments
 */
export function applyPresentationAdjustments(storyboard, adjustments, profile = "social") {
  const applied = [];
  const scenes = storyboard.scenes.map((scene) => ({ ...scene }));
  for (const change of adjustments?.scenes ?? []) {
    const i = Number(change.scene) - 1;
    const scene = scenes[i];
    if (!scene) continue;
    if (Number.isFinite(change.seconds) && change.seconds >= 1.5 && change.seconds <= 12
      && change.seconds >= scene.seconds * 0.5 && change.seconds <= scene.seconds * 1.5) {
      applied.push(`scene ${i + 1}: ${scene.seconds}s → ${change.seconds}s`);
      scene.seconds = change.seconds;
    }
    if (typeof change.template === "string" && change.template !== scene.template
      && GROUPS.some((g) => g.includes(scene.template) && g.includes(change.template))) {
      applied.push(`scene ${i + 1}: ${scene.template} → ${change.template}`);
      scene.template = change.template;
    }
    if (TRANSITIONS.has(change.transition_in) && i > 0 && change.transition_in !== scene.transition_in) {
      applied.push(`scene ${i + 1}: in ${change.transition_in}`);
      scene.transition_in = change.transition_in;
    }
    if (storyboard.version === 2 && ["hold", "push_in", "pull_out", "drift"].includes(change.camera) && change.camera !== scene.camera) {
      applied.push(`scene ${i + 1}: camera ${change.camera}`);
      scene.camera = change.camera;
    }
    if (SFX.has(change.sfx) && change.sfx !== scene.sfx) {
      applied.push(`scene ${i + 1}: sfx ${change.sfx}`);
      scene.sfx = change.sfx;
    }
    if (Array.isArray(change.emphasis)) {
      const said = new Set(`${scene.headline} ${scene.support ?? ""} ${scene.voiceover ?? ""}`.split(/\s+/).map(norm));
      const words = change.emphasis.filter((w) => said.has(norm(w))).slice(0, 3);
      if (words.join("|") !== (scene.emphasis ?? []).join("|")) {
        applied.push(`scene ${i + 1}: emphasis ${words.join(", ") || "none"}`);
        scene.emphasis = words;
      }
    }
  }
  const music = { ...storyboard.music };
  const m = adjustments?.music ?? {};
  if (MOODS.has(m.mood) && m.mood !== music.mood) { music.mood = m.mood; applied.push(`music mood ${m.mood}`); }
  if (["low", "medium", "high"].includes(m.energy) && m.energy !== music.energy) { music.energy = m.energy; applied.push(`music energy ${m.energy}`); }
  if (Number.isFinite(m.bpm) && m.bpm >= 70 && m.bpm <= 150 && m.bpm !== music.bpm) { music.bpm = m.bpm; applied.push(`music ${m.bpm} bpm`); }
  if (["steady", "build", "drop_at_cta"].includes(m.arc) && m.arc !== music.arc) { music.arc = m.arc; applied.push(`music arc ${m.arc}`); }
  let captions = storyboard.captions;
  if (["word_highlight", "phrase", "none"].includes(adjustments?.captions) && adjustments.captions !== captions) {
    captions = adjustments.captions;
    applied.push(`captions ${captions}`);
  }
  const adjusted = { ...storyboard, scenes, music, captions };
  compileAny(adjusted, profile);
  return { storyboard: adjusted, applied };
}
