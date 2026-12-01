// Renders the page fixtures through the house template, so the design can be
// looked at without running an agent. Proof photos are synthetic placeholders
// (labelled gradients), generated here — they are not real client proof.
//
// Usage: npx tsx scripts/render-page-preview.ts [out-dir]

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import {
  AA_V3_IDENTITY,
  AA_V3_PROOF_SPRINT,
  DENTAL_BRAND,
  DENTAL_IDENTITY,
  DENTAL_PAGE,
  POOLS_BRAND,
  POOLS_IDENTITY,
  POOLS_PAGE,
} from "../src/agents/landing_page/acq/fixtures.js";
import { renderPage } from "../src/agents/landing_page/acq/render.js";
import { toPageImage, type ProofImage } from "../src/agents/landing_page/acq/proof-images.js";

const out = process.argv[2] ?? "page-previews";
mkdirSync(out, { recursive: true });

async function placeholder(ref: string, label: string, from: string, to: string): Promise<ProofImage> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="1200" height="900" fill="url(#g)"/><text x="600" y="470" font-family="Arial" font-size="56" fill="#fff" text-anchor="middle" opacity=".85">${label}</text></svg>`;
  const image = await toPageImage(await sharp(Buffer.from(svg)).png().toBuffer());
  return { ref, ...image, describe: label };
}

const poolImages = Object.fromEntries(
  await Promise.all([
    placeholder("PRF-0101", "AFTER · placeholder photo", "#1fa2d6", "#0b3d5c"),
    placeholder("PRF-0102", "BEFORE · placeholder photo", "#6f7d5a", "#3b4232"),
    placeholder("PRF-0103", "AFTER · placeholder photo", "#38bdf8", "#075985"),
    placeholder("PRF-0104", "BEFORE · placeholder photo", "#8a8f7a", "#4a4d40"),
  ]).then((xs) => xs.map((x) => [x.ref, x])),
);

const pages = [
  { file: "aa-v3-proof-sprint.html", html: renderPage(AA_V3_PROOF_SPRINT, { identity: AA_V3_IDENTITY, brand: null, meta: { title: "Proof Sprint | Attract Acquisition", description: "", lang: "en-ZA" } }) },
  { file: "pools-fictional.html", html: renderPage(POOLS_PAGE, { identity: POOLS_IDENTITY, brand: POOLS_BRAND, images: poolImages, meta: { title: "Blue Line Pools (fictional)", description: "", lang: "en-ZA" } }) },
  { file: "dental-fictional.html", html: renderPage(DENTAL_PAGE, { identity: DENTAL_IDENTITY, brand: DENTAL_BRAND, meta: { title: "Harbour Family Dental (fictional)", description: "", lang: "en-ZA" } }) },
];
for (const p of pages) {
  writeFileSync(join(out, p.file), p.html);
  console.log(`wrote ${join(out, p.file)} (${Math.round(p.html.length / 1024)} KB)`);
}
