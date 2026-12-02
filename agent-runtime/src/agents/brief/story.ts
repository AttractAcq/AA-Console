// The story storyboard (version 2): a video told as one continuous
// illustrated story instead of a sequence of slides.
//
// Version 1 storyboards gave every scene its own animated template, so a
// video played like an animated pitch deck: each scene arrived, said its
// point and left, with nothing carried between them. A story keeps one world
// on screen. A cast of illustrated characters, animals and objects is declared
// once; each beat says which of them are on screen, where, and what they do;
// whatever carries over glides to its new place and keeps what it did. The
// viewer follows a character through a situation, which is how short video
// teaches and sells.
//
// The worker renders this with video-render/code-video/story.mjs and
// story-stage.mjs. Every limit below is enforced in code; the prompt says why.

import { claimedFigures } from "../landing_page/acq/spec.js";
import type { ProofRecord } from "../proof.js";
import { VOICE_IDS } from "../../video/voices.js";
import { CURRENCY_SYMBOLS, ILLUSTRATION_IDS, ILLUSTRATIONS, TRENDS, actionsFor, type IllustrationEntry } from "../../video/illustrations.js";
import { ASPECTS, MUSIC_MOODS, SCENE_PURPOSES, SFX, wordCount, type StoryboardContext } from "./storyboard.js";

export const STORY_VERSION = 2 as const;
export const PLACES = ["far_left", "left", "center", "right", "far_right", "top_left", "top", "top_right"] as const;
export const SIZES = ["s", "m", "l"] as const;
export const CAMERAS = ["hold", "push_in", "pull_out", "drift"] as const;
export const STORY_TRANSITIONS = ["continue", "match_cut", "cut"] as const;
export const TONES = ["light", "dark", "accent"] as const;
export const MIN_BEATS = 3;
export const MAX_BEATS = 10;
export const MAX_CAST = 8;
export const MAX_ACTORS = 5;
const WORDS_PER_SECOND = { calm: 2.3, natural: 2.6, brisk: 3.0 } as const;

export interface StoryCastMember {
  id: string;
  asset: string;
  look: string;
  color: string;
  trend: string;
  symbol: string;
}

export interface StoryActor {
  cast: string;
  place: (typeof PLACES)[number];
  size: (typeof SIZES)[number];
  action: string;
  mood: string;
  label: string;
  flip: boolean;
}

export interface StoryScene {
  purpose: (typeof SCENE_PURPOSES)[number];
  voiceover: string;
  headline: string;
  support: string;
  emphasis: string[];
  seconds: number;
  sfx: (typeof SFX)[number];
  tone: (typeof TONES)[number];
  camera: (typeof CAMERAS)[number];
  focus: string;
  transition: (typeof STORY_TRANSITIONS)[number];
  actors: StoryActor[];
  visual_note: string;
}

export interface StoryStoryboard {
  version: typeof STORY_VERSION;
  aspect: (typeof ASPECTS)[number];
  target_seconds: number;
  voice: { mode: "voiceover" | "captions_only"; pace: "calm" | "natural" | "brisk"; voice_id: string };
  music: { mood: (typeof MUSIC_MOODS)[number]; energy: "low" | "medium" | "high"; bpm: number; arc: "steady" | "build" | "drop_at_cta" };
  captions: "word_highlight" | "phrase" | "none";
  cast: StoryCastMember[];
  scenes: StoryScene[];
}

// ---------------------------------------------------------------------------
// Strict tool schema
// ---------------------------------------------------------------------------

const str = (description: string) => ({ type: "string", description });
const en = (values: readonly string[], description: string) => ({ type: "string", enum: [...values], description });
const obj = (properties: Record<string, unknown>, description?: string) => ({
  type: "object",
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const ALL_LOOKS = [...new Set(Object.values(ILLUSTRATIONS as Record<string, IllustrationEntry>).flatMap((a) => a.looks ?? []))];
const ALL_COLORS = [...new Set(Object.values(ILLUSTRATIONS as Record<string, IllustrationEntry>).flatMap((a) => a.colors ?? []))];
const ALL_MOODS = [...new Set(Object.values(ILLUSTRATIONS as Record<string, IllustrationEntry>).flatMap((a) => a.moods ?? []))];

export const STORY_SCHEMA = obj(
  {
    version: { type: "integer", enum: [STORY_VERSION], description: "Always 2." },
    aspect: en(ASPECTS, "Frame shape. Every social video is 9:16; a VSL is 16:9."),
    target_seconds: { type: "number", description: "Planned length in seconds. Reels 15–45, Stories 10–30, feed video 15–60, VSLs 20–120." },
    voice: obj({
      mode: en(["voiceover", "captions_only"], "voiceover: a narrator tells the story. captions_only: no voice; the headlines carry it."),
      pace: en(["calm", "natural", "brisk"], "Reading pace."),
      voice_id: en([...VOICE_IDS, ""], "The narrator, from the voice library. Empty string for the client's default voice."),
    }),
    music: obj({
      mood: en(MUSIC_MOODS, "The bed's mood."),
      energy: en(["low", "medium", "high"], "How busy the bed is under the voice."),
      bpm: { type: "number", description: "Tempo, 70–150." },
      arc: en(["steady", "build", "drop_at_cta"], "steady throughout, build to the CTA, or drop out on the CTA."),
    }),
    captions: en(["word_highlight", "phrase", "none"], "On-screen captions of the voiceover."),
    cast: {
      type: "array",
      description: "The characters, animals, places and objects in the story, declared once (1–8). One is the hero the viewer follows.",
      items: obj({
        id: str("A short lower_snake_case name for this cast member, e.g. owner, customer, quiet_phone."),
        asset: en(ILLUSTRATION_IDS, "Which illustration plays it."),
        look: en([...ALL_LOOKS, ""], "For a person: their look (hard_hat suits trades). Empty otherwise."),
        color: en([...ALL_COLORS, ""], "For a person: body colour, to tell people apart. Empty otherwise."),
        trend: en([...TRENDS, ""], "For chart, bar_chart or arrow: which way it goes. Empty otherwise."),
        symbol: en([...CURRENCY_SYMBOLS, ""], "For coin or banknote: the currency the client uses. Empty otherwise."),
      }),
    },
    scenes: {
      type: "array",
      description: "3–10 beats in order. The first hooks; the last is the CTA.",
      items: obj({
        purpose: en(SCENE_PURPOSES, "The beat's job in the story."),
        voiceover: str("What the narrator says in this beat, at most 30 words, spoken English. Empty only when voice.mode is captions_only."),
        headline: str("The words at the top of the frame, at most 9 words and 60 characters: the line the viewer reads."),
        support: str("Optional second line under the headline, at most 16 words. Usually empty."),
        emphasis: { type: "array", items: { type: "string" }, description: "Up to 3 words from the headline to colour in the brand accent." },
        seconds: { type: "number", description: "Planned length, 1.5–12. Give the voiceover room: about 2.6 words a second." },
        sfx: en(SFX, "Sound cue on the beat's key moment."),
        tone: en(TONES, "The backdrop: light by default, dark for the low point of the story, accent for the CTA."),
        camera: en(CAMERAS, "hold, push_in (lean in on what matters), pull_out (reveal), or drift."),
        focus: str("The cast id the beat is about; the camera leans toward it. Empty for none."),
        transition: en(STORY_TRANSITIONS, "continue (default: the same world carries on, actors glide to their new places), match_cut (jump to the same actors in a new arrangement), or cut (a fresh start; at most once)."),
        actors: {
          type: "array",
          description: "Who is on screen in this beat and what they do (1–5). Keep the hero on screen; bring objects on when the story needs them.",
          items: obj({
            cast: str("A cast id."),
            place: en(PLACES, "Where it stands. top_* slots float above the ground line."),
            size: en(SIZES, "s, m or l."),
            action: str("One action this illustration can do (from its menu) or a common action; 'none' to stay still."),
            mood: en([...ALL_MOODS, ""], "For a character or animal: how they feel now. Empty to keep the last mood."),
            label: str("Optional short tag above it, at most 4 words, e.g. 'No bookings'. Usually empty."),
            flip: { type: "boolean", description: "Face the other way." },
          }),
        },
        visual_note: str("At most 25 words on what the viewer should notice in this beat."),
      }),
    },
  },
  "The story the video worker animates.",
);

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const entry = (id: string) => (ILLUSTRATIONS as Record<string, IllustrationEntry>)[id];

/** Every way this story breaks the contract, as lines the model can act on. */
export function storyProblems(sb: StoryStoryboard, ctx: StoryboardContext): string[] {
  const p: string[] = [];
  const max = (label: string, text: string, n: number) => {
    const w = wordCount(text);
    if (w > n) p.push(`${label} is ${w} words; the limit is ${n}.`);
  };
  const scenes = sb.scenes ?? [];
  const castList = sb.cast ?? [];
  const vsl = ctx.contentFormat === "vsl";

  if (scenes.length < MIN_BEATS || scenes.length > MAX_BEATS) p.push(`The story has ${scenes.length} beats; it needs ${MIN_BEATS}–${MAX_BEATS}.`);
  const [lo, hi] = ctx.contentFormat === "story" ? [6, 30] : ctx.contentFormat === "reel" ? [8, 60] : vsl ? [20, 120] : [8, 90];
  if (!(sb.target_seconds >= lo && sb.target_seconds <= hi)) p.push(`target_seconds is ${sb.target_seconds}; a ${ctx.contentFormat} runs ${lo}–${hi} seconds.`);
  if (!(sb.music?.bpm >= 70 && sb.music?.bpm <= 150)) p.push(`music.bpm is ${sb.music?.bpm}; use 70–150.`);
  if (vsl && sb.aspect !== "16:9") p.push(`A VSL is 16:9, not ${sb.aspect}.`);
  if (!vsl && sb.aspect !== "9:16") p.push(`Social video is 9:16, not ${sb.aspect}.`);

  // ---- cast ----
  const cast = new Map<string, StoryCastMember>();
  if (castList.length < 1 || castList.length > MAX_CAST) p.push(`The cast has ${castList.length} members; use 1–${MAX_CAST}.`);
  for (const m of castList) {
    if (!/^[a-z][a-z0-9_]{0,23}$/.test(m.id)) p.push(`Cast id "${m.id}" must be lower_snake_case, at most 24 characters.`);
    if (cast.has(m.id)) p.push(`Cast id "${m.id}" is used twice.`);
    const e = entry(m.asset);
    if (!e) { p.push(`Cast "${m.id}" uses "${m.asset}", which is not an illustration.`); continue; }
    if (m.look && !e.looks?.includes(m.look)) p.push(`Cast "${m.id}": ${m.asset} has no look "${m.look}".`);
    if (m.color && !e.colors?.includes(m.color)) p.push(`Cast "${m.id}": ${m.asset} has no color "${m.color}".`);
    if (m.trend && !["chart", "bar_chart", "arrow"].includes(m.asset)) p.push(`Cast "${m.id}": trend is only for chart, bar_chart or arrow.`);
    if (m.symbol && !["coin", "banknote"].includes(m.asset)) p.push(`Cast "${m.id}": symbol is only for coin or banknote.`);
    cast.set(m.id, m);
  }
  const characters = castList.filter((m) => ["character", "animal"].includes(entry(m.asset)?.kind ?? ""));
  if (!characters.length) p.push("The cast needs a character (a person or animal) for the viewer to follow.");

  // ---- beats ----
  const first = scenes[0];
  const last = scenes.at(-1);
  if (first && first.purpose !== "hook") p.push("Beat 1 must be the hook.");
  const hookMax = vsl ? 6 : 3.5;
  if (first && first.seconds > hookMax) p.push(`The hook runs ${first.seconds}s; keep it within ${hookMax}s.`);
  if (last && last.purpose !== "cta") p.push("The last beat must be the CTA.");
  const total = scenes.reduce((n, s) => n + (Number.isFinite(s.seconds) ? s.seconds : 0), 0);
  if (sb.target_seconds && Math.abs(total - sb.target_seconds) > sb.target_seconds * 0.2) {
    p.push(`Beats add up to ${total.toFixed(1)}s against a ${sb.target_seconds}s target; bring them within 20%.`);
  }
  const voiced = sb.voice?.mode === "voiceover";
  const wps = WORDS_PER_SECOND[sb.voice?.pace ?? "natural"] ?? 2.6;
  const cuts = scenes.slice(1).filter((s) => s.transition === "cut").length;
  if (cuts > 1) p.push(`The story cuts away ${cuts} times; a story flows, so cut at most once and continue otherwise.`);

  const appearances = new Map<string, number>();
  let before = new Set<string>();
  scenes.forEach((s, i) => {
    const n = `Beat ${i + 1}`;
    if (!(s.seconds >= 1.5 && s.seconds <= 12)) p.push(`${n} runs ${s.seconds}s; use 1.5–12.`);
    if (!s.headline.trim()) p.push(`${n} has no headline.`);
    max(`${n} headline`, s.headline, 9);
    if (s.headline.length > 60) p.push(`${n} headline is ${s.headline.length} characters; keep it within 60.`);
    max(`${n} support`, s.support, 16);
    max(`${n} voiceover`, s.voiceover, 30);
    max(`${n} visual_note`, s.visual_note, 25);
    if (voiced) {
      if (!s.voiceover.trim()) p.push(`${n} has no voiceover line, but the video is voiced.`);
      const needed = wordCount(s.voiceover) / wps;
      if (needed > s.seconds + 0.25) p.push(`${n}'s voiceover needs about ${needed.toFixed(1)}s at a ${sb.voice.pace} pace but the beat runs ${s.seconds}s. Shorten the line or lengthen the beat.`);
    } else if (s.voiceover.trim()) {
      p.push(`${n} has a voiceover line, but voice.mode is captions_only.`);
    }
    if (s.emphasis.length > 3) p.push(`${n} emphasises ${s.emphasis.length} words; at most 3.`);
    for (const word of s.emphasis) {
      if (!word.trim() || !norm(s.headline).includes(norm(word))) p.push(`${n} emphasises "${word}", which is not in its headline.`);
    }

    const actors = s.actors ?? [];
    if (actors.length < (s.purpose === "cta" ? 0 : 1) || actors.length > MAX_ACTORS) p.push(`${n} has ${actors.length} actors; use 1–${MAX_ACTORS}.`);
    const here = new Set<string>();
    for (const a of actors) {
      const member = cast.get(a.cast);
      if (!member) { p.push(`${n} uses "${a.cast}", which is not in the cast.`); continue; }
      if (here.has(a.cast)) p.push(`${n} lists "${a.cast}" twice.`);
      here.add(a.cast);
      appearances.set(a.cast, (appearances.get(a.cast) ?? 0) + 1);
      const e = entry(member.asset)!;
      if (a.action && !actionsFor(member.asset).includes(a.action)) {
        p.push(`${n}: ${a.cast} (${member.asset}) cannot "${a.action}". It can: ${actionsFor(member.asset).join(", ")}.`);
      }
      if (a.mood && !e.moods?.includes(a.mood)) p.push(`${n}: ${a.cast} has no mood "${a.mood}".`);
      max(`${n} ${a.cast} label`, a.label, 4);
      if (a.label.length > 24) p.push(`${n} ${a.cast} label is ${a.label.length} characters; keep it within 24.`);
    }
    if (s.focus && !here.has(s.focus)) p.push(`${n} focuses on "${s.focus}", which is not on screen in that beat.`);
    // Continuity: unless the story deliberately cuts, something carries over.
    if (i > 0 && s.transition !== "cut" && actors.length && ![...here].some((id) => before.has(id))) {
      p.push(`${n} shares nobody with beat ${i}. Keep at least one actor on screen across beats (usually the hero), or make this the one cut.`);
    }
    before = here;
  });

  const heroBeats = Math.max(0, ...characters.map((c) => appearances.get(c.id) ?? 0));
  if (scenes.length && heroBeats < Math.ceil(scenes.length / 2)) {
    p.push(`No character is on screen in at least half the beats (best: ${heroBeats} of ${scenes.length}). Give the story a hero the viewer follows.`);
  }

  // Any figure on screen or spoken that the writer was not given is invented.
  const known = new Set(claimedFigures(ctx.sourceText, { all: true }));
  const shown = scenes.flatMap((s) => [s.headline, s.support, s.voiceover, ...(s.actors ?? []).map((a) => a.label)]);
  const invented = [...new Set(shown.flatMap((t) => claimedFigures(t)))].filter((f) => !known.has(f));
  if (invented.length) p.push(`These figures appear nowhere in what you were given: ${invented.join(", ")}. Remove them or use only given figures.`);
  if (shown.some((t) => /<[a-z/!]/i.test(t) || /\*\*|__|^#/m.test(t))) p.push("A field contains HTML or markdown. Fields are plain text.");
  return p;
}

// ---------------------------------------------------------------------------
// What gets stored
// ---------------------------------------------------------------------------

/** The columns derived from a story, the same shape a version 1 storyboard stores. */
export function storyColumns(sb: StoryStoryboard) {
  return {
    video_storyboard: sb,
    script: sb.scenes.map((s, i) => `SHOT ${i + 1}: ${s.headline.trim()}`).join("\n"),
    frame_plan: sb.scenes.map((s, i) => JSON.stringify({ scene: i + 1, duration_sec: s.seconds, template: "story", purpose: s.purpose })),
    frame_count: sb.scenes.length,
    call_to_action: sb.scenes.at(-1)!.headline.trim(),
  };
}

/** The story as a person approves it. */
export function storyMarkdown(sb: StoryStoryboard): string {
  const total = sb.scenes.reduce((n, s) => n + s.seconds, 0);
  const castLine = sb.cast.map((m) => `${m.id} (${m.asset.replaceAll("_", " ")}${m.look ? `, ${m.look.replaceAll("_", " ")}` : ""})`).join(" · ");
  const head = [
    `**${sb.aspect} · about ${Math.round(total)}s · ${sb.scenes.length} beats**`,
    `**Cast:** ${castLine}`,
    `Voice: ${sb.voice.mode === "voiceover" ? `voiceover, ${sb.voice.pace} pace, ${sb.voice.voice_id || "client default voice"}` : "none, captions carry it"} · Music: ${sb.music.mood}, ${sb.music.energy} energy, ${sb.music.bpm} bpm, ${sb.music.arc.replaceAll("_", " ")}`,
  ].join("\n\n");
  const rows = sb.scenes.map((s, i) => {
    const who = s.actors.map((a) => `${a.cast} ${a.action && a.action !== "none" ? a.action.replaceAll("_", " ") : "stays"}${a.mood ? ` (${a.mood})` : ""}${a.label ? ` “${a.label}”` : ""}`).join(", ");
    return [
      `### ${i + 1}. ${s.purpose} · ${s.seconds}s${i > 0 && s.transition !== "continue" ? ` · ${s.transition.replaceAll("_", " ")}` : ""}`,
      `**On screen:** ${s.headline}${s.support ? ` — ${s.support}` : ""}`,
      s.voiceover ? `**Voiceover:** ${s.voiceover}` : "",
      who ? `**Action:** ${who}` : "",
      s.visual_note ? `**Visual:** ${s.visual_note}` : "",
    ].filter(Boolean).join("\n");
  });
  return [head, ...rows].join("\n\n");
}

export function isStory(value: unknown): value is StoryStoryboard {
  return Boolean(value && typeof value === "object" && (value as { version?: unknown }).version === STORY_VERSION);
}
