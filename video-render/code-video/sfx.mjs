// Sound effects synthesised in code, one per storyboard cue. Short, clean and
// owned outright. Each returns mono samples at SAMPLE_RATE plus an offset in
// seconds relative to the moment it marks (a riser starts before its scene).

import { rng, SAMPLE_RATE } from "./audio.mjs";

const rate = SAMPLE_RATE;

function render(seconds, fn) {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i += 1) out[i] = fn(i / rate, i);
  return out;
}

/** Noise through a swept one-pole band, for whooshes. */
function sweptNoise(seconds, from, to, shape, seed) {
  const random = rng(seed);
  let low = 0;
  let lower = 0;
  return render(seconds, (t) => {
    const p = t / seconds;
    const cutoff = from + (to - from) * shape(p);
    const a = Math.exp((-2 * Math.PI * cutoff) / rate);
    const b = Math.exp((-2 * Math.PI * cutoff * 0.35) / rate);
    const n = random() * 2 - 1;
    low = (1 - a) * n + a * low;
    lower = (1 - b) * n + b * lower;
    return (low - lower) * 3;
  });
}

export const SFX_KINDS = ["whoosh", "swoosh_up", "pop", "click", "tick", "riser", "impact", "ding"];

export function synthSfx(kind) {
  switch (kind) {
    case "whoosh": {
      const s = sweptNoise(0.45, 300, 4200, (p) => Math.sin(Math.PI * p), 11);
      return { samples: s.map((v, i) => v * Math.sin(Math.PI * (i / s.length)) ** 1.5 * 0.9), offset: -0.12 };
    }
    case "swoosh_up": {
      const s = sweptNoise(0.5, 400, 6000, (p) => p * p, 12);
      return { samples: s.map((v, i) => { const p = i / s.length; return v * Math.min(1, p * 3) * (1 - p) ** 0.5 * 0.8; }), offset: -0.15 };
    }
    case "pop": {
      let phase = 0;
      return { samples: render(0.09, (t) => { phase += (240 + 520 * Math.exp(-t / 0.012)) / rate; return Math.sin(2 * Math.PI * phase) * Math.exp(-t / 0.025) * 0.8; }), offset: 0 };
    }
    case "click":
      return { samples: render(0.03, (t) => Math.sin(2 * Math.PI * 3200 * t) * Math.exp(-t / 0.004) * 0.6), offset: 0 };
    case "tick":
      return { samples: render(0.05, (t) => (Math.sin(2 * Math.PI * 1800 * t) + 0.4 * Math.sin(2 * Math.PI * 3600 * t)) * Math.exp(-t / 0.01) * 0.5), offset: 0 };
    case "riser": {
      const s = sweptNoise(1.1, 200, 7000, (p) => p ** 2, 13);
      let phase = 0;
      return {
        samples: s.map((v, i) => {
          const p = i / s.length;
          phase += (200 + 900 * p * p) / rate;
          return (v * 0.6 + Math.sin(2 * Math.PI * phase) * 0.25) * p ** 2 * 0.9;
        }),
        offset: -1.1,
      };
    }
    case "impact": {
      const random = rng(14);
      let phase = 0;
      return {
        samples: render(0.9, (t) => {
          phase += (42 + 60 * Math.exp(-t / 0.05)) / rate;
          return Math.sin(2 * Math.PI * phase) * Math.exp(-t / 0.35) * 0.9 + (random() * 2 - 1) * Math.exp(-t / 0.03) * 0.4;
        }),
        offset: 0,
      };
    }
    case "ding":
      return {
        samples: render(0.9, (t) => (Math.sin(2 * Math.PI * 1320 * t) + 0.5 * Math.sin(2 * Math.PI * 2640 * t) + 0.25 * Math.sin(2 * Math.PI * 3960 * t)) * Math.exp(-t / 0.25) * 0.35),
        offset: 0,
      };
    default:
      return { samples: new Float32Array(0), offset: 0 };
  }
}
