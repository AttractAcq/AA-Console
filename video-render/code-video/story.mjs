// Compile a version 2 storyboard, a story told with a cast of illustrated
// actors, into a render timeline for the story stage (story-stage.mjs).
//
// Version 1 storyboards were a sequence of independent slides. Version 2 is
// one continuous world: a cast is declared once, each beat says which actors
// are on screen, where, and what they do, and anything that carries over
// glides to its new place instead of being rebuilt. What an actor did stays
// done (an opened vault stays open) until a later beat changes it.

import { ASSETS, COMMON_ACTIONS, buildActor } from "./illustrations.mjs";
import { ASPECT_SIZE, FPS, PROFILE_ASPECT, TRANSITION_SECONDS, estimateWordTimes } from "./storyboard.mjs";

export const STORY_VERSION = 2;
export const PLACES = ["far_left", "left", "center", "right", "far_right", "top_left", "top", "top_right"];
export const SIZES = ["s", "m", "l"];
export const CAMERAS = ["hold", "push_in", "pull_out", "drift"];
export const STORY_TRANSITIONS = ["continue", "match_cut", "cut"];
export const TONES = ["light", "dark", "accent"];
export const MAX_CAST = 8;
export const MAX_ACTORS_PER_BEAT = 5;
/** How long a carried actor takes to glide to its new place. */
export const CARRY_SECONDS = 0.7;

const X = { far_left: 0.12, left: 0.3, center: 0.5, right: 0.7, far_right: 0.88, top_left: 0.22, top: 0.5, top_right: 0.78 };
const TOP = new Set(["top_left", "top", "top_right"]);
const HEIGHT = { ground: { s: 0.46, m: 0.72, l: 0.96 }, float: { s: 0.3, m: 0.46, l: 0.64 } };
const WIDTH = { s: 0.36, m: 0.6, l: 0.94 };

/** Where the headline sits and where the actors live, per frame shape. */
export function storyLayout(width, height) {
  const portrait = height > width;
  return portrait
    ? { headTop: 0.15 * height, headBottom: 0.33 * height, area: { x0: 0.04 * width, x1: 0.96 * width, y0: 0.36 * height, y1: 0.82 * height }, capBottom: 0.07 * height }
    : { headTop: 0.08 * height, headBottom: 0.25 * height, area: { x0: 0.07 * width, x1: 0.93 * width, y0: 0.29 * height, y1: 0.88 * height }, capBottom: 0.04 * height };
}

const text = (value, max, label) => {
  const s = typeof value === "string" ? value.trim() : "";
  if (s.length > max) throw new Error(`${label} is longer than ${max} characters.`);
  return s;
};

/** On-screen placement of one actor: its anchor point and scale, in frame pixels. */
export function place(asset, slot, size, area) {
  const floating = asset.anchor === "center" || TOP.has(slot);
  const aw = area.x1 - area.x0;
  const ah = area.y1 - area.y0;
  const targetH = HEIGHT[floating ? "float" : "ground"][size] * ah;
  const targetW = WIDTH[size] * aw;
  const scale = Math.min(targetH / asset.h, targetW / asset.w);
  // A wide drawing in an edge slot is pulled in until it fits the stage.
  const half = (asset.w * scale) / 2;
  const x = Math.min(Math.max(area.x0 + X[slot] * aw, area.x0 + half), area.x1 - half);
  const y = floating ? (TOP.has(slot) ? area.y0 + 0.24 * ah : area.y0 + 0.5 * ah) : area.y1;
  return { x: +x.toFixed(1), y: +y.toFixed(1), scale: +scale.toFixed(4), floating };
}

export function compileStory(storyboard, profile) {
  if (!Object.hasOwn(PROFILE_ASPECT, profile)) throw new Error("Choose the social or motion render profile.");
  if (!storyboard || storyboard.version !== STORY_VERSION || !Array.isArray(storyboard.scenes)
    || storyboard.scenes.length < 1 || storyboard.scenes.length > 20) {
    throw new Error("Expected a version 2 storyboard with 1–20 scenes.");
  }
  const aspect = PROFILE_ASPECT[profile];
  const [width, height] = ASPECT_SIZE[aspect];
  const layout = storyLayout(width, height);
  const voiced = storyboard.voice?.mode === "voiceover";
  const captions = voiced ? (storyboard.captions ?? "word_highlight") : "none";

  // ---- cast -----------------------------------------------------------
  const castList = Array.isArray(storyboard.cast) ? storyboard.cast : [];
  if (castList.length > MAX_CAST) throw new Error(`A story has at most ${MAX_CAST} cast members.`);
  const cast = new Map();
  for (const member of castList) {
    const id = typeof member?.id === "string" ? member.id.trim() : "";
    if (!/^[a-z][a-z0-9_]{0,23}$/.test(id)) throw new Error(`Cast id "${id}" must be lower_snake_case.`);
    if (cast.has(id)) throw new Error(`Cast id "${id}" is used twice.`);
    if (!Object.hasOwn(ASSETS, member.asset)) throw new Error(`Cast "${id}" uses an unknown illustration.`);
    cast.set(id, buildActor({ ...member, id }));
  }

  // ---- beats ----------------------------------------------------------
  let start = 0;
  const previous = new Map(); // actor id -> state in the previous beat
  const scenes = storyboard.scenes.map((raw, index) => {
    const label = `Scene ${index + 1}`;
    const seconds = Number(raw.seconds);
    if (!Number.isFinite(seconds) || seconds < 0.5 || seconds > 30) throw new Error(`${label} needs a length of 0.5–30 seconds.`);
    const frames = Math.round(seconds * FPS);
    const transition = index === 0 ? "cut" : STORY_TRANSITIONS.includes(raw.transition) ? raw.transition : "continue";
    const voiceover = text(raw.voiceover, 400, `${label} voiceover`);
    const list = Array.isArray(raw.actors) ? raw.actors : [];
    if (list.length > MAX_ACTORS_PER_BEAT) throw new Error(`${label} has more than ${MAX_ACTORS_PER_BEAT} actors.`);

    const actors = [];
    const seen = new Set();
    for (const a of list) {
      const actor = cast.get(a?.cast);
      if (!actor) throw new Error(`${label} uses "${a?.cast}", which is not in the cast.`);
      if (seen.has(a.cast)) throw new Error(`${label} lists "${a.cast}" twice.`);
      seen.add(a.cast);
      const slot = PLACES.includes(a.place) ? a.place : "center";
      const size = SIZES.includes(a.size) ? a.size : "m";
      const action = a.action && Object.hasOwn(actor.actions, a.action) ? a.action : "none";
      const before = transition === "cut" ? null : previous.get(a.cast) ?? null;
      const mood = actor.moods?.includes(a.mood) ? a.mood : before?.mood ?? "neutral";
      actors.push({
        id: a.cast,
        ...place(actor, slot, size, layout.area),
        flip: a.flip === true,
        action,
        // A finished one-off action from an earlier beat stays finished
        // underneath this beat's action while the actor stays on screen.
        hold: before?.hold ?? null,
        mood,
        label: text(a.label, 40, `${label} label`),
        enter: before ? null : enterFrom(slot),
        from: before && transition === "continue" ? { x: before.x, y: before.y, scale: before.scale, flip: before.flip } : null,
      });
    }
    const exits = transition === "continue"
      ? [...previous.values()].filter((p) => !seen.has(p.id)).map((p) => ({ id: p.id, x: p.x, y: p.y, scale: p.scale, flip: p.flip, hold: p.hold, mood: p.mood, to: enterFrom(p.slot) }))
      : [];
    previous.clear();
    for (const a of actors) previous.set(a.id, { ...a, slot: list.find((l) => l.cast === a.id)?.place ?? "center", hold: a.action !== "none" && !cast.get(a.id).actions[a.action].loop ? a.action : a.hold });

    const focus = actors.find((a) => a.id === raw.focus) ?? actors[0] ?? null;
    const scene = {
      index,
      id: `scene-${index + 1}`,
      start,
      end: start + frames,
      frames,
      seconds,
      purpose: raw.purpose ?? "insight",
      tone: TONES.includes(raw.tone) ? raw.tone : raw.purpose === "cta" ? "accent" : "light",
      transition,
      camera: CAMERAS.includes(raw.camera) ? raw.camera : "hold",
      focus: focus ? { x: focus.x, y: focus.floating ? focus.y : focus.y - focus.scale * cast.get(focus.id).h / 2 } : null,
      sfx: raw.sfx ?? "none",
      headline: text(raw.headline, 120, `${label} headline`),
      support: text(raw.support, 200, `${label} support`),
      voiceover,
      emphasis: Array.isArray(raw.emphasis) ? raw.emphasis.filter((w) => typeof w === "string" && w.trim()).slice(0, 3) : [],
      endCard: raw.purpose === "cta",
      actors,
      exits,
      words: !voiced ? [] : Array.isArray(raw.words) && raw.words.length
        ? raw.words
          .filter((w) => w && typeof w.text === "string" && Number.isFinite(w.at) && Number.isFinite(w.end))
          .map((w) => ({ text: w.text.slice(0, 60), at: Math.max(0, w.at), end: Math.min(seconds, Math.max(w.at, w.end)) }))
        : estimateWordTimes(voiceover, seconds),
    };
    if (!scene.headline) throw new Error(`${label} has no headline.`);
    start += frames;
    return scene;
  });
  if (start > FPS * 600) throw new Error("The video must be 10 minutes or shorter.");

  return {
    version: STORY_VERSION,
    kind: "story",
    profile,
    aspect,
    width,
    height,
    fps: FPS,
    totalFrames: start,
    transitionFrames: Math.round(TRANSITION_SECONDS * FPS),
    carryFrames: Math.round(CARRY_SECONDS * FPS),
    layout,
    captions,
    voice: storyboard.voice ?? null,
    music: storyboard.music ?? null,
    cast: Object.fromEntries(cast),
    scenes,
  };
}

/** Which way an actor comes on (or goes off), from where it stands. */
function enterFrom(slot) {
  if (slot === "far_left" || slot === "left" || slot === "top_left") return "left";
  if (slot === "far_right" || slot === "right" || slot === "top_right") return "right";
  if (slot === "top") return "top";
  return "pop";
}

export { COMMON_ACTIONS };
