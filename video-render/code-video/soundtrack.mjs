// The soundtrack: narration, music bed and sound effects mixed into one
// stereo WAV the renderer muxes under the video.
//
// The music ducks under the voice (an envelope follower on the narration
// drives its gain), sound effects land on their scenes, and the final
// loudness is set by the encoder's loudnorm pass (render.mjs) to about
// -14 LUFS with a -1 dBTP ceiling, the level social platforms play at.

import { writeFile } from "node:fs/promises";
import { dbToGain, SAMPLE_RATE, wavBytes } from "./audio.mjs";
import { generateMusicBed } from "./music.mjs";
import { synthSfx } from "./sfx.mjs";

/** Mix levels, in dB, before loudness normalisation. */
export const LEVELS = Object.freeze({ voice: -1, music: -15, musicUnderVoice: -27, sfx: -9 });

/**
 * Mix a soundtrack for a compiled timeline (storyboard.mjs) whose scenes are
 * already timed to their narration.
 * @param {object} timeline compiled storyboard timeline
 * @param {{samples:Float32Array}[]} narration per scene, at SAMPLE_RATE
 */
export function mixSoundtrack(timeline, narration, { leadSeconds = 0.15 } = {}) {
  const seconds = timeline.totalFrames / timeline.fps;
  const length = Math.ceil(seconds * SAMPLE_RATE);
  const voice = new Float32Array(length);
  timeline.scenes.forEach((scene, i) => {
    const line = narration[i]?.samples;
    if (!line?.length) return;
    const start = Math.round((scene.start / timeline.fps + leadSeconds) * SAMPLE_RATE);
    for (let n = 0; n < line.length && start + n < length; n += 1) voice[start + n] += line[n];
  });

  const cta = timeline.scenes.find((s) => s.purpose === "cta");
  const music = timeline.music
    ? generateMusicBed({
      seconds,
      bpm: timeline.music.bpm,
      mood: timeline.music.mood,
      energy: timeline.music.energy,
      arc: timeline.music.arc,
      ctaAt: cta ? cta.start / timeline.fps : null,
    })
    : null;

  // Envelope follower on the voice: fast attack, slow release.
  const attack = Math.exp(-1 / (0.01 * SAMPLE_RATE));
  const release = Math.exp(-1 / (0.3 * SAMPLE_RATE));
  const open = dbToGain(LEVELS.music);
  const ducked = dbToGain(LEVELS.musicUnderVoice);
  const voiceGain = dbToGain(LEVELS.voice);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  let env = 0;
  for (let i = 0; i < length; i += 1) {
    const level = Math.abs(voice[i]);
    env = level > env ? attack * env + (1 - attack) * level : release * env + (1 - release) * level;
    const duck = Math.min(1, env / 0.08);
    const musicGain = open + (ducked - open) * duck;
    const v = voice[i] * voiceGain;
    left[i] = v + (music ? music.left[i] * musicGain : 0);
    right[i] = v + (music ? music.right[i] * musicGain : 0);
  }

  const sfxGain = dbToGain(LEVELS.sfx);
  for (const scene of timeline.scenes) {
    if (!scene.sfx || scene.sfx === "none") continue;
    const { samples, offset } = synthSfx(scene.sfx);
    const start = Math.round((scene.start / timeline.fps + offset) * SAMPLE_RATE);
    for (let n = 0; n < samples.length; n += 1) {
      const i = start + n;
      if (i < 0 || i >= length) continue;
      left[i] += samples[n] * sfxGain;
      right[i] += samples[n] * sfxGain;
    }
  }

  // Soft limit so the encoder's loudness pass starts from clean peaks.
  for (let i = 0; i < length; i += 1) { left[i] = Math.tanh(left[i]); right[i] = Math.tanh(right[i]); }
  return { left, right, rate: SAMPLE_RATE, seconds };
}

export async function writeSoundtrack(path, mixed) {
  await writeFile(path, wavBytes(mixed.left, mixed.right, mixed.rate), { mode: 0o600 });
  return path;
}
