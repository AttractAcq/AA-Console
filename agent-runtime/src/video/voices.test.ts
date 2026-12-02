import { describe, expect, it } from "vitest";
import { VOICE_IDS, VOICE_MENU } from "./voices.js";
// @ts-expect-error -- the worker is plain .mjs; this checks the two lists agree.
import { VOICES, DEFAULT_VOICE, resolveVoice } from "../../../video-render/code-video/voices.mjs";

describe("the voice library", () => {
  it("offers the brief agent exactly the voices the worker can speak in", () => {
    expect([...VOICE_IDS]).toEqual(VOICES.map((v: { id: string }) => v.id));
    for (const id of VOICE_IDS) expect(VOICE_MENU).toContain(`${id}:`);
  });

  it("uses the storyboard's voice, else the client's, else the house default", () => {
    expect(resolveVoice("bm_george", "af_bella")).toBe("bm_george");
    expect(resolveVoice("", "af_bella")).toBe("af_bella");
    expect(resolveVoice("", "21m00Tcm4TlvDq8ikWAM")).toBe(DEFAULT_VOICE);
    expect(resolveVoice("not-a-voice", null)).toBe(DEFAULT_VOICE);
  });
});
