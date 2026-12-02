import { spawn } from "node:child_process";
import { link, mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { scenePlanFromApprovedBrief } from "./approved-brief.mjs";
import { compileTimeline } from "./timeline.mjs";
import { markup, mountStage } from "./stage.mjs";
import { compileAny, stageFor } from "./stages.mjs";
import { inspectRender } from "./receipt.mjs";

const types = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
const maxAssetBytes = 16 * 1024 * 1024;

async function loadAssets(timeline, folder) {
  const directory = await realpath(folder);
  const assets = {};
  let totalBytes = 0;
  for (const name of new Set(timeline.scenes.map((scene) => scene.asset).filter(Boolean))) {
    const file = join(directory, name);
    if (await realpath(file) !== file) throw new Error(`Asset symlinks are unsupported: ${name}.`);
    const info = await stat(file);
    totalBytes += info.size;
    if (!info.isFile() || info.size > maxAssetBytes || totalBytes > 64 * 1024 * 1024) {
      throw new Error(`Image asset budget exceeded at ${name}.`);
    }
    const bytes = await readFile(file);
    assets[name] = `data:${types[extname(name).toLowerCase()]};base64,${bytes.toString("base64")}`;
  }
  return assets;
}

/**
 * Screenshot a seeked frame. Headless Chromium occasionally fails a capture
 * on a busy host, with "Unable to capture screenshot" or by running out of
 * time while two renders share the CPU; the frame is seeked
 * deterministically, so taking it again yields the same image.
 */
const RETRYABLE_CAPTURE = /Unable to capture screenshot|Timeout \d+ms exceeded/i;

export async function shoot(page, options, { attempts = 3, delayMs = 150, timeoutMs = 60_000 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await page.screenshot({ timeout: timeoutMs, ...options });
    } catch (error) {
      if (attempt >= attempts || !RETRYABLE_CAPTURE.test(String(error?.message))) throw error;
      await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
}

async function* capture(page, timeline) {
  for (let frame = 0; frame < timeline.totalFrames; frame++) {
    await page.evaluate((index) => globalThis.seekVideoFrame(index), frame);
    yield await shoot(page, { type: "jpeg", quality: 94 });
  }
}

async function encode(page, timeline, output, audio, signal) {
  const args = ["-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-framerate",
    String(timeline.fps), "-c:v", "mjpeg", "-i", "pipe:0"];
  if (audio) args.push("-protocol_whitelist", "file,pipe", "-i", audio, "-map", "0:v:0", "-map", "1:a:0",
    // Social platforms play at about -14 LUFS; -1 dBTP leaves room for their re-encode.
    "-af", "loudnorm=I=-14:TP=-1:LRA=11,apad",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest");
  args.push("-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", output);
  const ffmpeg = spawn(process.env.FFMPEG_PATH ?? "ffmpeg", args, { stdio: ["pipe", "ignore", "inherit"], signal });
  const done = new Promise((accept, reject) => {
    ffmpeg.once("error", reject);
    ffmpeg.once("close", (code) => code === 0 ? accept() : reject(new Error(`FFmpeg exited with code ${code}.`)));
  });
  try {
    await Promise.all([pipeline(capture(page, timeline), ffmpeg.stdin), done]);
  } catch (error) {
    ffmpeg.kill();
    await done.catch(() => {});
    throw error;
  }
}

export async function renderVideo({ plan, profile, output, audio, signal }) {
  signal?.throwIfAborted();
  const input = JSON.parse(await readFile(plan, "utf8"));
  // A storyboard renders as motion graphics on the scene stage. Anything else
  // (an older caption brief, a hand-written v1 plan) keeps the caption stage.
  let timeline;
  let stageMarkup;
  let mount;
  let mountArgs;
  if (input.storyboard) {
    timeline = compileAny(input.storyboard, profile);
    ({ markup: stageMarkup, mount } = stageFor(timeline));
    mountArgs = { timeline, theme: input.theme ?? null, images: input.images ?? {} };
  } else {
    const scenes = input.approved_brief
      ? scenePlanFromApprovedBrief(input.approved_brief, profile, input.stills)
      : input;
    timeline = compileTimeline(scenes, profile);
    stageMarkup = markup;
    mount = mountStage;
    mountArgs = { timeline, assets: await loadAssets(timeline, dirname(resolve(plan))) };
  }
  const destination = resolve(output);
  if (extname(destination) !== ".mp4") throw new Error("Output must use the .mp4 extension.");
  const temporary = await mkdtemp(join(dirname(destination), ".code-video-"));
  let browser;
  const stopBrowser = () => { void browser?.close().catch(() => {}); };
  try {
    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
    signal?.addEventListener("abort", stopBrowser, { once: true });
    signal?.throwIfAborted();
    const page = await browser.newPage({
      viewport: { width: timeline.width, height: timeline.height },
      deviceScaleFactor: 1,
      serviceWorkers: "block",
    });
    await page.route("**/*", (route) => route.abort());
    await page.setContent(stageMarkup);
    await page.evaluate(mount, mountArgs);
    const candidate = join(temporary, basename(destination));
    await encode(page, timeline, candidate, audio ? resolve(audio) : null, signal);
    const receipt = await inspectRender(candidate, timeline, Boolean(audio));
    signal?.throwIfAborted();
    await link(candidate, destination);
    return { ...timeline, receipt };
  } finally {
    signal?.removeEventListener("abort", stopBrowser);
    try {
      await browser?.close();
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [plan, profile, output, audio] = process.argv.slice(2);
  if (!plan || !profile || !output) throw new Error("Usage: node render.mjs PLAN.json social|motion OUTPUT.mp4 [MIXED_AUDIO]");
  const result = await renderVideo({ plan, profile, output, audio });
  console.log(JSON.stringify(result.receipt));
}

/**
 * Half-resolution stills of every scene, at the moment its animation has
 * settled, plus the stage's own layout problems. For the automatic critic:
 * cheap to make and to send, no encoding.
 */
export async function captureStills({ storyboard, profile, theme = null, images = {}, signal }) {
  // Stills render at full size for a story (its layout is in frame pixels)
  // and at half size for templated scenes, which lay out relative to the frame.
  const full = compileAny(storyboard, profile);
  const timeline = full.kind === "story" ? full : { ...full, width: Math.round(full.width / 2), height: Math.round(full.height / 2) };
  const { markup: stillMarkup, mount: stillMount } = stageFor(full);
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
    signal?.throwIfAborted();
    const page = await browser.newPage({ viewport: { width: timeline.width, height: timeline.height }, deviceScaleFactor: 1, serviceWorkers: "block" });
    await page.route("**/*", (route) => route.abort());
    await page.setContent(stillMarkup);
    await page.evaluate(stillMount, { timeline, theme, images });
    const issues = await page.evaluate(() => globalThis.stageIssues ?? []);
    const stills = [];
    for (const scene of timeline.scenes) {
      signal?.throwIfAborted();
      await page.evaluate((f) => globalThis.seekVideoFrame(f), scene.start + Math.floor(scene.frames * 0.75));
      const jpeg = await shoot(page, { type: "jpeg", quality: 70 });
      stills.push({ scene: scene.index + 1, template: scene.template ?? "story", jpegBase64: jpeg.toString("base64") });
    }
    return { stills, issues, seconds: full.totalFrames / full.fps };
  } finally {
    await browser?.close();
  }
}
