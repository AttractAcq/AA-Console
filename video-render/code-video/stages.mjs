// One place that knows which stage renders which storyboard.
//
// Version 1 storyboards are sequences of templated scenes (scene-stage.mjs).
// Version 2 storyboards are stories told by a cast of illustrated actors in
// one continuous world (story-stage.mjs). Both compile to a timeline with the
// same scenes, frames and words, so narration, sound and filing are shared.

import { compileStoryboard } from "./storyboard.mjs";
import { compileStory } from "./story.mjs";
import { sceneMarkup, mountSceneStage } from "./scene-stage.mjs";
import { storyMarkup, mountStoryStage } from "./story-stage.mjs";

export function compileAny(storyboard, profile) {
  return storyboard?.version === 2 ? compileStory(storyboard, profile) : compileStoryboard(storyboard, profile);
}

/** The page and the mount function for a compiled timeline. */
export function stageFor(timeline) {
  return timeline.kind === "story"
    ? { markup: storyMarkup, mount: mountStoryStage }
    : { markup: sceneMarkup, mount: mountSceneStage };
}
