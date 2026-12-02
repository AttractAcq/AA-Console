import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ASSETS, actionsFor, assetMenu, buildActor } from "./illustrations.mjs";
import { compileStory, place, storyLayout } from "./story.mjs";
import { compileAny, stageFor } from "./stages.mjs";

const fixture = JSON.parse(await readFile(new URL("./fixtures/trade-story.storyboard.json", import.meta.url), "utf8"));
const clone = () => JSON.parse(JSON.stringify(fixture));

test("every illustration builds, and every track names a part it draws", () => {
  for (const id of Object.keys(ASSETS)) {
    const actor = buildActor({ id: "x", asset: id });
    assert.ok(actor.svg.length > 40, id);
    const parts = new Set([...actor.svg.matchAll(/data-p="([a-z0-9]+)"/gi)].map((m) => m[1]));
    for (const [name, action] of Object.entries(actor.actions)) {
      assert.ok(action.dur > 0, `${id}.${name}`);
      for (const t of action.tracks) {
        assert.ok(t.p === "" || parts.has(t.p), `${id}.${name} moves missing part ${t.p}`);
        assert.ok(["r", "tx", "ty", "s", "sx", "sy", "o", "draw"].includes(t.prop), `${id}.${name} ${t.prop}`);
        assert.ok(t.k.length >= 2 && t.k.every(([p, v], i) => p >= 0 && p <= 1 && Number.isFinite(v) && (i === 0 || p >= t.k[i - 1][0])), `${id}.${name} keys`);
      }
    }
    assert.ok(actionsFor(id).includes("bounce"));
  }
  assert.match(assetMenu(), /^person \(character\): wave, point/m);
});

test("a story compiles into one world where carried actors glide from where they were", () => {
  const t = compileStory(fixture, "social");
  assert.equal(t.kind, "story");
  assert.deepEqual([t.width, t.height, t.fps], [1080, 1920, 30]);
  assert.equal(t.scenes.length, 8);
  const [hook, problem] = t.scenes;
  assert.equal(hook.actors.find((a) => a.id === "owner").enter, "right");
  const owner = problem.actors.find((a) => a.id === "owner");
  assert.ok(owner.from, "the owner carries over");
  assert.equal(owner.from.x, hook.actors.find((a) => a.id === "owner").x);
  assert.ok(owner.x < owner.from.x, "and walks left");
  assert.deepEqual(problem.exits.map((x) => x.id), ["job"]);
  assert.equal(stageFor(t).mount.name, "mountStoryStage");
});

test("a finished action stays finished while the actor stays on", () => {
  const story = clone();
  story.cast.push({ id: "safe", asset: "vault" });
  story.scenes[0].actors.push({ cast: "safe", place: "left", size: "s", action: "open" });
  story.scenes[1].actors.push({ cast: "safe", place: "left", size: "s", action: "none" });
  const t = compileStory(story, "social");
  assert.equal(t.scenes[1].actors.find((a) => a.id === "safe").hold, "open");
  assert.equal(t.scenes[2].exits.find((x) => x.id === "safe").hold, "open");
});

test("a cut starts fresh: nothing glides in and nothing is left behind", () => {
  const story = clone();
  story.scenes[1].transition = "cut";
  const t = compileStory(story, "social");
  assert.equal(t.scenes[1].actors.find((a) => a.id === "owner").from, null);
  assert.deepEqual(t.scenes[1].exits, []);
});

test("refuses a story that uses an actor it never cast, or casts one twice", () => {
  const story = clone();
  story.scenes[2].actors.push({ cast: "ghost", place: "left", size: "s", action: "none" });
  assert.throws(() => compileStory(story, "social"), /"ghost", which is not in the cast/);
  const twice = clone();
  twice.cast.push({ id: "owner", asset: "dog" });
  assert.throws(() => compileStory(twice, "social"), /used twice/);
});

test("places actors inside the stage, standing on the ground or floating", () => {
  for (const [w, h] of [[1080, 1920], [1920, 1080]]) {
    const { area } = storyLayout(w, h);
    for (const slot of ["far_left", "center", "far_right", "top"]) {
      for (const size of ["s", "m", "l"]) {
        const p = place(ASSETS.house, slot, size, area);
        assert.ok(p.y >= area.y0 - 1 && p.y <= area.y1 + 1, `${w}x${h} ${slot} ${size}`);
        const half = (ASSETS.house.w * p.scale) / 2;
        assert.ok(p.x - half >= area.x0 - 1 && p.x + half <= area.x1 + 1, `${w}x${h} ${slot} ${size} fits`);
        assert.ok(ASSETS.house.w * p.scale <= (area.x1 - area.x0) * 0.95);
      }
    }
  }
  assert.equal(compileAny(fixture, "motion").width, 1920);
});
