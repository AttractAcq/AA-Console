import test from "node:test";
import assert from "node:assert/strict";
import { SAMPLE_RATE, wavBytes } from "./audio.mjs";
import { generateMusicBed, MOODS } from "./music.mjs";
import { narrateStoryboard, phrases, syllables, timeToNarration, LEAD_SECONDS, TAIL_SECONDS } from "./narrate.mjs";
import { mixSoundtrack } from "./soundtrack.mjs";
import { synthSfx, SFX_KINDS } from "./sfx.mjs";
import { compileStoryboard } from "./storyboard.mjs";
import { resolveVoice, DEFAULT_VOICE } from "./voices.mjs";

// A fake voice: 0.3 s of tone per word with 60 ms gaps, at Kokoro's 24 kHz.
async function speak(text) {
  const rate = 24_000;
  const words = text.split(/\s+/).filter(Boolean);
  const out = new Float32Array(Math.round((0.1 + words.length * 0.36) * rate));
  words.forEach((_, w) => {
    const start = Math.round((0.05 + w * 0.36) * rate);
    for (let n = 0; n < 0.3 * rate; n += 1) out[start + n] = 0.5 * Math.sin((2 * Math.PI * 220 * n) / rate);
  });
  return { audio: out, sampling_rate: rate };
}

const storyboard = {
  version: 1, aspect: "9:16", target_seconds: 6,
  voice: { mode: "voiceover", pace: "natural", voice_id: "" },
  music: { mood: "confident", energy: "medium", bpm: 120, arc: "drop_at_cta" },
  captions: "word_highlight",
  scenes: [
    { purpose: "hook", template: "kinetic_type", seconds: 1.5, headline: "Hook", sfx: "pop",
      voiceover: "Your phone is nearly full. Years of jobs in there." },
    { purpose: "cta", template: "logo_end_card", seconds: 2, headline: "Book the call", sfx: "riser", voiceover: "Book the call." },
  ],
};

test("splits lines into breaths and counts syllables", () => {
  assert.deepEqual(phrases("One. Two words! A much longer sentence, with a comma, that keeps going on and on.").map((p) => p.text),
    ["One.", "Two words!", "A much longer sentence,", "with a comma,", "that keeps going on and on."]);
  assert.equal(syllables("camera"), 3);
  assert.equal(syllables("jobs"), 1);
});

test("narrates each scene, times every word and lengthens scenes to fit the voice", async () => {
  const narration = await narrateStoryboard(storyboard, { voice: DEFAULT_VOICE, speak });
  assert.equal(narration.length, 2);
  const hook = narration[0];
  assert.equal(hook.words.length, 10);
  hook.words.forEach((w, i) => {
    assert.ok(w.end > w.at);
    if (i) assert.ok(w.at >= hook.words[i - 1].end - 1e-6);
  });
  // The fake voice says word 3 ("nearly") from about 0.72 s into the first phrase; trimming removes the 50 ms lead.
  assert.ok(Math.abs(hook.words[3].at - 1.08) < 0.25, `word 4 at ${hook.words[3].at}`);
  const timed = timeToNarration(storyboard, narration);
  assert.ok(timed.scenes[0].seconds >= LEAD_SECONDS + hook.seconds + TAIL_SECONDS - 1e-6);
  assert.ok(timed.scenes[0].seconds > storyboard.scenes[0].seconds, "the hook grew to fit its line");
  assert.equal(timed.scenes[1].seconds, 2, "a scene longer than its line keeps its length");
  const timeline = compileStoryboard(timed, "social");
  assert.equal(timeline.scenes[0].words[0].text, "Your");
  assert.ok(timeline.scenes[0].words[0].at >= LEAD_SECONDS);
});

test("a captions-only storyboard has no narration", async () => {
  const silent = await narrateStoryboard({ ...storyboard, voice: { mode: "captions_only", pace: "brisk" } }, { speak });
  assert.ok(silent.every((s) => s.seconds === 0 && s.words.length === 0));
});

test("music beds are deterministic, the right length, and shaped by mood and arc", () => {
  const a = generateMusicBed({ seconds: 4, bpm: 120, mood: "urgent", energy: "high", arc: "steady" });
  const b = generateMusicBed({ seconds: 4, bpm: 120, mood: "urgent", energy: "high", arc: "steady" });
  assert.equal(a.left.length, 4 * SAMPLE_RATE);
  assert.deepEqual(a.left.slice(50_000, 50_100), b.left.slice(50_000, 50_100));
  assert.ok(Object.keys(MOODS).length === 8);
  const energy = (x, from, to) => { let s = 0; for (let i = from * SAMPLE_RATE; i < to * SAMPLE_RATE; i += 1) s += x[i] ** 2; return s; };
  const drop = generateMusicBed({ seconds: 6, bpm: 120, mood: "confident", energy: "high", arc: "drop_at_cta", ctaAt: 3 });
  assert.ok(energy(drop.left, 3.5, 4.5) < energy(drop.left, 1.5, 2.5) * 0.6, "drums and bass drop under the CTA");
  const build = generateMusicBed({ seconds: 8, bpm: 120, mood: "uplifting", energy: "high", arc: "build" });
  assert.ok(energy(build.left, 6, 7) > energy(build.left, 0.5, 1.5), "a build gets busier");
  for (const x of [a.left, a.right, drop.left]) assert.ok(x.every((v) => Math.abs(v) <= 1));
});

test("every sound effect synthesises, within range", () => {
  for (const kind of SFX_KINDS) {
    const { samples } = synthSfx(kind);
    assert.ok(samples.length > 0, kind);
    assert.ok(samples.every((v) => Number.isFinite(v) && Math.abs(v) <= 1.5), kind);
  }
  assert.ok(synthSfx("riser").offset < 0, "a riser starts before its scene");
});

test("the mix ducks the music under the voice and lands effects on their scenes", async () => {
  const narration = await narrateStoryboard(storyboard, { voice: DEFAULT_VOICE, speak });
  const timeline = compileStoryboard(timeToNarration(storyboard, narration), "social");
  const mixed = mixSoundtrack(timeline, narration);
  assert.equal(mixed.left.length, Math.ceil((timeline.totalFrames / timeline.fps) * SAMPLE_RATE));
  const noVoice = mixSoundtrack(timeline, narration.map(() => ({ samples: new Float32Array(0) })));
  // Between words the bed is louder than while a word is spoken.
  const rms = (x, t, d = 0.05) => { let s = 0; const a = Math.round(t * SAMPLE_RATE); for (let i = a; i < a + d * SAMPLE_RATE; i += 1) s += x[i] ** 2; return Math.sqrt(s / (d * SAMPLE_RATE)); };
  const musicAlone = rms(noVoice.left, 0.9);
  const voiced = mixSoundtrack(timeline, narration);
  const musicUnder = rms(voiced.left, 0.9) ;
  assert.ok(musicAlone > 0, "the bed plays");
  assert.ok(musicUnder > musicAlone, "the voice sits on top of the ducked bed");
  assert.ok(mixed.left.every((v) => Math.abs(v) <= 1));
  const wav = wavBytes(mixed.left, mixed.right);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(24), SAMPLE_RATE);
});

test("voices resolve to the library", () => {
  assert.equal(resolveVoice("bm_george", null), "bm_george");
  assert.equal(resolveVoice("", "bf_emma"), "bf_emma");
  assert.equal(resolveVoice("eleven-labs-id", "also-unknown"), DEFAULT_VOICE);
});
