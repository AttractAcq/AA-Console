import { compileTimeline } from "./timeline.mjs";

const supportedFormats = new Set(["single", "reel", "story"]);

/**
 * Brief statuses that are a human approval of the brief. A brief that another
 * producer moved to in_production or complete is still approved; the job's
 * approval digest binds whichever status it was queued under.
 */
export const RENDERABLE_STATUSES = new Set(["approved", "in_production", "complete"]);

/** How long an END CARD line stays on screen, in seconds. */
export const END_CARD_SECONDS = 3;

/**
 * Convert an approved, already-loaded Console brief into renderer input.
 * The caller owns approval and tenant verification when loading the record.
 * Optional stills are named by shot position and must exist beside the plan.
 *
 * The script has one "SHOT n: caption" line per planned shot, optionally
 * followed by one "END CARD: text" line, which becomes a final end-card scene.
 */
export function scenePlanFromApprovedBrief(brief, profile, stills = {}) {
  if (!RENDERABLE_STATUSES.has(brief?.status) || brief.media_type !== "video"
    || !supportedFormats.has(brief.content_format)) {
    throw new Error("Select an approved video brief for a single video, Reel or Story.");
  }
  if (typeof brief.script !== "string" || !Array.isArray(brief.frame_plan)
    || brief.frame_plan.length === 0 || brief.frame_plan.length > 120) {
    throw new Error("The approved brief needs a shot plan and an exact caption for each shot.");
  }
  const lines = brief.script.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const endCard = /^END CARD:\s*(.+)$/i.exec(lines.at(-1) ?? "");
  const shotLines = endCard ? lines.slice(0, -1) : lines;
  if (shotLines.length !== brief.frame_plan.length) {
    throw new Error("The approved caption count must match the shot plan.");
  }
  const scenes = brief.frame_plan.map((entry, index) => {
    const position = index + 1;
    const line = /^SHOT (\d+):\s*(.+)$/i.exec(shotLines[index]);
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
  if (endCard) {
    const text = endCard[1].trim();
    scenes.push({
      id: "end-card",
      title: text.slice(0, 100).trim(),
      duration: END_CARD_SECONDS,
      captions: [{ text, from: 0, to: END_CARD_SECONDS }],
    });
  }
  if (typeof brief.call_to_action === "string" && brief.call_to_action.trim()
    && scenes.at(-1).captions[0].text !== brief.call_to_action.trim()) {
    throw new Error("The final approved caption must match the call to action.");
  }
  const plan = { version: 1, scenes };
  compileTimeline(plan, profile);
  return plan;
}
