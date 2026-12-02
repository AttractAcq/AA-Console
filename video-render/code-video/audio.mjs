// Small, dependency-free audio helpers for the soundtrack: deterministic
// noise, envelopes, resampling, energy frames and a 16-bit WAV writer.

export const SAMPLE_RATE = 48_000;

/** Deterministic pseudo-random numbers (mulberry32), so a soundtrack is reproducible. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dbToGain = (db) => 10 ** (db / 20);

/** Linear resample of mono samples to SAMPLE_RATE. */
export function resample(samples, fromRate, toRate = SAMPLE_RATE) {
  if (fromRate === toRate) return Float32Array.from(samples);
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i += 1) {
    const x = i * ratio;
    const j = Math.floor(x);
    const f = x - j;
    out[i] = (samples[j] ?? 0) * (1 - f) + (samples[j + 1] ?? samples[j] ?? 0) * f;
  }
  return out;
}

/** RMS energy in fixed frames (default 10 ms). */
export function energyFrames(samples, rate, frameSeconds = 0.01) {
  const size = Math.max(1, Math.round(rate * frameSeconds));
  const frames = new Float32Array(Math.ceil(samples.length / size));
  for (let f = 0; f < frames.length; f += 1) {
    let sum = 0;
    const end = Math.min(samples.length, (f + 1) * size);
    for (let i = f * size; i < end; i += 1) sum += samples[i] * samples[i];
    frames[f] = Math.sqrt(sum / Math.max(1, end - f * size));
  }
  return { frames, frameSeconds };
}

/** Index range of samples above a fraction of the peak energy: trims leading and trailing silence. */
export function voicedRange(samples, rate) {
  const { frames, frameSeconds } = energyFrames(samples, rate);
  const peak = frames.reduce((m, v) => Math.max(m, v), 0);
  if (!peak) return [0, 0];
  const floor = peak * 0.06;
  let first = frames.findIndex((v) => v > floor);
  let last = frames.length - 1 - [...frames].reverse().findIndex((v) => v > floor);
  first = Math.max(0, first - 2);
  last = Math.min(frames.length - 1, last + 3);
  return [Math.round(first * frameSeconds * rate), Math.min(samples.length, Math.round((last + 1) * frameSeconds * rate))];
}

/** Peak-normalise in place to the given dBFS. */
export function normalisePeak(samples, db) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  if (!peak) return samples;
  const g = dbToGain(db) / peak;
  for (let i = 0; i < samples.length; i += 1) samples[i] *= g;
  return samples;
}

/** Interleaved 16-bit PCM WAV from stereo channels. */
export function wavBytes(left, right, rate = SAMPLE_RATE) {
  const n = Math.min(left.length, right.length);
  const buffer = Buffer.alloc(44 + n * 4);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + n * 4, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buffer.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buffer.writeInt16LE(Math.round(r * 32767), 46 + i * 4);
  }
  return buffer;
}
