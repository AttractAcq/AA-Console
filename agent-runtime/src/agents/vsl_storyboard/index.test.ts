import { describe, expect, it } from "vitest";
import { vslTitle } from "./index.js";

describe("the VSL's holder idea title", () => {
  it("is the request's first sentence, trimmed to fit", () => {
    expect(vslTitle("Sell the scope sheet to builders. Keep it calm.")).toBe("Sell the scope sheet to builders.");
    expect(vslTitle(`${"word ".repeat(40)}end`)).toMatch(/^.{1,88}…$/);
    expect(vslTitle("   ")).toBe("VSL");
  });
});
