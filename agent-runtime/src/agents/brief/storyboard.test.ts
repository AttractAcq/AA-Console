import { describe, expect, it } from "vitest";
import { missingStrictObjectClosures, unsupportedStrictKeywords } from "../../tools/schema.js";
import type { ProofRecord } from "../proof.js";
import {
  STORYBOARD_SCHEMA,
  storyboardColumns,
  storyboardMarkdown,
  storyboardFormat,
  storyboardProblems,
  type Storyboard,
  type StoryboardScene,
} from "./storyboard.js";
// @ts-expect-error -- the worker is plain .mjs; this test checks its real behaviour, not its types.
import { scenePlanFromApprovedBrief } from "../../../../video-render/code-video/approved-brief.mjs";

const scene = (over: Partial<StoryboardScene>): StoryboardScene => ({
  purpose: "insight", voiceover: "", headline: "A headline", support: "", emphasis: [],
  template: "headline_support", items: [], stat_value: "", stat_label: "", proof_ref: "",
  visual_note: "", transition_in: "slide_left", sfx: "none", seconds: 3, ...over,
});

/** AA-0019, "Camera Roll Rescue", rewritten as a motion-graphics storyboard. */
export const CAMERA_ROLL: Storyboard = {
  version: 1,
  aspect: "9:16",
  target_seconds: 22,
  voice: { mode: "voiceover", pace: "brisk", voice_id: "" },
  music: { mood: "confident", energy: "medium", bpm: 112, arc: "drop_at_cta" },
  captions: "word_highlight",
  scenes: [
    scene({ purpose: "hook", template: "phone_screen", transition_in: "cut", sfx: "pop", seconds: 3,
      headline: "Storage almost full.", support: "Years of jobs in there.",
      voiceover: "Your phone's nearly full. Years of jobs in there.",
      items: ["Storage almost full", "Roof, Constantia", "Pool, Durbanville"],
      emphasis: ["full"], visual_note: "Phone gallery scrolls fast, then a storage warning slides down." }),
    scene({ purpose: "problem", template: "problem_list", transition_in: "whip", sfx: "whoosh", seconds: 4,
      headline: "Nobody's ever seen them.", voiceover: "Badly lit, crooked, and nobody outside the job has ever seen one.",
      items: ["Badly lit", "Crooked", "Never posted"], emphasis: ["Nobody's"] }),
    scene({ purpose: "mechanism", template: "steps", transition_in: "slide_up", sfx: "tick", seconds: 6,
      headline: "We pull both phones.", support: "Yours and your foreman's.",
      voiceover: "We pull your phone and your foreman's, and back it up to a drive that stays yours.",
      items: ["Pull both phones", "Back up to your drive", "Sort every job"] }),
    scene({ purpose: "offer", template: "checklist", transition_in: "mask_wipe", sfx: "tick", seconds: 5,
      headline: "Sorted before we shoot anything.", voiceover: "Sorted by job, by trade, before-and-after pairs, all before we shoot anything new.",
      items: ["By job", "By trade", "Before and after pairs"] }),
    scene({ purpose: "cta", template: "logo_end_card", transition_in: "zoom_through", sfx: "riser", seconds: 4,
      headline: "Grab the scope sheet on WhatsApp", voiceover: "Grab the one-page scope sheet on WhatsApp." }),
  ],
};

const ctx = { sourceText: "WhatsApp +27671434792", proof: [] as ProofRecord[], contentFormat: "reel" };
const clone = (): Storyboard => structuredClone(CAMERA_ROLL);

describe("the storyboard schema", () => {
  it("is accepted by strict tool mode", () => {
    expect(unsupportedStrictKeywords(STORYBOARD_SCHEMA)).toEqual([]);
    expect(missingStrictObjectClosures(STORYBOARD_SCHEMA)).toEqual([]);
  });
});

describe("the storyboard contract", () => {
  it("accepts a well-formed reel", () => {
    // 4,212 is a figure the writer was not given; the fixture avoids it.
    expect(storyboardProblems(CAMERA_ROLL, ctx)).toEqual([]);
  });

  it("insists on a hook first, on a cut, within 3.5 seconds", () => {
    const s = clone();
    s.scenes[0] = { ...s.scenes[0]!, purpose: "problem", transition_in: "whip", seconds: 5 };
    const p = storyboardProblems(s, ctx).join("\n");
    expect(p).toMatch(/Scene 1 must be the hook/);
    expect(p).toMatch(/arrive on a cut/);
    expect(p).toMatch(/hook runs 5s/);
  });

  it("insists on a CTA end card last, and only last", () => {
    const s = clone();
    s.scenes[1] = { ...s.scenes[1]!, template: "logo_end_card", items: [] };
    s.scenes[4] = { ...s.scenes[4]!, template: "headline_support" };
    const p = storyboardProblems(s, ctx).join("\n");
    expect(p).toMatch(/last scene must be the CTA on a logo_end_card/);
    expect(p).toMatch(/Scene 2: logo_end_card is only for the last scene/);
  });

  it("checks the voiceover fits its scene at the chosen pace", () => {
    const s = clone();
    s.scenes[2] = { ...s.scenes[2]!, seconds: 2 };
    expect(storyboardProblems(s, ctx).join("\n")).toMatch(/Scene 3's voiceover needs about .*s at a brisk pace but the scene runs 2s/);
  });

  it("refuses a voiced line in a captions-only video and a silent scene in a voiced one", () => {
    const silent = clone();
    silent.voice.mode = "captions_only";
    expect(storyboardProblems(silent, ctx).join("\n")).toMatch(/voice.mode is captions_only/);
    const voiced = clone();
    voiced.scenes[1] = { ...voiced.scenes[1]!, voiceover: "" };
    expect(storyboardProblems(voiced, ctx).join("\n")).toMatch(/Scene 2 has no voiceover line/);
  });

  it("keeps scene lengths within 20% of the target", () => {
    const s = clone();
    s.target_seconds = 40;
    expect(storyboardProblems(s, ctx).join("\n")).toMatch(/add up to 22.0s against a 40s target/);
  });

  it("refuses an invented figure and names it", () => {
    const s = clone();
    s.scenes[0] = { ...s.scenes[0]!, items: ["4,212 photos", "Roof, Constantia"] };
    expect(storyboardProblems(s, ctx).join("\n")).toMatch(/figures appear nowhere.*4212/);
  });

  it("checks template inputs", () => {
    const s = clone();
    s.scenes[2] = { ...s.scenes[2]!, template: "big_number", items: [] };
    s.scenes[3] = { ...s.scenes[3]!, template: "compare", items: ["Ours", "Theirs"] };
    const p = storyboardProblems(s, ctx).join("\n");
    expect(p).toMatch(/big_number, which needs stat_value and stat_label/);
    expect(p).toMatch(/compare: write each item as 'left \| right'/);
  });

  it("only quotes cleared proof, verbatim", () => {
    const proof = [{ id: "p1", ref_number: "PRF-0007", claim: "They sorted four years of photos in a week.",
      proof_type: "testimonial", title: null, evidence: null, avatar_relevance: null, services: null,
      strength: "strong", body: null, source: "WhatsApp", captured_on: null }] as ProofRecord[];
    const s = clone();
    s.scenes[3] = { ...s.scenes[3]!, template: "quote", items: [], headline: "They sorted four years of photos", proof_ref: "PRF-0007" };
    expect(storyboardProblems(s, { ...ctx, proof })).toEqual([]);
    s.scenes[3] = { ...s.scenes[3]!, headline: "Best agency we ever used" };
    expect(storyboardProblems(s, { ...ctx, proof }).join("\n")).toMatch(/not verbatim from PRF-0007/);
    s.scenes[3] = { ...s.scenes[3]!, proof_ref: "" };
    expect(storyboardProblems(s, ctx).join("\n")).toMatch(/no cleared proof; choose another template/);
  });

  it("refuses markup and emphasis on words that are not there", () => {
    const s = clone();
    s.scenes[1] = { ...s.scenes[1]!, headline: "Nobody's **ever** seen them.", emphasis: ["invisible"] };
    const p = storyboardProblems(s, ctx).join("\n");
    expect(p).toMatch(/HTML or markdown/);
    expect(p).toMatch(/emphasises "invisible"/);
  });

  it("holds social video to 9:16 and Stories to 30 seconds", () => {
    const s = clone();
    s.aspect = "16:9";
    s.target_seconds = 45;
    const p = storyboardProblems(s, { ...ctx, contentFormat: "story" }).join("\n");
    expect(p).toMatch(/Social video is 9:16/);
    expect(p).toMatch(/a story runs 6–30 seconds/);
  });

  it("holds a VSL to 16:9 and 20–120 seconds, with a longer hook allowed", () => {
    const s = clone();
    const vsl = { ...ctx, contentFormat: "vsl" };
    expect(storyboardProblems(s, vsl).join("\n")).toMatch(/A VSL is 16:9/);
    s.aspect = "16:9";
    s.target_seconds = 150;
    expect(storyboardProblems(s, vsl).join("\n")).toMatch(/a vsl runs 20–120 seconds/);
    s.scenes[0] = { ...s.scenes[0]!, seconds: 5 };
    expect(storyboardProblems(s, vsl).join("\n")).not.toMatch(/The hook runs/);
    expect(storyboardProblems(s, ctx).join("\n")).toMatch(/The hook runs 5s/);
  });

  it("checks a stored 16:9 storyboard as a VSL", () => {
    expect(storyboardFormat("single", "16:9")).toBe("vsl");
    expect(storyboardFormat("reel", "9:16")).toBe("reel");
    expect(storyboardFormat(null, null)).toBe("single");
  });
});

describe("what a storyboard stores", () => {
  const columns = storyboardColumns(CAMERA_ROLL);

  it("derives captions, shot plan and CTA from the scenes", () => {
    expect(columns.frame_count).toBe(5);
    expect(columns.script.split("\n")[0]).toBe("SHOT 1: Storage almost full.");
    expect(columns.call_to_action).toBe("Grab the scope sheet on WhatsApp");
    expect(JSON.parse(columns.frame_plan[2]!)).toMatchObject({ scene: 3, duration_sec: 6, template: "steps" });
  });

  // The worker renders today's caption video from these columns until the
  // scene engine lands, so a storyboard brief must be renderable as-is.
  it("is renderable by the current local worker", () => {
    const plan = scenePlanFromApprovedBrief({
      status: "approved", media_type: "video", content_format: "reel",
      script: columns.script, frame_plan: columns.frame_plan, call_to_action: columns.call_to_action,
    }, "social");
    expect(plan.scenes).toHaveLength(5);
    expect(plan.scenes.at(-1).captions[0].text).toBe(columns.call_to_action);
  });

  it("reads as a storyboard a person can approve", () => {
    const md = storyboardMarkdown(CAMERA_ROLL);
    expect(md).toMatch(/9:16 · about 22s · 5 scenes/);
    expect(md).toMatch(/### 1\. hook · phone screen · 3s/);
    expect(md).toMatch(/\*\*Voiceover:\*\* Your phone's nearly full/);
    expect(md).toMatch(/\*\*SFX:\*\* riser/);
  });
});
