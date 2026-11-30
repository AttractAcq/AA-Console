import { describe, expect, it } from "vitest";

import { platformFor, sweepSteps } from "./plan.js";

/**
 * The step graph, which is the whole of what a composer decides.
 *
 * Two properties matter most. The chain per piece has to match the daily
 * content package's exactly -- idea, then brief from that idea, then creative
 * from that brief -- because those agents already understand that shape and
 * the reconciler already drives it. And ideas have to run in sequence rather
 * than in parallel, which is also what the daily package does: each idea is
 * written knowing what the earlier ones said, so a campaign gets genuinely
 * distinct pieces instead of several models' first instinct.
 */
describe("which platform a campaign's pieces go to", () => {
  it("takes the first channel that is really a post platform", () => {
    expect(platformFor(["email", "instagram", "facebook"])).toBe("instagram");
    expect(platformFor(["LinkedIn"])).toBe("linkedin");
  });

  it("reads meta as instagram, because meta is not a post destination", () => {
    // The planner writes "meta" for Meta campaigns, which is Facebook and
    // Instagram rather than somewhere a post goes. The daily package uses
    // instagram for Meta work.
    expect(platformFor(["meta"])).toBe("instagram");
  });

  it("refuses to invent one", () => {
    // A campaign whose channels name no post platform has nowhere to publish.
    // Saying so beats composing a chain that fails after paying for every
    // idea and brief in it.
    expect(platformFor(["google_ads", "search"])).toBeNull();
    expect(platformFor([])).toBeNull();
    expect(platformFor(null)).toBeNull();
  });
});

describe("the chain a plan implies", () => {
  const base = { platform: "instagram" as const, campaignId: "camp-1" };

  it("routes a planned Google search piece to its own copy producer", () => {
    const pieces = [
      { route: "organic" as const, platform: "instagram" as const,
        media_type: "image" as const, content_format: "single" as const },
      { route: "paid" as const, platform: "google_ads" as const,
        media_type: "text" as const, content_format: "single" as const },
    ];
    const steps = sweepSteps({ ...base, organicCount: 1, paidCount: 1,
      pieces, plannedIdeaIds: ["organic-idea", "google-idea"] });
    expect(steps.at(-1)).toMatchObject({ stepKey: "piece2_create",
      agentKey: "google_search_copy", inputTable: "client_ideas",
      inputId: "google-idea", dependencies: [], inputParams: { piece_index: 2 } });
    expect(steps.filter((step) => step.stepKey.startsWith("piece2_"))).toHaveLength(1);
    expect(() => sweepSteps({ ...base, organicCount: 1, paidCount: 1, pieces }))
      .toThrow(/planned paid text idea/);
  });

  it("builds idea, brief and create for each piece", () => {
    const steps = sweepSteps({ ...base, organicCount: 2, paidCount: 0 });
    expect(steps.map((s) => s.stepKey)).toEqual([
      "piece1_idea", "piece1_brief", "piece1_create",
      "piece2_idea", "piece2_brief", "piece2_create",
    ]);
    expect(steps.map((s) => s.agentKey)).toEqual([
      "ideation", "brief", "creative_build",
      "ideation", "brief", "creative_build",
    ]);
  });

  it("chains each piece's brief and creative to its own idea", () => {
    const steps = sweepSteps({ ...base, organicCount: 1, paidCount: 0 });
    const [idea, brief, create] = steps;
    expect(idea!.dependencies).toEqual([]);
    expect(idea!.usesClientAsInput).toBe(true);
    expect(idea!.inputFromStepKey).toBeNull();
    expect(brief).toMatchObject({
      dependencies: ["piece1_idea"],
      inputTable: "client_ideas",
      inputFromStepKey: "piece1_idea",
      usesClientAsInput: false,
    });
    expect(create).toMatchObject({
      dependencies: ["piece1_brief"],
      inputTable: "client_briefs",
      inputFromStepKey: "piece1_brief",
      usesClientAsInput: false,
    });
  });

  it("runs ideas in sequence so each sees the ones before it", () => {
    const steps = sweepSteps({ ...base, organicCount: 3, paidCount: 0 });
    const ideas = steps.filter((s) => s.agentKey === "ideation");
    expect(ideas.map((s) => s.dependencies)).toEqual([
      [], ["piece1_idea"], ["piece2_idea"],
    ]);
  });

  it("carries each piece's route, so a both-campaign's halves are distinguishable", () => {
    // Migration 302 put acquisition_route on client_ideas for exactly this.
    const steps = sweepSteps({ ...base, organicCount: 2, paidCount: 1 });
    const routes = steps
      .filter((s) => s.agentKey === "ideation")
      .map((s) => s.inputParams.acquisition_route);
    expect(routes).toEqual(["organic", "organic", "paid"]);
  });

  it("names the campaign and the platform on every idea", () => {
    const steps = sweepSteps({ ...base, organicCount: 1, paidCount: 1 });
    for (const idea of steps.filter((s) => s.agentKey === "ideation")) {
      expect(idea.inputParams).toMatchObject({
        idea_count: 1,
        campaign_id: "camp-1",
        target_platform: "instagram",
        media_type: "image",
        content_format: "single",
      });
    }
  });

  it("carries a reviewed mix of routes, destinations and formats into production", () => {
    const steps = sweepSteps({ ...base, organicCount: 1, paidCount: 1, pieces: [
      { route: "organic", platform: "instagram", media_type: "video", content_format: "reel" },
      { route: "paid", platform: "facebook", media_type: "image", content_format: "carousel" },
    ] });
    expect(steps.filter((step) => step.agentKey === "ideation").map((step) => step.inputParams))
      .toEqual([
        { idea_count: 1, campaign_id: "camp-1", acquisition_route: "organic",
          target_platform: "instagram", media_type: "video", content_format: "reel" },
        { idea_count: 1, campaign_id: "camp-1", acquisition_route: "paid",
          target_platform: "facebook", media_type: "image", content_format: "carousel" },
      ]);
  });

  it("starts at exact saved planner ideas when they exist", () => {
    const steps = sweepSteps({ ...base, organicCount: 1, paidCount: 1,
      plannedIdeaIds: ["idea-1", "idea-2"] });
    expect(steps.map((step) => step.stepKey)).toEqual([
      "piece1_brief", "piece1_create", "piece2_brief", "piece2_create",
    ]);
    expect(steps[0]).toMatchObject({ inputTable: "client_ideas", inputId: "idea-1",
      inputFromStepKey: null, dependencies: [] });
    expect(steps[2]).toMatchObject({ inputTable: "client_ideas", inputId: "idea-2",
      inputFromStepKey: null, dependencies: [] });
    expect(steps[1]).toMatchObject({ inputFromStepKey: "piece1_brief",
      dependencies: ["piece1_brief"] });
    expect(() => sweepSteps({ ...base, organicCount: 2, paidCount: 0,
      plannedIdeaIds: ["idea-1"] })).toThrow(/disagree/);
  });

  it("finishes video through motion and edit before it can count as produced", () => {
    const steps = sweepSteps({ ...base, organicCount: 1, paidCount: 0,
      plannedIdeaIds: ["idea-1"], pieces: [{ route: "organic", platform: "instagram",
        media_type: "video", content_format: "reel" }] });
    expect(steps.map((step) => step.stepKey)).toEqual([
      "piece1_brief", "piece1_create", "piece1_motion", "piece1_edit",
    ]);
    expect(steps[2]).toMatchObject({ agentKey: "video_build",
      dependencies: ["piece1_brief", "piece1_create"], inputFromStepKey: "piece1_brief" });
    expect(steps[3]).toMatchObject({ agentKey: "video_edit",
      dependencies: ["piece1_motion"], inputFromStepKey: "piece1_motion" });
  });

  it("composes nothing from a plan with no pieces", () => {
    expect(sweepSteps({ ...base, organicCount: 0, paidCount: 0 })).toEqual([]);
  });

  it("gives every step a key the engine will accept", () => {
    // add_workflow_agent_step requires ^[a-z][a-z0-9_]{0,79}$ and refuses
    // anything else, so a key this composer invents has to match.
    const steps = sweepSteps({ ...base, organicCount: 4, paidCount: 4 });
    for (const step of steps) {
      expect(step.stepKey).toMatch(/^[a-z][a-z0-9_]{0,79}$/);
    }
    // And they are unique: a repeated key is an idempotency conflict.
    expect(new Set(steps.map((s) => s.stepKey)).size).toBe(steps.length);
  });

  it("sets exactly one input source per step, which the engine enforces", () => {
    // add_workflow_agent_step refuses when (input_id is not null) equals
    // (input_from_step_key is not null) -- exactly one, never both or neither.
    const steps = sweepSteps({ ...base, organicCount: 2, paidCount: 2 });
    for (const step of steps) {
      expect(step.usesClientAsInput === (step.inputFromStepKey === null)).toBe(true);
    }
  });

  it("only ever depends on a step it has already added", () => {
    // The engine refuses a dependency that does not exist yet, so the chain
    // has to be written front to back.
    const steps = sweepSteps({ ...base, organicCount: 3, paidCount: 2 });
    const seen = new Set<string>();
    for (const step of steps) {
      for (const dep of step.dependencies) expect(seen.has(dep)).toBe(true);
      seen.add(step.stepKey);
    }
  });

  it("uses its input source only from a direct dependency", () => {
    // Another of the engine's rules: input_from_step_key must be in
    // dependencies.
    const steps = sweepSteps({ ...base, organicCount: 2, paidCount: 1 });
    for (const step of steps) {
      if (step.inputFromStepKey !== null) {
        expect(step.dependencies).toContain(step.inputFromStepKey);
      }
    }
  });
});

it.each([["paid", "single"], ["paid", "reel"], ["organic", "reel"], ["organic", "story"]] as const)("routes %s %s through the local renderer", (route, content_format) => {
  const request = {
    organicCount: route === "organic" ? 1 : 0, paidCount: route === "paid" ? 1 : 0,
    platform: "instagram", campaignId: "campaign",
    pieces: [{ route, platform: "instagram", media_type: "video", content_format }],
    plannedIdeaIds: ["idea"] as string[], filedBriefs: new Map([["idea", "brief"]]),
  } as const;
  expect(sweepSteps({ ...request, localSingleVideo: true })).toEqual([{
    stepKey: "piece1_edit", agentKey: "local_video_render", dependencies: [],
    inputTable: "client_briefs", inputFromStepKey: null, inputId: "brief",
    usesClientAsInput: false, inputParams: {},
  }]);
  expect(sweepSteps(request).map((step) => step.agentKey))
    .toEqual(["creative_build", "video_build", "video_edit"]);
  const unfiled = sweepSteps({ ...request, filedBriefs: new Map(), localSingleVideo: true });
  expect(unfiled.map((step) => step.agentKey)).toEqual(["brief", "local_video_render"]);
  expect(unfiled[1]).toMatchObject({ dependencies: ["piece1_brief"], inputFromStepKey: "piece1_brief" });
});
