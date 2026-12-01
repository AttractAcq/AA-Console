// Speak one line in every library voice, for choosing a client's narrator.
//
// Usage: node audition.mjs OUT_DIR ["Line to speak"]

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resample, SAMPLE_RATE, wavBytes, normalisePeak } from "./audio.mjs";
import { loadKokoro } from "./narrate.mjs";
import { VOICES } from "./voices.mjs";

const [out, line = "Your best work is sitting on your phone. Nobody has ever seen it."] = process.argv.slice(2);
if (!out) throw new Error('Usage: node audition.mjs OUT_DIR ["Line to speak"]');
await mkdir(out, { recursive: true });
const tts = await loadKokoro();
const known = new Set(Object.keys(tts.voices));
for (const voice of VOICES) {
  if (!known.has(voice.id)) throw new Error(`Kokoro has no voice ${voice.id}.`);
  const raw = await tts.generate(line, { voice: voice.id });
  const samples = normalisePeak(resample(raw.audio, raw.sampling_rate, SAMPLE_RATE), -3);
  const file = join(out, `${voice.id}-${voice.label.toLowerCase()}.wav`);
  await writeFile(file, wavBytes(samples, samples));
  console.log(`${file}  ${voice.accent} ${voice.gender}: ${voice.note}`);
}
