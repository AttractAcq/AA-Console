import { describe, expect, it } from "vitest";
import { citedProofRefs, ctaLineFor, videoThemeFor } from "./local-theme.js";
import { AA_V3_IDENTITY, DENTAL_BRAND, DENTAL_IDENTITY, DENTAL_PAGE, POOLS_IDENTITY } from "../agents/landing_page/acq/fixtures.js";

describe("the theme a local video renders in", () => {
  it("uses the brand profile's colours and fonts, like the client's pages", () => {
    const theme = videoThemeFor(DENTAL_BRAND, DENTAL_PAGE.theme, DENTAL_IDENTITY);
    expect(theme.css).toMatch(/--accent:#2a7f78/);
    expect(theme.css).toMatch(/font-family:"Playfair Display"/);
    expect(theme.css).toMatch(/font-family:"DM Sans"/);
    expect(theme.businessName).toBe("Harbour Family Dental");
  });

  it("falls back to the house theme without a page or a brand", () => {
    const theme = videoThemeFor(null, null, AA_V3_IDENTITY);
    expect(theme.css).toMatch(/--accent:#6f00ff/);
    expect(theme.css).toMatch(/font-family:"Poppins"/);
  });

  it("puts only identity on file on the end card", () => {
    expect(ctaLineFor(AA_V3_IDENTITY)).toBe("WhatsApp +27671434792");
    expect(ctaLineFor({ ...DENTAL_IDENTITY })).toBe("harbourfamilydental.example");
    expect(ctaLineFor({ ...POOLS_IDENTITY, whatsapp: null, website: null })).toBe("+27 21 555 0142");
    expect(ctaLineFor({ ...AA_V3_IDENTITY, whatsapp: null, website: null, phone: null })).toBeNull();
  });

  it("collects the proof references a storyboard cites, once each", () => {
    expect(citedProofRefs({ scenes: [{ proof_ref: "PRF-1" }, { proof_ref: "" }, { proof_ref: " PRF-1 " }, { proof_ref: "PRF-2" }] }))
      .toEqual(["PRF-1", "PRF-2"]);
    expect(citedProofRefs(null)).toEqual([]);
  });
});
