// Narration: each scene's voiceover synthesised with Kokoro on the worker, with
// word timings for the captions and scene lengths set from the real audio.
//
// Kokoro does not report word timings, so they are measured: each line is
// spoken phrase by phrase (sentences, long ones split at commas), silence is
// trimmed from each phrase, and words inside a phrase are placed by syllable
// weight, then snapped to the nearest pause in the audio where one is close.
// Phrases are short, so a word lands within a few hundred milliseconds even
// before snapping.

import { energyFrames, resample, SAMPLE_RATE, voicedRange, normalisePeak } from "./audio.mjs";
import { PACE_SPEED, TTS_MODEL } from "./voices.mjs";

/** Silence before the first word of a scene and after its last. */
export const LEAD_SECONDS = 0.15;
export const TAIL_SECONDS = 0.35;
const PHRASE_GAP = 0.12;
const SENTENCE_GAP = 0.2;

/** Split a line into phrases a narrator would breathe between. */
export function phrases(text) {
  const sentences = text.match(/[^.!?]+[.!?]*["')\]]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const out = [];
  for (const sentence of sentences) {
    const words = sentence.split(/\s+/);
    if (words.length <= 10) { out.push({ text: sentence, end: true }); continue; }
    const parts = sentence.split(/(?<=,)\s+/);
    parts.forEach((part, i) => out.push({ text: part, end: i === parts.length - 1 }));
  }
  return out;
}

/** A rough syllable count, enough to weight how long a word takes to say. */
export function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!w) return 1;
  if (/^\d+$/.test(w)) return Math.max(1, w.length);
  const groups = w.replace(/e$/, "").match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

/**
 * Place the words of one phrase inside its voiced span. Boundaries are spread
 * by syllable weight, then moved to the lowest-energy frame within 120 ms.
 */
export function timeWords(words, samples, rate) {
  const n = words.length;
  const total = samples.length / rate;
  if (n === 0) return [];
  const weights = words.map((w) => syllables(w) + 0.6);
  const sum = weights.reduce((a, b) => a + b, 0);
  const bounds = [0];
  let acc = 0;
  for (let i = 0; i < n - 1; i += 1) {
    acc += weights[i];
    bounds.push((acc / sum) * total);
  }
  bounds.push(total);
  const { frames, frameSeconds } = energyFrames(samples, rate);
  for (let i = 1; i < n; i += 1) {
    const centre = Math.round(bounds[i] / frameSeconds);
    let best = centre;
    for (let f = centre - 12; f <= centre + 12; f += 1) {
      if (f > 0 && f < frames.length && frames[f] < frames[best]) best = f;
    }
    const snapped = best * frameSeconds;
    if (snapped > bounds[i - 1] + 0.05 && snapped < bounds[i + 1] - 0.05) bounds[i] = snapped;
  }
  return words.map((text, i) => ({ text, at: bounds[i], end: bounds[i + 1] }));
}

let cached;
/** Load Kokoro once per process. */
export async function loadKokoro() {
  if (!cached) {
    const { KokoroTTS } = await import("kokoro-js");
    cached = KokoroTTS.from_pretrained(TTS_MODEL, { dtype: "q8", device: "cpu" });
  }
  return cached;
}

/**
 * Synthesise every scene's line.
 * `speak(text, {voice, speed})` returns { audio: Float32Array, sampling_rate };
 * tests inject one, production uses Kokoro.
 */
export async function narrateStoryboard(storyboard, { voice, speak, signal } = {}) {
  const say = speak ?? (async (text, options) => (await loadKokoro()).generate(text, options));
  const speed = PACE_SPEED[storyboard.voice?.pace] ?? 1;
  const scenes = [];
  for (const scene of storyboard.scenes) {
    signal?.throwIfAborted();
    const line = (scene.voiceover ?? "").trim();
    if (storyboard.voice?.mode !== "voiceover" || !line) {
      scenes.push({ samples: new Float32Array(0), seconds: 0, words: [] });
      continue;
    }
    const chunks = [];
    const words = [];
    let cursor = 0;
    for (const phrase of phrases(line)) {
      const raw = await say(phrase.text, { voice, speed });
      const upsampled = resample(raw.audio, raw.sampling_rate, SAMPLE_RATE);
      const [from, to] = voicedRange(upsampled, SAMPLE_RATE);
      const voiced = upsampled.subarray(from, to);
      for (const w of timeWords(phrase.text.split(/\s+/).filter(Boolean), voiced, SAMPLE_RATE)) {
        words.push({ text: w.text, at: +(cursor + w.at).toFixed(3), end: +(cursor + w.end).toFixed(3) });
      }
      chunks.push(voiced);
      cursor += voiced.length / SAMPLE_RATE;
      const gap = phrase.end ? SENTENCE_GAP : PHRASE_GAP;
      chunks.push(new Float32Array(Math.round(gap * SAMPLE_RATE)));
      cursor += gap;
    }
    chunks.pop();
    const length = chunks.reduce((n, c) => n + c.length, 0);
    const samples = new Float32Array(length);
    let offset = 0;
    for (const c of chunks) { samples.set(c, offset); offset += c.length; }
    normalisePeak(samples, -3);
    scenes.push({ samples, seconds: length / SAMPLE_RATE, words });
  }
  return scenes;
}

/**
 * The storyboard with each scene lengthened, if needed, so its line fits with
 * a lead-in and a tail, and its words timed from the real audio.
 */
export function timeToNarration(storyboard, narration) {
  return {
    ...storyboard,
    scenes: storyboard.scenes.map((scene, i) => {
      const spoken = narration[i];
      if (!spoken?.seconds) return { ...scene, words: [] };
      return {
        ...scene,
        seconds: +Math.max(Number(scene.seconds), LEAD_SECONDS + spoken.seconds + TAIL_SECONDS).toFixed(3),
        words: spoken.words.map((w) => ({ ...w, at: +(w.at + LEAD_SECONDS).toFixed(3), end: +(w.end + LEAD_SECONDS).toFixed(3) })),
      };
    }),
  };
}
