// The video storyboard: what a video brief hands the local video worker.
//
// A video brief used to be a shot list for an AI footage generator: silent,
// one physical "beat" per shot, graphics forbidden. The worker that actually
// makes our videos renders animated HTML scenes over a voiceover, music and
// sound effects, so it needs a different contract — the one a motion designer
// would ask for:
//
//   - per scene: the job it does in the story, the voiceover line, the words on
//     screen, which animated template carries them, the transition in, the
//     sound cue, the words to emphasise, a length;
//   - per video: aspect, target length, voice, music mood and energy curve,
//     caption style.
//
// Phase 1 writes and approves this contract. Phase 2 (scene templates) and
// phase 3 (voice, music, mix) consume it. Until then the worker renders the
// headlines as captions from the script/frame_plan columns derived here, so a
// storyboard brief is renderable from the day it is written.
//
// Every limit below is enforced in code; the model is told why in the prompt.

import { claimedFigures } from "../landing_page/acq/spec.js";
import type { ProofRecord } from "../proof.js";
import { VOICE_IDS } from "../../video/voices.js";

export const STORYBOARD_VERSION = 1 as const;

/** The job a scene does in the story. */
export const SCENE_PURPOSES = [
  "hook",
  "problem",
  "agitate",
  "insight",
  "mechanism",
  "proof",
  "offer",
  "objection",
  "cta",
] as const;

/**
 * Animated scene templates the worker renders (phase 2). Each is one
 * deterministic HTML timeline styled by the client's brand theme.
 */
export const SCENE_TEMPLATES = {
  kinetic_type: "The headline revealed word by word, big. For hooks and single punchy claims.",
  headline_support: "Headline with a supporting line beneath. The default explanatory scene.",
  big_number: "One figure counting up with a label (stat_value + stat_label). Only figures you were given.",
  stat_stack: "Two to four short figure lines stacked (items). Only figures you were given.",
  checklist: "Items ticked off one by one (items, 2–6). For what's included or what to do.",
  steps: "Numbered steps appearing in order (items, 2–5).",
  problem_list: "Items appearing then crossed out (items, 2–5). For pains, myths, wrong options.",
  compare: "Two columns, left vs right (items written 'left | right', 2–5 rows).",
  before_after: "A before state wiping to an after state (items: [before label, after label]); with proof_ref it uses a cleared photo.",
  phone_screen: "A phone mockup whose screen shows items as UI rows (messages, notifications, a gallery). For anything that happens on a phone.",
  quote: "A large quotation. Only verbatim from cleared proof (proof_ref required).",
  proof_photo: "A cleared proof photo with the headline over it (proof_ref required).",
  split_reveal: "Headline split in two halves that slide apart to reveal the support line. For contrasts and reversals.",
  logo_end_card: "The closing card: business name, the CTA as headline, support line. Always the last scene.",
} as const;
export type SceneTemplate = keyof typeof SCENE_TEMPLATES;
export const SCENE_TEMPLATE_IDS = Object.keys(SCENE_TEMPLATES) as SceneTemplate[];

export const TRANSITIONS = ["cut", "slide_left", "slide_up", "mask_wipe", "zoom_through", "whip", "fade"] as const;
export const SFX = ["none", "whoosh", "pop", "click", "tick", "riser", "impact", "swoosh_up", "ding"] as const;
export const MUSIC_MOODS = ["uplifting", "confident", "calm", "urgent", "warm", "playful", "dramatic", "minimal"] as const;
/** Social video is 9:16; a VSL (Motion Design) is 16:9. Nothing else renders. */
export const ASPECTS = ["9:16", "16:9"] as const;

export interface StoryboardScene {
  purpose: (typeof SCENE_PURPOSES)[number];
  voiceover: string;
  headline: string;
  support: string;
  emphasis: string[];
  template: SceneTemplate;
  items: string[];
  stat_value: string;
  stat_label: string;
  proof_ref: string;
  visual_note: string;
  transition_in: (typeof TRANSITIONS)[number];
  sfx: (typeof SFX)[number];
  seconds: number;
}

export interface Storyboard {
  version: typeof STORYBOARD_VERSION;
  aspect: (typeof ASPECTS)[number];
  target_seconds: number;
  voice: { mode: "voiceover" | "captions_only"; pace: "calm" | "natural" | "brisk"; voice_id: string };
  music: {
    mood: (typeof MUSIC_MOODS)[number];
    energy: "low" | "medium" | "high";
    bpm: number;
    arc: "steady" | "build" | "drop_at_cta";
  };
  captions: "word_highlight" | "phrase" | "none";
  scenes: StoryboardScene[];
}

// ---------------------------------------------------------------------------
// Strict tool schema. Every property required, every object closed; "not used"
// is an empty string or array. Numbers and counts are checked in code.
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

export const STORYBOARD_SCHEMA = obj(
  {
    version: { type: "integer", enum: [STORYBOARD_VERSION], description: "Always 1." },
    aspect: en(ASPECTS, "Frame shape. Every social video is 9:16; a VSL is 16:9."),
    target_seconds: { type: "number", description: "Planned length in seconds. Reels 15–45, Stories 10–30, feed video 15–60, VSLs 20–120." },
    voice: obj({
      mode: en(["voiceover", "captions_only"], "voiceover: a narrator reads each scene's line. captions_only: no voice; the words on screen carry it."),
      pace: en(["calm", "natural", "brisk"], "Reading pace. Brisk suits hooks and short social; calm suits care, finance, premium."),
      voice_id: en([...VOICE_IDS, ""], "The narrator, from the voice library. Empty string for the client's default voice."),
    }),
    music: obj({
      mood: en(MUSIC_MOODS, "The bed's mood."),
      energy: en(["low", "medium", "high"], "How busy the bed is under the voice."),
      bpm: { type: "number", description: "Tempo, 70–150. Transitions land on the beat." },
      arc: en(["steady", "build", "drop_at_cta"], "steady throughout, build to the CTA, or drop out on the CTA for emphasis."),
    }),
    captions: en(["word_highlight", "phrase", "none"], "On-screen captions of the voiceover. word_highlight suits muted social viewing."),
    scenes: {
      type: "array",
      description: "3–10 scenes in order. The first is the hook; the last is the CTA on a logo_end_card.",
      items: obj({
        purpose: en(SCENE_PURPOSES, "The scene's job in the story."),
        voiceover: str("What the narrator says in this scene, at most 30 words, spoken English. Empty when voice.mode is captions_only, and allowed empty on the end card."),
        headline: str("The words on screen, at most 9 words and 60 characters. Not a transcript of the voiceover: the punch of it."),
        support: str("Optional second line on screen, at most 16 words. Empty if not needed."),
        emphasis: { type: "array", items: { type: "string" }, description: "Up to 3 single words from the headline or voiceover to highlight in the brand accent." },
        template: en(SCENE_TEMPLATE_IDS, "Which animated template carries this scene."),
        items: { type: "array", items: { type: "string" }, description: "List content for list templates (checklist, steps, problem_list, stat_stack, compare as 'left | right', before_after as [before, after], phone_screen rows). At most 6 items, 8 words each. Empty otherwise." },
        stat_value: str("For big_number: the figure exactly as given, e.g. 'R7,500'. Empty otherwise."),
        stat_label: str("For big_number: what the figure is, at most 6 words. Empty otherwise."),
        proof_ref: str("For quote, proof_photo or before_after with a photo: a cleared proof reference. Empty otherwise."),
        visual_note: str("Art direction for this scene in at most 25 words: what moves, what the eye lands on. No colours or fonts — the brand supplies those."),
        transition_in: en(TRANSITIONS, "How this scene arrives. The first scene is always cut."),
        sfx: en(SFX, "Sound cue on this scene's entrance or reveal."),
        seconds: { type: "number", description: "Planned length, 1.5–12. With a voiceover it must give the line room: about 2.6 words a second." },
      }),
    },
  },
  "The storyboard the video worker renders.",
);

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

export const MIN_SCENES = 3;
export const MAX_SCENES = 10;
/** Comfortable narration speed, words per second, by pace. */
const WORDS_PER_SECOND = { calm: 2.3, natural: 2.6, brisk: 3.0 } as const;
const LIST_TEMPLATES = new Set<SceneTemplate>(["checklist", "steps", "problem_list", "stat_stack", "compare", "phone_screen"]);

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

export interface StoryboardContext {
  /** Everything the writer was given; a figure not in here was invented. */
  sourceText: string;
  /** Cleared proof, the only source a quote or proof photo may cite. */
  proof: ProofRecord[];
  /** The idea's placement, which bounds the length; "vsl" for a Motion Design VSL. */
  contentFormat: string;
}

/** The format a stored storyboard is checked as: a 16:9 storyboard is a VSL. */
export function storyboardFormat(contentFormat: string | null | undefined, aspect: string | null | undefined): string {
  return aspect === "16:9" ? "vsl" : contentFormat ?? "single";
}

/** Every way this storyboard breaks the contract, as lines the model can act on. */
export function storyboardProblems(sb: Storyboard, ctx: StoryboardContext): string[] {
  const p: string[] = [];
  const max = (label: string, text: string, n: number) => {
    const w = wordCount(text);
    if (w > n) p.push(`${label} is ${w} words; the limit is ${n}.`);
  };
  const scenes = sb.scenes ?? [];

  if (scenes.length < MIN_SCENES || scenes.length > MAX_SCENES) {
    p.push(`The storyboard has ${scenes.length} scenes; it needs ${MIN_SCENES}–${MAX_SCENES}.`);
  }
  const vsl = ctx.contentFormat === "vsl";
  const [lo, hi] = ctx.contentFormat === "story" ? [6, 30] : ctx.contentFormat === "reel" ? [8, 60] : vsl ? [20, 120] : [8, 90];
  if (!(sb.target_seconds >= lo && sb.target_seconds <= hi)) {
    p.push(`target_seconds is ${sb.target_seconds}; a ${ctx.contentFormat} runs ${lo}–${hi} seconds.`);
  }
  if (!(sb.music?.bpm >= 70 && sb.music?.bpm <= 150)) p.push(`music.bpm is ${sb.music?.bpm}; use 70–150.`);
  if (vsl && sb.aspect !== "16:9") p.push(`A VSL is 16:9, not ${sb.aspect}.`);
  if (!vsl && sb.aspect !== "9:16") p.push(`Social video is 9:16, not ${sb.aspect}.`);

  const first = scenes[0];
  const last = scenes.at(-1);
  if (first && first.purpose !== "hook") p.push("Scene 1 must be the hook.");
  const hookMax = vsl ? 6 : 3.5;
  if (first && first.seconds > hookMax) p.push(`The hook runs ${first.seconds}s; keep it within ${hookMax}s so it lands before attention moves.`);
  if (first && first.transition_in !== "cut") p.push("Scene 1 must arrive on a cut.");
  if (last && (last.purpose !== "cta" || last.template !== "logo_end_card")) {
    p.push("The last scene must be the CTA on a logo_end_card.");
  }
  scenes.forEach((s, i) => {
    if (i < scenes.length - 1 && s.template === "logo_end_card") p.push(`Scene ${i + 1}: logo_end_card is only for the last scene.`);
  });

  const total = scenes.reduce((n, s) => n + (Number.isFinite(s.seconds) ? s.seconds : 0), 0);
  if (sb.target_seconds && Math.abs(total - sb.target_seconds) > sb.target_seconds * 0.2) {
    p.push(`Scenes add up to ${total.toFixed(1)}s against a ${sb.target_seconds}s target; bring them within 20%.`);
  }

  const voiced = sb.voice?.mode === "voiceover";
  const wps = WORDS_PER_SECOND[sb.voice?.pace ?? "natural"] ?? 2.6;
  const refs = new Map(ctx.proof.filter((r) => r.ref_number).map((r) => [norm(r.ref_number!), r]));

  scenes.forEach((s, i) => {
    const n = `Scene ${i + 1}`;
    if (!(s.seconds >= 1.5 && s.seconds <= 12)) p.push(`${n} runs ${s.seconds}s; use 1.5–12.`);
    if (!s.headline.trim()) p.push(`${n} has no headline.`);
    max(`${n} headline`, s.headline, 9);
    if (s.headline.length > 60) p.push(`${n} headline is ${s.headline.length} characters; keep it within 60.`);
    max(`${n} support`, s.support, 16);
    max(`${n} voiceover`, s.voiceover, 30);
    max(`${n} visual_note`, s.visual_note, 25);
    if (voiced) {
      if (!s.voiceover.trim() && s.template !== "logo_end_card") p.push(`${n} has no voiceover line, but the video is voiced.`);
      const needed = wordCount(s.voiceover) / wps;
      if (needed > s.seconds + 0.25) {
        p.push(`${n}'s voiceover needs about ${needed.toFixed(1)}s at a ${sb.voice.pace} pace but the scene runs ${s.seconds}s. Shorten the line or lengthen the scene.`);
      }
    } else if (s.voiceover.trim()) {
      p.push(`${n} has a voiceover line, but voice.mode is captions_only.`);
    }

    if (s.emphasis.length > 3) p.push(`${n} emphasises ${s.emphasis.length} words; at most 3.`);
    const spoken = norm(`${s.headline} ${s.voiceover} ${s.support}`);
    for (const word of s.emphasis) {
      if (!word.trim() || !spoken.includes(norm(word))) p.push(`${n} emphasises "${word}", which is not in its headline, support or voiceover.`);
    }

    if (s.items.length > 6) p.push(`${n} has ${s.items.length} items; at most 6.`);
    s.items.forEach((item, j) => max(`${n} item ${j + 1}`, item, 8));
    if (LIST_TEMPLATES.has(s.template) && s.items.length < 2) p.push(`${n} uses ${s.template}, which needs at least 2 items.`);
    if (s.template === "compare" && s.items.some((item) => !item.includes("|"))) {
      p.push(`${n} uses compare: write each item as 'left | right'.`);
    }
    if (s.template === "before_after" && s.items.length !== 2) p.push(`${n} uses before_after: items are [before label, after label].`);
    if (s.template === "big_number" && (!s.stat_value.trim() || !s.stat_label.trim())) {
      p.push(`${n} uses big_number, which needs stat_value and stat_label.`);
    }
    max(`${n} stat_label`, s.stat_label, 6);

    if (s.template === "quote" || s.template === "proof_photo") {
      const record = refs.get(norm(s.proof_ref));
      if (!record) {
        p.push(`${n} uses ${s.template}, which needs a cleared proof_ref.${refs.size ? ` Cleared: ${[...refs.keys()].join(", ")}.` : " There is no cleared proof; choose another template."}`);
      } else if (s.template === "quote") {
        const source = norm([record.claim, record.evidence, record.body, record.title].filter(Boolean).join(" \n "));
        if (!source.includes(norm(s.headline))) p.push(`${n} quote is not verbatim from ${s.proof_ref}. Copy it exactly.`);
      }
    } else if (s.proof_ref.trim() && !refs.has(norm(s.proof_ref))) {
      p.push(`${n} cites ${s.proof_ref}, which is not cleared proof.`);
    }
  });

  // Any figure on screen or spoken that the writer was not given is invented.
  const known = new Set(claimedFigures(ctx.sourceText, { all: true }));
  const shown = scenes.flatMap((s) => [s.headline, s.support, s.voiceover, s.stat_value, s.stat_label, ...s.items]);
  const invented = [...new Set(shown.flatMap((t) => claimedFigures(t)))].filter((f) => !known.has(f));
  if (invented.length) {
    p.push(`These figures appear nowhere in what you were given: ${invented.join(", ")}. Remove them or use only given figures.`);
  }
  if (shown.some((t) => /<[a-z/!]/i.test(t) || /\*\*|__|^#/m.test(t))) {
    p.push("A field contains HTML or markdown. Fields are plain text; the template does the styling.");
  }
  return p;
}

// ---------------------------------------------------------------------------
// What gets stored
// ---------------------------------------------------------------------------

/**
 * The columns derived from a storyboard. script and frame_plan keep the
 * worker's caption renderer working until the scene engine lands: one
 * "SHOT n: headline" line per scene, and the scene itself (with duration_sec)
 * as each frame_plan entry. The CTA is the end card's headline, which is the
 * line the renderer checks the final caption against.
 */
export function storyboardColumns(sb: Storyboard): {
  video_storyboard: Storyboard;
  script: string;
  frame_plan: string[];
  frame_count: number;
  call_to_action: string;
} {
  return {
    video_storyboard: sb,
    script: sb.scenes.map((s, i) => `SHOT ${i + 1}: ${s.headline.trim()}`).join("\n"),
    frame_plan: sb.scenes.map((s, i) => JSON.stringify({ scene: i + 1, duration_sec: s.seconds, template: s.template, purpose: s.purpose })),
    frame_count: sb.scenes.length,
    call_to_action: sb.scenes.at(-1)!.headline.trim(),
  };
}

/** The storyboard as a person approves it. */
export function storyboardMarkdown(sb: Storyboard): string {
  const total = sb.scenes.reduce((n, s) => n + s.seconds, 0);
  const head = [
    `**${sb.aspect} · about ${Math.round(total)}s · ${sb.scenes.length} scenes**`,
    `Voice: ${sb.voice.mode === "voiceover" ? `voiceover, ${sb.voice.pace} pace, ${sb.voice.voice_id || "client default voice"}` : "none, captions carry it"} · Music: ${sb.music.mood}, ${sb.music.energy} energy, ${sb.music.bpm} bpm, ${sb.music.arc.replaceAll("_", " ")} · Captions: ${sb.captions.replaceAll("_", " ")}`,
  ].join("\n\n");
  const rows = sb.scenes.map((s, i) => {
    const lines = [
      `### ${i + 1}. ${s.purpose} · ${s.template.replaceAll("_", " ")} · ${s.seconds}s`,
      `**On screen:** ${s.headline}${s.support ? ` — ${s.support}` : ""}`,
      s.voiceover ? `**Voiceover:** ${s.voiceover}` : "",
      s.items.length ? `**Items:** ${s.items.join(" · ")}` : "",
      s.stat_value ? `**Figure:** ${s.stat_value} — ${s.stat_label}` : "",
      s.proof_ref ? `**Proof:** ${s.proof_ref}` : "",
      s.visual_note ? `**Visual:** ${s.visual_note}` : "",
      `**In:** ${s.transition_in.replaceAll("_", " ")}${s.sfx !== "none" ? ` · **SFX:** ${s.sfx.replaceAll("_", " ")}` : ""}${s.emphasis.length ? ` · **Emphasis:** ${s.emphasis.join(", ")}` : ""}`,
    ];
    return lines.filter(Boolean).join("\n");
  });
  return [head, ...rows].join("\n\n");
}

export function asStoryboard(value: unknown): Storyboard {
  return value as Storyboard;
}
