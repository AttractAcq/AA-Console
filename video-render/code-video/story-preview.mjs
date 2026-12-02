// Contact sheet for a version 2 story: three frames per beat (mid hand-over,
// middle, settled end) in one image, without encoding a video.
//
// Usage: node story-preview.mjs STORYBOARD.json OUT.png [THEME.json] [social|motion]
// CHROME_PATH may point at an installed Chrome.

import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { compileStory } from "./story.mjs";
import { storyMarkup, mountStoryStage } from "./story-stage.mjs";

const [storyboardPath, outPath, themePath, profile = "social"] = process.argv.slice(2);
if (!storyboardPath || !outPath) throw new Error("Usage: node story-preview.mjs STORYBOARD.json OUT.png [THEME.json] [social|motion]");
const storyboard = JSON.parse(await readFile(storyboardPath, "utf8"));
const theme = themePath ? JSON.parse(await readFile(themePath, "utf8")) : null;
const timeline = compileStory(storyboard, profile);

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
try {
  const page = await browser.newPage({ viewport: { width: timeline.width, height: timeline.height }, deviceScaleFactor: 1 });
  await page.route("**/*", (route) => route.abort());
  await page.setContent(storyMarkup);
  await page.evaluate(mountStoryStage, { timeline, theme });
  const shots = [];
  for (const scene of timeline.scenes) {
    for (const at of [Math.min(scene.frames - 1, 8), Math.floor(scene.frames / 2), scene.frames - 2]) {
      await page.evaluate((f) => globalThis.seekVideoFrame(f), scene.start + at);
      shots.push((await page.screenshot({ type: "jpeg", quality: 70 })).toString("base64"));
    }
  }
  const issues = await page.evaluate(() => globalThis.stageIssues);
  const thumb = timeline.width > timeline.height ? 480 : 270;
  const sheet = await browser.newPage({ viewport: { width: thumb * 3 + 40, height: 400 }, deviceScaleFactor: 1 });
  await sheet.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(3,${thumb}px);gap:10px;padding:10px">${shots.map((s) => `<img src="data:image/jpeg;base64,${s}" style="width:${thumb}px">`).join("")}</body>`);
  await writeFile(outPath, await sheet.screenshot({ fullPage: true }));
  console.log(JSON.stringify({ out: outPath, frames: timeline.totalFrames, issues }));
} finally {
  await browser.close();
}
