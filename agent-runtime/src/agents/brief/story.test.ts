import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { missingStrictObjectClosures, unsupportedStrictKeywords } from "../../tools/schema.js";
// @ts-expect-error -- the worker is plain .mjs; these tests check its real behaviour, not its types.
import { ASSETS, COMMON_ACTIONS } from "../../../../video-render/code-video/illustrations.mjs";
// @ts-expect-error -- as above.
import { compileStory } from "../../../../video-render/code-video/story.mjs";
import { COMMON_ACTIONS as TS_COMMON, ILLUSTRATIONS } from "../../video/illustrations.js";
import { STORY_SCHEMA, isStory, storyColumns, storyMarkdown, storyProblems, type StoryStoryboard } from "./story.js";

export const TRADE_STORY: StoryStoryboard = JSON.parse(readFileSync(new URL("../../../../video-render/code-video/fixtures/trade-story.storyboard.json", import.meta.url), "utf8"));
const clone = (): StoryStoryboard => JSON.parse(JSON.stringify(TRADE_STORY));
/** Beat i of a story, which the fixture always has. */
const beat = (s: StoryStoryboard, i: number): StoryStoryboard["scenes"][number] => s.scenes[i]!;
const ctx = { sourceText: "", proof: [], contentFormat: "reel" };

describe("the story contract", () => {
  it("is a strict tool schema", () => {
    expect(unsupportedStrictKeywords(STORY_SCHEMA)).toEqual([]);
    expect(missingStrictObjectClosures(STORY_SCHEMA)).toEqual([]);
  });

  it("matches the worker's illustration library exactly", () => {
    const fromWorker = Object.fromEntries(Object.entries(ASSETS as Record<string, { kind: string; actions?: object; looks?: string[]; moods?: string[]; colors?: string[] }>).map(([id, a]) => [id, {
      kind: a.kind, actions: Object.keys(a.actions ?? {}), ...(a.looks ? { looks: a.looks } : {}), ...(a.moods ? { moods: a.moods } : {}), ...(a.colors ? { colors: a.colors } : {}),
    }]));
    expect(JSON.parse(JSON.stringify(ILLUSTRATIONS))).toEqual(fromWorker);
    expect([...TS_COMMON]).toEqual(Object.keys(COMMON_ACTIONS));
  });

  it("accepts the trade story, which the worker compiles", () => {
    expect(storyProblems(TRADE_STORY, ctx)).toEqual([]);
    expect(isStory(TRADE_STORY)).toBe(true);
    expect(compileStory(TRADE_STORY, "social").scenes).toHaveLength(8);
  });

  it("refuses a beat that shares nobody with the one before, unless it is the one cut", () => {
    const s = clone();
    beat(s, 3).actors = [{ cast: "idea", place: "top", size: "s", action: "light", mood: "", label: "", flip: false }];
    beat(s, 4).actors = beat(s, 4).actors.filter((a) => a.cast !== "owner");
    expect(storyProblems(s, ctx).join("\n")).toMatch(/Beat 5 shares nobody with beat 4/);
    beat(s, 4).transition = "cut";
    expect(storyProblems(s, ctx).join("\n")).not.toMatch(/Beat 5 shares nobody/);
    beat(s, 6).transition = "cut";
    expect(storyProblems(s, ctx).join("\n")).toMatch(/cuts away 2 times/);
  });

  it("needs a hero on screen for at least half the story", () => {
    const s = clone();
    for (const i of [1, 2, 3, 4, 5]) beat(s, i).actors = beat(s, i).actors.filter((a) => a.cast !== "owner").concat({ cast: "diary", place: "right", size: "s", action: "none", mood: "", label: "", flip: false });
    beat(s, 3).actors = [{ cast: "diary", place: "right", size: "s", action: "none", mood: "", label: "", flip: false }];
    expect(storyProblems(s, ctx).join("\n")).toMatch(/No character is on screen in at least half the beats/);
  });

  it("only allows what each illustration can do, and only cast it declared", () => {
    const s = clone();
    beat(s, 1).actors[1]!.action = "fly";
    beat(s, 2).actors.push({ cast: "ghost", place: "left", size: "s", action: "none", mood: "", label: "", flip: false });
    beat(s, 3).actors[0]!.mood = "ecstatic";
    s.cast[1]!.look = "hard_hat";
    const p = storyProblems(s, ctx).join("\n");
    expect(p).toMatch(/diary \(calendar\) cannot "fly"/);
    expect(p).toMatch(/"ghost", which is not in the cast/);
    expect(p).toMatch(/owner has no mood "ecstatic"/);
    expect(p).toMatch(/house has no look "hard_hat"/);
  });

  it("refuses figures nobody gave, including in labels", () => {
    const s = clone();
    beat(s, 6).actors[2]!.label = "40 jobs booked";
    expect(storyProblems(s, ctx).join("\n")).toMatch(/figures appear nowhere in what you were given: 40/);
  });

  it("stores the same columns a storyboard does, and reads as a story", () => {
    const c = storyColumns(TRADE_STORY);
    expect(c.frame_count).toBe(8);
    expect(c.call_to_action).toBe("Book a quick call");
    expect(JSON.parse(c.frame_plan[0]!)).toMatchObject({ scene: 1, template: "story", purpose: "hook" });
    const md = storyMarkdown(TRADE_STORY);
    expect(md).toContain("**Cast:** owner (person, hard hat)");
    expect(md).toMatch(/\*\*Action:\*\* owner droop \(worried\), diary flip “No bookings”/);
  });
});
