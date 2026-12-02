// Contact sheets for the scene stage: a few frames from every scene, in one
// image, without encoding a video. For reviewing templates, transitions,
// captions and brand themes by eye.
//
// Usage: node preview.mjs STORYBOARD.json OUT.png [THEME.json] [social|motion] [IMAGES.json]
// CHROME_PATH may point at an installed Chrome when Playwright's own browser
// is not downloaded.

import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { compileStoryboard } from "./storyboard.mjs";
import { sceneMarkup, mountSceneStage } from "./scene-stage.mjs";

const [storyboardPath, outPath, themePath, profile = "social", imagesPath] = process.argv.slice(2);
if (!storyboardPath || !outPath) {
  throw new Error("Usage: node preview.mjs STORYBOARD.json OUT.png [THEME.json] [social|motion] [IMAGES.json]");
}
const storyboard = JSON.parse(await readFile(storyboardPath, "utf8"));
const theme = themePath ? JSON.parse(await readFile(themePath, "utf8")) : null;
const images = imagesPath ? JSON.parse(await readFile(imagesPath, "utf8")) : {};
const timeline = compileStoryboard(storyboard, profile);

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
try {
  const page = await browser.newPage({ viewport: { width: timeline.width, height: timeline.height }, deviceScaleFactor: 1 });
  await page.route("**/*", (route) => route.abort());
  await page.setContent(sceneMarkup);
  await page.evaluate(mountSceneStage, { timeline, theme, images });

  // Mid-transition, mid-scene and the settled end of every scene.
  const shots = [];
  for (const scene of timeline.scenes) {
    const frames = [
      scene.transition === "cut" ? scene.start + 2 : scene.start + Math.floor(timeline.transitionFrames / 2),
      scene.start + Math.floor(scene.frames * 0.45),
      scene.end - 2,
    ];
    for (const frame of frames) {
      await page.evaluate((f) => globalThis.seekVideoFrame(f), frame);
      const png = await page.screenshot({ type: "jpeg", quality: 80 });
      shots.push({ label: `${scene.index + 1} ${scene.template} @${(frame / timeline.fps).toFixed(1)}s`, src: `data:image/jpeg;base64,${png.toString("base64")}` });
    }
  }

  const thumbW = 300;
  const thumbH = Math.round((thumbW * timeline.height) / timeline.width);
  const sheet = await browser.newPage({ viewport: { width: thumbW * 3 + 40, height: 600 }, deviceScaleFactor: 1 });
  await sheet.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
  await sheet.setContent(`<!doctype html><html><body style="margin:0;padding:10px;background:#222;font:12px system-ui;color:#ddd">
<div id="g" style="display:grid;grid-template-columns:repeat(3,${thumbW}px);gap:10px"></div></body></html>`);
  await sheet.evaluate(({ shots, thumbW, thumbH }) => {
    const grid = document.getElementById("g");
    for (const shot of shots) {
      const fig = document.createElement("figure");
      fig.style.margin = "0";
      const img = new Image();
      img.src = shot.src;
      img.width = thumbW;
      img.height = thumbH;
      const cap = document.createElement("figcaption");
      cap.textContent = shot.label;
      fig.append(img, cap);
      grid.append(fig);
    }
  }, { shots, thumbW, thumbH });
  await sheet.waitForTimeout(200);
  await writeFile(outPath, await sheet.screenshot({ type: "png", fullPage: true }));
  console.log(`wrote ${outPath} (${shots.length} frames, ${timeline.width}x${timeline.height}, ${(timeline.totalFrames / timeline.fps).toFixed(1)}s)`);
} finally {
  await browser.close();
}
