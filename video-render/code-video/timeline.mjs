export const FPS = 30;
export const profiles = Object.freeze({
  social: Object.freeze({ width: 1080, height: 1920 }),
  motion: Object.freeze({ width: 1920, height: 1080 }),
});

function number(value, min, max, label) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
  return value;
}

function caption(value, max, label) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`${label} must contain 1–${max} characters.`);
  }
  return value.trim();
}

function frame(time) {
  return Math.round(time * FPS);
}

export function compileTimeline(input, profileName) {
  const profile = Object.hasOwn(profiles, profileName) && profiles[profileName];
  if (!profile) throw new Error("Choose the social or motion profile.");
  if (input?.version !== 1 || !Array.isArray(input.scenes) || !input.scenes.length || input.scenes.length > 120) {
    throw new Error("Expected a version 1 scene plan with 1–120 scenes.");
  }

  let totalFrames = 0;
  const ids = new Set();
  const scenes = input.scenes.map((scene) => {
    const id = caption(scene?.id, 80, "Scene ID");
    if (ids.has(id)) throw new Error(`Duplicate scene ID: ${id}.`);
    ids.add(id);
    const duration = number(scene.duration, 0.25, 90, `${id} duration`);
    const durationFrames = frame(duration);
    const asset = scene.asset ?? null;
    if (asset !== null && (typeof asset !== "string" || !/^[\w-][\w.-]*\.(png|jpe?g|webp)$/i.test(asset))) {
      throw new Error(`${id} must reference a local PNG, JPEG or WebP filename.`);
    }

    const captions = (scene.captions ?? []).map((item) => ({
      text: caption(item.text, 160, "Caption"),
      from: frame(number(item.from, 0, duration, "Caption start")),
      to: frame(number(item.to, 0, duration, "Caption end")),
    }));
    const highlights = (scene.highlights ?? []).map((item) => {
      const x = number(item.x, 0, 1, "Highlight x");
      const y = number(item.y, 0, 1, "Highlight y");
      return {
        label: item.label ? caption(item.label, 70, "Highlight label") : "",
        x, y, width: number(item.width, 0.01, 1 - x, "Highlight width"),
        height: number(item.height, 0.01, 1 - y, "Highlight height"),
        from: frame(number(item.from, 0, duration, "Highlight start")),
        to: frame(number(item.to, 0, duration, "Highlight end")),
      };
    });
    const camera = (scene.camera ?? []).map((item) => ({
      at: frame(number(item.at, 0, duration, "Camera time")),
      x: number(item.x, 0, 1, "Camera x"),
      y: number(item.y, 0, 1, "Camera y"),
      scale: number(item.scale, 1, 4, "Camera zoom"),
    }));
    if (camera.some((item, index) => index > 0 && item.at <= camera[index - 1].at)) {
      throw new Error(`${id} camera keyframes must be in strictly increasing frame order.`);
    }
    if ((!asset && (camera.length || highlights.length)) || [...captions, ...highlights].some((item) => item.to <= item.from)) {
      throw new Error(`${id} has an invalid timed overlay or a camera without an image.`);
    }
    const start = totalFrames;
    totalFrames += durationFrames;
    return { id, start, end: totalFrames, title: caption(scene.title, 100, "Scene title"), asset, captions, highlights, camera };
  });
  if (totalFrames > FPS * 600) throw new Error("The video must be 10 minutes or shorter.");
  return { version: 1, profile: profileName, ...profile, fps: FPS, totalFrames, scenes };
}
