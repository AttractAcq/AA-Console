import { describe, expect, it } from "vitest";
import { htmlSafetyProblem } from "../safety.js";
import type { ProofRecord } from "../../proof.js";
import type { BrandProfile } from "../../creative_build/brand.js";
import {
  AA_V3_IDENTITY,
  AA_V3_PROOF_SPRINT,
  AA_V3_SOURCE,
  DENTAL_BRAND,
  DENTAL_IDENTITY,
  DENTAL_PAGE,
  POOLS_BRAND,
  POOLS_IDENTITY,
  POOLS_PAGE,
} from "./fixtures.js";
import {
  availableCtaTargets,
  ctaHref,
  extractSpec,
  readEmbeddedSpec,
  renderPage,
  sanitizeCustomCss,
  shrinkEmbeddedFonts,
} from "./render.js";
import {
  claimedFigures,
  LAYOUTS,
  MAX_TOTAL_WORDS,
  PAGE_SPEC_SCHEMA,
  pageSpecProblems,
  SECTION_KINDS,
  type PageSpec,
} from "./spec.js";
import { contrast, DEFAULT_ACCENT, HOUSE_THEME, resolveTheme } from "./theme.js";
import { matchBrandFont, planFonts } from "./font-library.js";
import type { ProofImage } from "./proof-images.js";
import { missingStrictObjectClosures, unsupportedStrictKeywords } from "../../../tools/schema.js";

const clone = <T>(x: T): T => structuredClone(x);
const ctx = { availableTargets: availableCtaTargets(AA_V3_IDENTITY), proof: [] as ProofRecord[], imageRefs: [] as string[] };
const meta = { title: "Proof Sprint for Cape Town trades", description: "R7,500 once-off." };

// A 1x1 WebP stands in for a proof photo.
const PIXEL = "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
const photo = (ref: string): ProofImage => ({ ref, src: PIXEL, width: 1200, height: 900, describe: `photo ${ref}` });
const POOL_IMAGES = Object.fromEntries(["PRF-0101", "PRF-0102", "PRF-0103", "PRF-0104"].map((r) => [r, photo(r)]));

describe("the page spec schema", () => {
  // A strict schema the API refuses fails every run of the agent, in production.
  it("is accepted by strict tool mode", () => {
    expect(unsupportedStrictKeywords(PAGE_SPEC_SCHEMA)).toEqual([]);
    expect(missingStrictObjectClosures(PAGE_SPEC_SCHEMA)).toEqual([]);
  });

  it("offers a layout choice for every section", () => {
    for (const kind of SECTION_KINDS) expect(LAYOUTS[kind].length).toBeGreaterThanOrEqual(2);
  });
});

describe("the page contract", () => {
  it("accepts all three fixtures", () => {
    expect(pageSpecProblems(AA_V3_PROOF_SPRINT, { ...ctx, sourceText: AA_V3_SOURCE })).toEqual([]);
    expect(
      pageSpecProblems(POOLS_PAGE, { availableTargets: availableCtaTargets(POOLS_IDENTITY), proof: [], imageRefs: Object.keys(POOL_IMAGES) }),
    ).toEqual([]);
    expect(pageSpecProblems(DENTAL_PAGE, { availableTargets: availableCtaTargets(DENTAL_IDENTITY), proof: [], imageRefs: [] })).toEqual([]);
  });

  it("refuses a headline over its word limit, and says by how much", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.hero.headline = "Ten years of your best work is sitting on your phone and nobody has ever seen it";
    s.hero.highlight = "";
    expect(pageSpecProblems(s, ctx).join("\n")).toMatch(/hero\.headline is 17 words; the limit is 10/);
  });

  it("refuses a highlight that is not inside the headline", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.hero.highlight = "Something else entirely";
    expect(pageSpecProblems(s, ctx).join("\n")).toMatch(/copied exactly from inside hero\.headline/);
  });

  it("insists on hero first, final_cta last and a FAQ", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.order = ["problem", "hero", "final_cta"];
    const p = pageSpecProblems(s, ctx).join("\n");
    expect(p).toMatch(/start with hero/);
    expect(p).toMatch(/include faq/);
  });

  it("refuses a CTA target that is not on file", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.cta.target = "phone";
    expect(pageSpecProblems(s, ctx).join("\n")).toMatch(/cta\.target is "phone", which is not on file/);
  });

  it("refuses a page over the total word budget", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
    s.faq.items = Array.from({ length: 10 }, (_, i) => ({ question: `Question ${i}?`, answer: words(70) }));
    s.about.paragraphs = [words(60), words(60), words(60)];
    expect(pageSpecProblems(s, ctx).join("\n")).toMatch(new RegExp(`limit is ${MAX_TOTAL_WORDS}`));
  });

  it("refuses HTML in a field", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.problem.punchline = "It's a <strong>reach</strong> problem.";
    expect(pageSpecProblems(s, ctx).join("\n")).toMatch(/contains HTML/);
  });

  it("ignores fields of sections left out of the order", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.order = ["hero", "faq", "final_cta"];
    s.offer.cards = [];
    expect(pageSpecProblems(s, ctx)).toEqual([]);
  });

  it("refuses a headings-only face for body text", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.theme = { ...s.theme, body_font: "bebas_neue" };
    expect(pageSpecProblems(s, ctx).join("\n")).toMatch(/headings-only face/);
  });
});

describe("figures the agent was not given are refused", () => {
  it("reads prices, counts, percentages and grouped thousands as figures", () => {
    expect(claimedFigures("R7,500 once-off, 120+ builds, 4.9 rating, 97% retention, R12 500")).toEqual([
      "7500",
      "120",
      "4.9",
      "97",
      "12500",
    ]);
    // A bare single digit is a count, not a claim.
    expect(claimedFigures("3 steps and 2 crews")).toEqual([]);
  });

  it("accepts a page whose figures all come from the source", () => {
    expect(pageSpecProblems(AA_V3_PROOF_SPRINT, { ...ctx, sourceText: AA_V3_SOURCE })).toEqual([]);
  });

  it("rejects an invented figure and names it", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.hero.trust_line = "Trusted by 250+ Cape Town trades.";
    expect(pageSpecProblems(s, { ...ctx, sourceText: AA_V3_SOURCE }).join("\n")).toMatch(/figures appear nowhere.*250/);
  });
});

describe("proof photos", () => {
  const poolCtx = { availableTargets: availableCtaTargets(POOLS_IDENTITY), proof: [], imageRefs: Object.keys(POOL_IMAGES) };

  it("refuses a photo that is not a cleared proof image", () => {
    const s = clone(POOLS_PAGE);
    s.proof_gallery.items[0]!.proof_ref = "PRF-9999";
    expect(pageSpecProblems(s, poolCtx).join("\n")).toMatch(/PRF-9999.*not a cleared proof photo/);
  });

  it("refuses a photo hero when there are no photos", () => {
    expect(pageSpecProblems(POOLS_PAGE, { ...poolCtx, imageRefs: [] }).join("\n")).toMatch(/hero\.proof_ref.*There are none/);
  });

  it("needs before/after photos in pairs", () => {
    const s = clone(POOLS_PAGE);
    s.proof_gallery.items.pop();
    expect(pageSpecProblems(s, poolCtx).join("\n")).toMatch(/in pairs/);
  });

  it("embeds the photos and labels the pairs", () => {
    const html = renderPage(POOLS_PAGE, { identity: POOLS_IDENTITY, brand: POOLS_BRAND, meta, images: POOL_IMAGES });
    expect(html.split(PIXEL).length - 1).toBe(5); // hero + four in the gallery
    expect(html).toContain('<span class="tag">Before</span>');
    expect(html).toContain('<span class="tag after">After</span>');
  });
});

describe("testimonials are cleared proof, verbatim, or nothing", () => {
  const proof: ProofRecord[] = [
    {
      id: "p1",
      ref_number: "PRF-0001",
      proof_type: "testimonial",
      title: null,
      claim: "They had the page live before the rain started. Best money I spent this year.",
      evidence: null,
      avatar_relevance: null,
      services: null,
      strength: "strong",
      body: null,
      source: "WhatsApp",
      captured_on: null,
    },
  ];
  const withQuote = (quote: string, ref = "PRF-0001") => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.order = ["hero", "testimonials", "faq", "final_cta"];
    s.testimonials = { layout: "grid", headline: "What clients say", items: [{ quote, name: "Sipho", detail: "Roofing", proof_ref: ref }] };
    return s;
  };

  it("accepts an exact quote from a cleared record", () => {
    expect(pageSpecProblems(withQuote("They had the page live before the rain started."), { ...ctx, proof })).toEqual([]);
  });

  it("refuses a paraphrase", () => {
    expect(pageSpecProblems(withQuote("They got the page live fast. Best money I ever spent."), { ...ctx, proof }).join("\n")).toMatch(
      /not a verbatim quote/,
    );
  });

  it("refuses a reference that is not cleared", () => {
    expect(pageSpecProblems(withQuote("Anything", "PRF-9999"), { ...ctx, proof }).join("\n")).toMatch(/not cleared proof/);
  });
});

describe("the brand decides the skin", () => {
  it("forces brand colours and library fonts over the agent's choices", () => {
    const t = resolveTheme({ ...HOUSE_THEME, heading_font: "inter", body_font: "inter" }, DENTAL_BRAND);
    expect(t.palette.accent).toBe("#2a7f78");
    expect(t.palette.bg).toBe("#fbf7f2");
    expect(t.palette.ink).toBe("#23302e");
    expect(t.spec.heading_font).toBe("playfair_display");
    expect(t.spec.body_font).toBe("dm_sans");
    expect(t.notes.join(" ")).toMatch(/Playfair Display from the brand profile/);
  });

  it("uses the house accent when the client has none", () => {
    expect(resolveTheme(HOUSE_THEME, null).palette.accent).toBe(DEFAULT_ACCENT.toLowerCase());
  });

  it("keeps text readable whatever the brand colours", () => {
    // A pale yellow accent cannot be text on white: highlights become a marker stripe.
    const t = resolveTheme({ ...HOUSE_THEME, surface: "light" }, { ...POOLS_BRAND, colour_accent: "#ffe066" });
    expect(t.palette.markerHighlight).toBe(true);
    expect(contrast(t.palette.accentText, t.palette.bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(t.palette.onAccent, t.palette.accent)).toBeGreaterThanOrEqual(4.5);
    // A faint brand text colour is replaced, and the operator is told.
    const faint = resolveTheme(HOUSE_THEME, { ...DENTAL_BRAND, colour_text: "#c9c9c9" });
    expect(faint.palette.ink).not.toBe("#c9c9c9");
    expect(faint.notes.join(" ")).toMatch(/too faint/);
  });

  it("goes dark when the brand background is dark", () => {
    const t = resolveTheme(HOUSE_THEME, { ...DENTAL_BRAND, colour_background: "#101418", colour_text: "#f1f1f1" });
    expect(t.palette.dark).toBe(true);
    expect(contrast(t.palette.ink, t.palette.bg)).toBeGreaterThanOrEqual(7);
  });

  it("matches brand font names, stacks and common aliases", () => {
    expect(matchBrandFont("Archivo, Arial, sans-serif")).toBe("archivo");
    expect(matchBrandFont("'Playfair Display'")).toBe("playfair_display");
    expect(matchBrandFont("Helvetica Neue")).toBe("inter");
    expect(matchBrandFont("Comic Sans")).toBeNull();
  });

  it("embeds only the faces a page uses", () => {
    const plan = planFonts("bebas_neue", "barlow");
    expect(plan.faces).toMatch(/font-family:"Bebas Neue"/);
    expect(plan.faces).toMatch(/font-family:"Barlow"/);
    expect(plan.faces).not.toMatch(/Poppins|Inter/);
  });

  it("renders three brands as three different looks", () => {
    const aa = renderPage(AA_V3_PROOF_SPRINT, { identity: AA_V3_IDENTITY, brand: null, meta });
    const pools = renderPage(POOLS_PAGE, { identity: POOLS_IDENTITY, brand: POOLS_BRAND, meta, images: POOL_IMAGES });
    const dental = renderPage(DENTAL_PAGE, { identity: DENTAL_IDENTITY, brand: DENTAL_BRAND, meta });
    expect(aa).toMatch(/--radius:12px/);
    expect(pools).toMatch(/--radius:0px/);
    expect(pools).toMatch(/class="btn-offset btn-upper head-upper border-bold/);
    expect(dental).toMatch(/class="btn-pill btn-sentence head-sentence border-none eyebrow-pill/);
    expect(dental).toMatch(/--accent:#2a7f78/);
  });

  it("applies the client's own CSS last, with nothing that can fetch or escape", () => {
    expect(sanitizeCustomCss('.x{color:red}</style><script>x</script>@import "y.css";.y{background:url(https://e.vil/a.png)}')).toBe(
      ".x{color:red}x.y{background:none}",
    );
    const html = renderPage(AA_V3_PROOF_SPRINT, { identity: AA_V3_IDENTITY, brand: null, meta, customCss: ".btn{letter-spacing:.2em}" });
    expect(html).toMatch(/client stylesheet \*\/\n\.btn\{letter-spacing:\.2em\}<\/style>/);
  });
});

describe("every layout renders", () => {
  const fixtures: [PageSpec, Parameters<typeof renderPage>[1]][] = [
    [AA_V3_PROOF_SPRINT, { identity: AA_V3_IDENTITY, brand: null, meta }],
    [POOLS_PAGE, { identity: POOLS_IDENTITY, brand: POOLS_BRAND, meta, images: POOL_IMAGES }],
    [DENTAL_PAGE, { identity: DENTAL_IDENTITY, brand: DENTAL_BRAND, meta }],
  ];

  for (const kind of SECTION_KINDS) {
    for (const layout of LAYOUTS[kind]) {
      it(`${kind}: ${layout}`, () => {
        // Use whichever fixture fills this section, so the layout has content.
        const [base, rctx] = fixtures.find(([s]) => s.order.includes(kind)) ?? fixtures[0]!;
        const s = clone(base);
        if (!s.order.includes(kind)) s.order.splice(s.order.length - 1, 0, kind);
        (s[kind] as { layout: string }).layout = layout;
        const html = renderPage(s, rctx);
        expect(htmlSafetyProblem(html)).toBeNull();
        expect(html).not.toMatch(/undefined|\[object Object\]|NaN/);
      });
    }
  }
});

describe("the rendered page", () => {
  const html = renderPage(AA_V3_PROOF_SPRINT, { identity: AA_V3_IDENTITY, brand: null, meta });

  it("passes the published-page safety rules", () => {
    expect(htmlSafetyProblem(html)).toBeNull();
  });

  it("has exactly one h1, carrying the highlighted phrase", () => {
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toMatch(/<h1>Your best work is on your phone\. <span class="hl">Nobody&#39;s seen it\.<\/span><\/h1>/);
  });

  it("points every button at the WhatsApp number on file", () => {
    const buttons = html.match(/<a class="btn" href="([^"]+)">/g) ?? [];
    // hero, after the offer, after the guarantee, and the close
    expect(buttons).toHaveLength(4);
    for (const b of buttons) expect(b).toContain('href="https://wa.me/27671434792"');
  });

  it("never shows operator gaps to a visitor", () => {
    expect(html).not.toMatch(/>Gaps</);
  });

  it("escapes model text, so a field cannot carry markup", () => {
    const s = clone(AA_V3_PROOF_SPRINT);
    s.hero.subheadline = 'Fine "quotes" & <b>tags</b>';
    const out = renderPage(s, { identity: AA_V3_IDENTITY, brand: null, meta });
    expect(out).toContain("Fine &quot;quotes&quot; &amp; &lt;b&gt;tags&lt;/b&gt;");
  });

  it("carries its spec, so the reviser can edit words and re-render", () => {
    expect(extractSpec(html)).toEqual(AA_V3_PROOF_SPRINT);
  });

  // "Add lead form", "Edit page" and an uploaded file all change the HTML
  // without a spec. Re-rendering from the old spec would erase that work.
  it("drops its spec once the HTML is changed by anything else, but keeps its theme readable", () => {
    const withForm = html.replace("</main>", "<!-- aa-page-capture-form --><form></form></main>");
    expect(extractSpec(withForm)).toBeNull();
    expect(readEmbeddedSpec(withForm)?.theme).toEqual(AA_V3_PROOF_SPRINT.theme);
  });

  it("round-trips embedded fonts and photos through the shrinker", () => {
    const page = `<style>@font-face{src:url(data:font/woff2;base64,QUJDREVGRw==) format("woff2")}</style><img src="${PIXEL}"><p>hi</p>`;
    const { html: small, restore } = shrinkEmbeddedFonts(page);
    expect(small).not.toContain("QUJDREVGRw==");
    expect(small).not.toContain(PIXEL);
    expect(restore(small.replace("hi", "hello"))).toBe(page.replace("hi", "hello"));
  });

  it("does not render sections left out of the order", () => {
    expect(html).not.toContain('class="card review');
  });
});

describe("destinations", () => {
  it("builds destinations from identity only", () => {
    expect(ctaHref("whatsapp", AA_V3_IDENTITY)).toBe("https://wa.me/27671434792");
    expect(ctaHref("phone", AA_V3_IDENTITY)).toBeNull();
    expect(ctaHref("phone", POOLS_IDENTITY)).toBe("tel:+27215550142");
    expect(ctaHref("website", { ...AA_V3_IDENTITY, website: "attractacq.com" })).toBe("https://attractacq.com");
    expect(ctaHref("website", { ...AA_V3_IDENTITY, website: "javascript:alert(1)" })).toBeNull();
  });

  it("does not let an unused brand field leak into the page", () => {
    const brand = { ...POOLS_BRAND, never_do: "<script>" } as BrandProfile;
    const out = renderPage(POOLS_PAGE, { identity: POOLS_IDENTITY, brand, meta, images: POOL_IMAGES });
    expect(out).not.toContain("<script>");
  });
});
