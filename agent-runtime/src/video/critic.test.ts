import { describe, expect, it } from "vitest";
import { cleanAdjustments, criticPrompt } from "./critic.js";

describe("the video critic", () => {
  it("sends every scene still as an image, with the measured layout problems", () => {
    const blocks = criticPrompt({
      storyboard: { scenes: [{ headline: "Hook" }, { headline: "CTA" }] },
      stills: [{ scene: 1, template: "kinetic_type", jpegBase64: "AAAA" }, { scene: 2, template: "logo_end_card", jpegBase64: "BBBB" }],
      issues: [{ scene: 1, kind: "shrunk", text: "Hook", scale: 0.5 }],
      round: 0,
    });
    expect(blocks.filter((b) => b.type === "image")).toHaveLength(2);
    expect(JSON.stringify(blocks[0])).toContain("scene 1: shrunk to 50%");
  });

  it("drops 'leave it' placeholders so only real changes reach the worker", () => {
    expect(cleanAdjustments({
      scenes: [{ scene: 1, seconds: 0, template: "", transition_in: "fade", sfx: "", emphasis: [] }, { scene: 2, seconds: 3.5, template: "steps", transition_in: "", sfx: "pop", emphasis: ["now"] }],
      music: { mood: "", energy: "high", bpm: 0, arc: "" },
      captions: "",
    })).toEqual({
      scenes: [{ scene: 1, transition_in: "fade" }, { scene: 2, seconds: 3.5, template: "steps", sfx: "pop", emphasis: ["now"] }],
      music: { energy: "high" },
    });
  });
});
