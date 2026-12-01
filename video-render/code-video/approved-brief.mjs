import { compileTimeline } from "./timeline.mjs";

const supportedFormats = new Set(["single", "reel", "story"]);

/**
 * Convert an approved, already-loaded Console brief into renderer input.
 * The caller owns approval and tenant verification when loading the record.
 * Optional stills are named by shot position and must exist beside the plan.
 */
export function scenePlanFromApprovedBrief(brief, profile, stills = {}) {
  if (brief?.status !== "approved" || brief.media_type !== "video"
    || !supportedFormats.has(brief.content_format)) {
    throw new Error("Select an approved video brief for a single video, Reel or Story.");
  }
  if (typeof brief.script !== "string" || !Array.isArray(brief.frame_plan)
    || brief.frame_plan.length === 0 || brief.frame_plan.length > 120) {
    throw new Error("The approved brief needs a shot plan and an exact caption for each shot.");
  }
  const lines = brief.script.trim().split(/\r?\n/);
  if (lines.length !== brief.frame_plan.length) {
    throw new Error("The approved caption count must match the shot plan.");
  }
  const scenes = brief.frame_plan.map((entry, index) => {
    const position = index + 1;
    const line = /^SHOT (\d+):\s*(.+)$/i.exec(lines[index]);
    if (!line || Number(line[1]) !== position || !line[2].trim()) {
      throw new Error(`Expected the approved caption for shot ${position}.`);
    }
    const shot = typeof entry === "string" ? JSON.parse(entry) : entry;
    const duration = shot?.duration_sec;
    const text = line[2].trim();
    const asset = Object.hasOwn(stills, position) ? stills[position] : null;
    const scene = {
      id: `shot-${position}`,
      title: text.slice(0, 100).trim(),
      duration,
      captions: [{ text, from: 0, to: duration }],
    };
    if (asset !== null) {
      scene.asset = asset;
      scene.camera = [
        { at: 0, x: 0.5, y: 0.5, scale: 1 },
        { at: duration, x: 0.5, y: 0.5, scale: 1.1 },
      ];
    }
    return scene;
  });
  if (typeof brief.call_to_action === "string" && brief.call_to_action.trim()
    && scenes.at(-1).captions[0].text !== brief.call_to_action.trim()) {
    throw new Error("The final approved caption must match the call to action.");
  }
  const plan = { version: 1, scenes };
  compileTimeline(plan, profile);
  return plan;
}
