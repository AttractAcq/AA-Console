// Writes the video theme the runtime would hand the local worker, for the
// page-builder fixture brands, so the scene stage can be previewed without a
// database. Same code path as loadVideoRenderContext: videoThemeFor.
//
// Usage: npx tsx scripts/export-video-theme.ts <out-dir>

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
import { videoThemeFor } from "../src/video/local-theme.js";

const out = process.argv[2] ?? "video-themes";
mkdirSync(out, { recursive: true });
const themes = {
  "aa-v3": videoThemeFor(null, AA_V3_PROOF_SPRINT.theme, AA_V3_IDENTITY),
  "pools-fictional": videoThemeFor(POOLS_BRAND, POOLS_PAGE.theme, POOLS_IDENTITY),
  "dental-fictional": videoThemeFor(DENTAL_BRAND, DENTAL_PAGE.theme, DENTAL_IDENTITY),
};
for (const [name, theme] of Object.entries(themes)) {
  writeFileSync(join(out, `${name}.theme.json`), JSON.stringify(theme));
  console.log(`wrote ${join(out, `${name}.theme.json`)}`);
}
