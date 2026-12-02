import { describe, expect, it } from "vitest";
import { HEAVY_AGENT_KEYS, laneAgentKeys } from "./dispatch.js";

describe("worker lanes", () => {
  const keys = ["brief", "sales_agent", "landing_page", "local_video_render", "page_audit"];

  it("keeps video renders out of the general lane", () => {
    expect(laneAgentKeys("general", keys)).toEqual(["brief", "sales_agent", "landing_page", "page_audit"]);
  });

  it("gives the heavy lane only the heavy agents", () => {
    expect(laneAgentKeys("heavy", keys)).toEqual(["local_video_render"]);
  });

  it("splits every registered key into exactly one lane", () => {
    const general = laneAgentKeys("general", keys);
    const heavy = laneAgentKeys("heavy", keys);
    expect([...general, ...heavy].sort()).toEqual([...keys].sort());
  });

  it("has no heavy lane when the build has no local video worker", () => {
    expect(laneAgentKeys("heavy", ["brief", "sales_agent"])).toEqual([]);
  });

  it("names the render agent as heavy", () => {
    expect(HEAVY_AGENT_KEYS).toContain("local_video_render");
  });
});
