// The page builder's output contract: sections, not HTML.
//
// The builder used to return a whole HTML document and was told, in prose, to
// "use distinctive brand-led typography". Every run designed a new page from
// scratch, and the result drifted toward whatever the model found interesting
// that day — an animated SVG, a brutalist grid, a 2,500-word sales letter.
//
// Now the structure is the direct-response discipline acquisition.com uses —
// one action, short blocks, proof over prose, detail pushed to the FAQ — and
// the model works inside it:
//
//   - it picks which SECTIONS the page needs, from a library broad enough for
//     any business (a trade, a clinic, a SaaS, a restaurant, a law firm);
//   - it picks a LAYOUT for each section from that section's variants;
//   - it picks a THEME from closed lists, under the brand profile's own
//     colours and typefaces, which are forced (theme.ts);
//   - it writes the words, inside budgets enforced here.
//
// The template (render.ts) owns every pixel. A limit the model is merely asked
// to respect is not a limit, so every budget below is checked in code.

import type { ProofRecord } from "../../proof.js";
import { THEME_SCHEMA, themeProblems, type ThemeSpec } from "./theme.js";

export const SECTION_KINDS = [
  "hero",
  "fact_strip",
  "problem",
  "audience",
  "offer",
  "services",
  "included",
  "proof_gallery",
  "process",
  "comparison",
  "pricing",
  "guarantee",
  "objection",
  "testimonials",
  "about",
  "cta_band",
  "contact",
  "faq",
  "final_cta",
] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

/** Each section's layout variants. The first is its default. */
export const LAYOUTS = {
  hero: ["center", "split", "statement", "photo"],
  fact_strip: ["band", "tiles"],
  problem: ["split", "cards", "centered"],
  audience: ["columns", "stacked"],
  offer: ["cards", "rows", "list"],
  services: ["grid", "list", "tiles"],
  included: ["checklist", "receipt", "pills"],
  proof_gallery: ["grid", "before_after", "feature"],
  process: ["cards", "timeline", "columns"],
  comparison: ["table", "cards"],
  pricing: ["cards", "single"],
  guarantee: ["cards", "seal", "split"],
  objection: ["quote", "split"],
  testimonials: ["grid", "featured", "wall"],
  about: ["split", "letter", "card"],
  cta_band: ["accent", "dark"],
  contact: ["cards", "split"],
  faq: ["accordion", "columns"],
  final_cta: ["dark", "card", "accent"],
} as const satisfies Record<SectionKind, readonly string[]>;

type Layout<K extends SectionKind> = (typeof LAYOUTS)[K][number];

export const CTA_TARGETS = ["whatsapp", "phone", "website"] as const;
export type CtaTarget = (typeof CTA_TARGETS)[number];

export interface TitledText {
  title: string;
  body: string;
}

export interface PageSpec {
  order: SectionKind[];
  theme: ThemeSpec;
  cta: { label: string; target: CtaTarget };
  hero: {
    layout: Layout<"hero">;
    pill: string;
    headline: string;
    highlight: string;
    subheadline: string;
    micro: string;
    trust_line: string;
    proof_ref: string;
    visual: { label: string; title: string; price: string; points: string[] };
  };
  fact_strip: { layout: Layout<"fact_strip">; items: string[] };
  problem: { layout: Layout<"problem">; eyebrow: string; headline: string; symptoms: string[]; punchline: string };
  audience: {
    layout: Layout<"audience">;
    eyebrow: string;
    headline: string;
    for_label: string;
    for_items: string[];
    not_label: string;
    not_items: string[];
  };
  offer: { layout: Layout<"offer">; eyebrow: string; headline: string; intro: string; cards: TitledText[] };
  services: { layout: Layout<"services">; eyebrow: string; headline: string; intro: string; items: TitledText[] };
  included: { layout: Layout<"included">; eyebrow: string; headline: string; items: string[] };
  proof_gallery: {
    layout: Layout<"proof_gallery">;
    eyebrow: string;
    headline: string;
    intro: string;
    items: { proof_ref: string; caption: string }[];
  };
  process: { layout: Layout<"process">; eyebrow: string; headline: string; intro: string; steps: TitledText[] };
  comparison: {
    layout: Layout<"comparison">;
    eyebrow: string;
    headline: string;
    us_label: string;
    them_label: string;
    rows: { point: string; us: string; them: string }[];
  };
  pricing: {
    layout: Layout<"pricing">;
    eyebrow: string;
    headline: string;
    intro: string;
    plans: { name: string; price: string; cadence: string; points: string[]; featured: boolean }[];
  };
  guarantee: {
    layout: Layout<"guarantee">;
    eyebrow: string;
    headline: string;
    intro: string;
    cards: TitledText[];
    fine_print: string[];
  };
  objection: { layout: Layout<"objection">; quote: string; headline: string; body: string };
  testimonials: {
    layout: Layout<"testimonials">;
    headline: string;
    items: { quote: string; name: string; detail: string; proof_ref: string }[];
  };
  about: {
    layout: Layout<"about">;
    eyebrow: string;
    headline: string;
    paragraphs: string[];
    facts: string[];
    signoff: string;
  };
  cta_band: { layout: Layout<"cta_band">; headline: string; line: string };
  contact: { layout: Layout<"contact">; eyebrow: string; headline: string; body: string };
  faq: { layout: Layout<"faq">; headline: string; items: { question: string; answer: string }[] };
  final_cta: { layout: Layout<"final_cta">; headline: string; lines: string[]; micro: string };
  footer: { disclaimer: string };
}

// ---------------------------------------------------------------------------
// The strict tool schema. Every property is required and every object closed;
// "not used" is an empty string or empty array. Counts and lengths are not
// expressible under strict mode, so they live in pageSpecProblems below.
// ---------------------------------------------------------------------------

const str = (description: string) => ({ type: "string", description });
const strList = (description: string) => ({ type: "array", items: { type: "string" }, description });
const obj = (properties: Record<string, unknown>, description?: string) => ({
  type: "object",
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const titled = (description: string) => ({
  type: "array",
  description,
  items: obj({ title: str("Short bold title."), body: str("One or two plain sentences.") }),
});
const layout = (kind: SectionKind, description: string) => ({
  type: "string",
  enum: [...LAYOUTS[kind]],
  description,
});
const eyebrow = () => str("Small uppercase label above the headline, at most 4 words, or empty.");

export const PAGE_SPEC_SCHEMA = obj({
  order: {
    type: "array",
    items: { type: "string", enum: [...SECTION_KINDS] },
    description:
      "The sections this page uses, top to bottom, each at most once. Must start with hero and end with final_cta, and include faq. A section left out is not rendered, whatever its fields contain — fill unused sections with empty strings and arrays.",
  },
  theme: THEME_SCHEMA,
  cta: obj(
    {
      label: str("The primary button text, 2–6 words, an action. Repeated by the template; never write a second, competing action."),
      target: {
        type: "string",
        enum: [...CTA_TARGETS],
        description: "Where the button goes. Only choose a target that is on file in IDENTITY.",
      },
    },
    "The one primary action.",
  ),
  hero: obj({
    layout: layout("hero", "center: stacked and centred with the offer card (acquisition.com). split: words left, offer card right. statement: a huge headline with no visual, points shown as chips. photo: words left, a cleared proof photo right (needs proof_ref)."),
    pill: str("Tiny label above the headline, 2–5 words. Who it is for, or what it is."),
    headline: str("5–10 words. The outcome the reader wants, not who the business is."),
    highlight: str("2–5 words copied exactly from inside the headline; set in the accent on its own line. Empty for none."),
    subheadline: str("One sentence, at most 28 words."),
    micro: str("Reassurance under the button, at most 16 words."),
    trust_line: str("One line of credibility, at most 14 words, from facts you were given. Empty if there is nothing true to say."),
    proof_ref: str("For the photo layout: the reference of a cleared proof photo. Empty otherwise."),
    visual: obj(
      {
        label: str("Tiny label on the offer card, 1–3 words."),
        title: str("The offer's name, at most 6 words."),
        price: str("The price exactly as approved, or empty."),
        points: strList("2–4 short points, at most 7 words each. Shown on the offer card, or as chips in the statement layout."),
      },
      "The offer card mockup (center/split) or the chips (statement).",
    ),
  }),
  fact_strip: obj({
    layout: layout("fact_strip", "band: one dark line of facts. tiles: 2–4 large stat tiles, best when the facts lead with a number."),
    items: strList("2–4 hard facts, at most 6 words each. For tiles, lead with the number or price: 'R7,500 | once-off' style is not needed — just 'R7,500 once-off'."),
  }),
  problem: obj({
    layout: layout("problem", "split: headline left, symptom list right. cards: symptoms as a grid of cards. centered: one column, centred."),
    eyebrow: eyebrow(),
    headline: str("At most 12 words. A setup and a punchline works well."),
    symptoms: strList("3–6 symptoms the reader recognises, in 'You ...' form, at most 16 words each."),
    punchline: str("A bold closing paragraph, at most 45 words, that reframes the symptoms."),
  }),
  audience: obj({
    layout: layout("audience", "columns: 'for you' and 'not for you' side by side. stacked: one above the other."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    for_label: str("At most 5 words, e.g. 'This is for you if'."),
    for_items: strList("2–6 items, at most 14 words each."),
    not_label: str("At most 5 words, e.g. 'It's not for you if'. Empty if not used."),
    not_items: strList("0–5 items, at most 14 words each."),
  }),
  offer: obj({
    layout: layout("offer", "cards: numbered card grid. rows: large numbered rows, one per line. list: a compact divided list."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    intro: str("At most 25 words, or empty."),
    cards: titled("2–6 parts of the offer, title at most 6 words, body at most 32 words. Group deliverables; do not list every one."),
  }),
  services: obj({
    layout: layout("services", "grid: service cards. list: name and one line, divided rows. tiles: compact tiles with a large initial."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    intro: str("At most 25 words, or empty."),
    items: titled("2–9 services the business actually offers, title at most 5 words, body at most 22 words."),
  }),
  included: obj({
    layout: layout("included", "checklist: two-column ticks. receipt: one bordered card listing everything. pills: short items as tags."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    items: strList("3–10 items, at most 14 words each (at most 5 for pills). Where completeness lives."),
  }),
  proof_gallery: obj({
    layout: layout("proof_gallery", "grid: photos in a grid with captions. before_after: photos shown in pairs (list them before, after, before, after). feature: one large photo with smaller ones beside it."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    intro: str("At most 25 words, or empty."),
    items: {
      type: "array",
      description: "1–8 cleared proof photos by reference, each with a caption of at most 14 words saying what it shows.",
      items: obj({ proof_ref: str("A reference from PROOF PHOTOS."), caption: str("What it shows, at most 14 words.") }),
    },
  }),
  process: obj({
    layout: layout("process", "cards: numbered step cards. timeline: a vertical line with steps. columns: steps across in columns (best for 3–4)."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    intro: str("At most 25 words, or empty."),
    steps: titled("3–6 steps in order, title at most 6 words, body at most 28 words."),
  }),
  comparison: obj({
    layout: layout("comparison", "table: a two-column comparison table. cards: two cards side by side."),
    eyebrow: eyebrow(),
    headline: str("At most 12 words."),
    us_label: str("At most 4 words: this offer."),
    them_label: str("At most 4 words: the usual alternative, as a category ('A marketplace lead'), never a named competitor."),
    rows: {
      type: "array",
      description: "3–7 rows. Point at most 6 words; each side at most 10 words. Only claims true from what you were given.",
      items: obj({ point: str("What is compared."), us: str("This offer."), them: str("The alternative.") }),
    },
  }),
  pricing: obj({
    layout: layout("pricing", "cards: 1–3 plan cards side by side. single: one wide plan card."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    intro: str("At most 25 words, or empty."),
    plans: {
      type: "array",
      description: "1–3 plans. Prices only exactly as approved — never invent a plan or a price.",
      items: obj({
        name: str("At most 5 words."),
        price: str("Exactly as approved, at most 4 words."),
        cadence: str("e.g. 'once-off', 'per month', at most 4 words, or empty."),
        points: strList("2–6 points, at most 10 words each."),
        featured: { type: "boolean", description: "Highlight this plan. At most one." },
      }),
    },
  }),
  guarantee: obj({
    layout: layout("guarantee", "cards: promise cards and fine print. seal: one dominant promise as a badge, the rest beneath. split: promises left, fine print right."),
    eyebrow: eyebrow(),
    headline: str("At most 12 words."),
    intro: str("At most 25 words, or empty."),
    cards: titled("1–4 promises exactly as approved, title at most 6 words, body at most 35 words."),
    fine_print: strList("Up to 8 limits and exclusions, at most 20 words each."),
  }),
  objection: obj({
    layout: layout("objection", "quote: centred quote then answer. split: quote left, answer right."),
    quote: str("The objection in the reader's own words, at most 12 words, without quote marks."),
    headline: str("The answer as a headline, at most 12 words."),
    body: str("At most 60 words."),
  }),
  testimonials: obj({
    layout: layout("testimonials", "grid: equal quote cards. featured: one large quote with the rest smaller. wall: masonry columns, for many short quotes."),
    headline: str("At most 8 words."),
    items: {
      type: "array",
      description: "Only cleared proof, quoted verbatim. Empty if there is none.",
      items: obj({
        quote: str("Copied character for character from the cleared proof record."),
        name: str("As given in the proof record."),
        detail: str("Business type or context, as given. Empty if none."),
        proof_ref: str("The proof record's reference, e.g. PRF-0012."),
      }),
    },
  }),
  about: obj({
    layout: layout("about", "split: story left, fact list right. letter: a centred personal note with sign-off. card: one bordered card."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    paragraphs: strList("1–3 paragraphs, at most 60 words each."),
    facts: strList("Up to 4 verifiable facts you were given, at most 12 words each."),
    signoff: str("A name to sign off with, only if on file. Empty otherwise."),
  }),
  cta_band: obj({
    layout: layout("cta_band", "accent: a band in the accent colour with the button. dark: a dark band."),
    headline: str("A mid-page nudge, at most 12 words."),
    line: str("At most 20 words, or empty."),
  }),
  contact: obj({
    layout: layout("contact", "cards: a card per contact channel on file. split: words left, channels right."),
    eyebrow: eyebrow(),
    headline: str("At most 10 words."),
    body: str("At most 40 words. The channels themselves are filled in from IDENTITY by the template."),
  }),
  faq: obj({
    layout: layout("faq", "accordion: expandable questions. columns: questions and answers open, in two columns."),
    headline: str("At most 10 words."),
    items: {
      type: "array",
      description: "3–10 questions the reader actually asks, in their words. Answers at most 70 words.",
      items: obj({ question: str("At most 16 words."), answer: str("At most 70 words.") }),
    },
  }),
  final_cta: obj({
    layout: layout("final_cta", "dark: a dark closing band. card: a raised card on the page background. accent: an accent-coloured close."),
    headline: str("At most 12 words. Often a question that restates the outcome."),
    lines: strList("Up to 2 short lines under it, at most 12 words each."),
    micro: str("At most 16 words, or empty."),
  }),
  footer: obj({ disclaimer: str("Plain legal or honesty note, at most 60 words, or empty.") }),
});

// ---------------------------------------------------------------------------
// Limits, enforced.
// ---------------------------------------------------------------------------

/** Total words a page may carry. acquisition.com's long letter reads short because every block is small. */
export const MAX_TOTAL_WORDS = 1400;

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Everything a visitor reads in the sections in use. */
export function allText(spec: PageSpec): string[] {
  const used = new Set(spec.order);
  const out: string[] = [spec.cta.label, spec.footer.disclaimer];
  const t = (xs: TitledText[]) => xs.flatMap((x) => [x.title, x.body]);
  const add = (kind: SectionKind, ...xs: string[]) => {
    if (used.has(kind)) out.push(...xs);
  };
  const h = spec.hero;
  add("hero", h.pill, h.headline, h.subheadline, h.micro, h.trust_line, h.visual.label, h.visual.title, h.visual.price, ...h.visual.points);
  add("fact_strip", ...spec.fact_strip.items);
  add("problem", spec.problem.eyebrow, spec.problem.headline, ...spec.problem.symptoms, spec.problem.punchline);
  const a = spec.audience;
  add("audience", a.eyebrow, a.headline, a.for_label, ...a.for_items, a.not_label, ...a.not_items);
  add("offer", spec.offer.eyebrow, spec.offer.headline, spec.offer.intro, ...t(spec.offer.cards));
  add("services", spec.services.eyebrow, spec.services.headline, spec.services.intro, ...t(spec.services.items));
  add("included", spec.included.eyebrow, spec.included.headline, ...spec.included.items);
  const g = spec.proof_gallery;
  add("proof_gallery", g.eyebrow, g.headline, g.intro, ...g.items.map((i) => i.caption));
  add("process", spec.process.eyebrow, spec.process.headline, spec.process.intro, ...t(spec.process.steps));
  const c = spec.comparison;
  add("comparison", c.eyebrow, c.headline, c.us_label, c.them_label, ...c.rows.flatMap((r) => [r.point, r.us, r.them]));
  const p = spec.pricing;
  add("pricing", p.eyebrow, p.headline, p.intro, ...p.plans.flatMap((x) => [x.name, x.price, x.cadence, ...x.points]));
  const gu = spec.guarantee;
  add("guarantee", gu.eyebrow, gu.headline, gu.intro, ...t(gu.cards), ...gu.fine_print);
  add("objection", spec.objection.quote, spec.objection.headline, spec.objection.body);
  add("testimonials", spec.testimonials.headline, ...spec.testimonials.items.flatMap((i) => [i.quote, i.name, i.detail]));
  const ab = spec.about;
  add("about", ab.eyebrow, ab.headline, ...ab.paragraphs, ...ab.facts, ab.signoff);
  add("cta_band", spec.cta_band.headline, spec.cta_band.line);
  add("contact", spec.contact.eyebrow, spec.contact.headline, spec.contact.body);
  add("faq", spec.faq.headline, ...spec.faq.items.flatMap((i) => [i.question, i.answer]));
  add("final_cta", spec.final_cta.headline, ...spec.final_cta.lines, spec.final_cta.micro);
  return out.filter(Boolean);
}

export interface SpecContext {
  /** CTA targets that have a real value on file. */
  availableTargets: CtaTarget[];
  /** Cleared proof, the only source a testimonial may quote. */
  proof: ProofRecord[];
  /** References of cleared proof photos that were loaded and can be shown. */
  imageRefs: string[];
  /**
   * Everything the agent was given, as one text. A figure on the page that
   * appears nowhere in here was made up. Omit to skip the figures check.
   */
  sourceText?: string;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

/**
 * The figures in a text that are claims: anything with two or more digits, or
 * any number carrying a currency, %, + or x. Single bare digits are counts
 * ("3 steps") and are left alone.
 */
export function claimedFigures(text: string, opts: { all?: boolean } = {}): string[] {
  const out: string[] = [];
  // Thousands may be grouped with commas or (ZA style) spaces, but only in
  // groups of three, so two separate numbers on a line are never merged.
  const re = /([R$€£]\s?)?(\d{1,3}(?:[,  ]\d{3})+|\d+)(\.\d+)?(\s?%|\+|x\b|k\b|m\b)?/gi;
  for (const m of text.matchAll(re)) {
    const digits = `${m[2]!.replace(/[,  ]/g, "")}${m[3] ?? ""}`;
    const marked = Boolean(m[1] || m[4]);
    if (opts.all || digits.replace(".", "").length >= 2 || marked) out.push(digits);
  }
  return out;
}

/**
 * Every way this spec breaks the contract, as lines the model can act on.
 * An empty list means it may be rendered.
 */
export function pageSpecProblems(spec: PageSpec, ctx: SpecContext): string[] {
  const problems: string[] = [];
  const max = (label: string, text: string, n: number) => {
    const w = wordCount(text);
    if (w > n) problems.push(`${label} is ${w} words; the limit is ${n}.`);
  };
  const need = (label: string, text: string) => {
    if (!text.trim()) problems.push(`${label} is empty.`);
  };
  const count = (label: string, xs: unknown[], lo: number, hi: number) => {
    if (xs.length < lo || xs.length > hi) problems.push(`${label} has ${xs.length} items; it needs ${lo}–${hi}.`);
  };
  const eachMax = (label: string, xs: string[], n: number) => xs.forEach((x, i) => max(`${label} ${i + 1}`, x, n));
  const titledMax = (label: string, xs: TitledText[], t: number, b: number) =>
    xs.forEach((x, i) => {
      need(`${label} ${i + 1} title`, x.title);
      max(`${label} ${i + 1} title`, x.title, t);
      max(`${label} ${i + 1} body`, x.body, b);
    });
  const head = (label: string, eyebrowText: string, headline: string, limit: number) => {
    max(`${label}.eyebrow`, eyebrowText, 4);
    need(`${label}.headline`, headline);
    max(`${label}.headline`, headline, limit);
  };

  // Order.
  const order = spec.order;
  if (order[0] !== "hero") problems.push("order must start with hero.");
  if (order[order.length - 1] !== "final_cta") problems.push("order must end with final_cta.");
  if (new Set(order).size !== order.length) problems.push("order lists a section more than once.");
  if (!order.includes("faq")) problems.push("order must include faq — it is where the detailed objections go.");

  problems.push(...themeProblems(spec.theme));

  // CTA.
  need("cta.label", spec.cta.label);
  max("cta.label", spec.cta.label, 6);
  if (!ctx.availableTargets.includes(spec.cta.target)) {
    problems.push(
      `cta.target is "${spec.cta.target}", which is not on file. Use one of: ${ctx.availableTargets.join(", ") || "(none on file)"}.`,
    );
  }

  const images = new Set(ctx.imageRefs.map(norm));
  const imageOk = (label: string, ref: string) => {
    if (!images.has(norm(ref))) {
      problems.push(
        `${label} is "${ref}", which is not a cleared proof photo.${ctx.imageRefs.length ? ` Use one of: ${ctx.imageRefs.join(", ")}.` : " There are none; do not use this."}`,
      );
    }
  };

  const used = new Set(order);

  if (used.has("hero")) {
    const h = spec.hero;
    need("hero.headline", h.headline);
    max("hero.pill", h.pill, 5);
    max("hero.headline", h.headline, 10);
    max("hero.subheadline", h.subheadline, 28);
    max("hero.micro", h.micro, 16);
    max("hero.trust_line", h.trust_line, 14);
    if (h.highlight) {
      max("hero.highlight", h.highlight, 5);
      if (!h.headline.includes(h.highlight)) problems.push("hero.highlight must be copied exactly from inside hero.headline.");
    }
    if (h.layout === "photo") imageOk("hero.proof_ref", h.proof_ref);
    if (h.layout === "center" || h.layout === "split") {
      need("hero.visual.title", h.visual.title);
      max("hero.visual.title", h.visual.title, 6);
      max("hero.visual.label", h.visual.label, 3);
    }
    if (h.layout !== "photo") count("hero.visual.points", h.visual.points, 2, 4);
    eachMax("hero.visual.points", h.visual.points, 7);
  }
  if (used.has("fact_strip")) {
    count("fact_strip.items", spec.fact_strip.items, 2, 4);
    eachMax("fact_strip.items", spec.fact_strip.items, 6);
  }
  if (used.has("problem")) {
    const p = spec.problem;
    head("problem", p.eyebrow, p.headline, 12);
    count("problem.symptoms", p.symptoms, 3, 6);
    eachMax("problem.symptoms", p.symptoms, 16);
    max("problem.punchline", p.punchline, 45);
  }
  if (used.has("audience")) {
    const a = spec.audience;
    head("audience", a.eyebrow, a.headline, 10);
    max("audience.for_label", a.for_label, 5);
    max("audience.not_label", a.not_label, 5);
    count("audience.for_items", a.for_items, 2, 6);
    count("audience.not_items", a.not_items, 0, 5);
    eachMax("audience.for_items", a.for_items, 14);
    eachMax("audience.not_items", a.not_items, 14);
  }
  if (used.has("offer")) {
    const o = spec.offer;
    head("offer", o.eyebrow, o.headline, 10);
    max("offer.intro", o.intro, 25);
    count("offer.cards", o.cards, 2, 6);
    titledMax("offer.cards", o.cards, 6, 32);
  }
  if (used.has("services")) {
    const s = spec.services;
    head("services", s.eyebrow, s.headline, 10);
    max("services.intro", s.intro, 25);
    count("services.items", s.items, 2, 9);
    titledMax("services.items", s.items, 5, 22);
  }
  if (used.has("included")) {
    const i = spec.included;
    head("included", i.eyebrow, i.headline, 10);
    count("included.items", i.items, 3, 10);
    eachMax("included.items", i.items, i.layout === "pills" ? 5 : 14);
  }
  if (used.has("proof_gallery")) {
    const g = spec.proof_gallery;
    head("proof_gallery", g.eyebrow, g.headline, 10);
    max("proof_gallery.intro", g.intro, 25);
    count("proof_gallery.items", g.items, 1, 8);
    g.items.forEach((item, i) => {
      imageOk(`proof_gallery.items ${i + 1}.proof_ref`, item.proof_ref);
      max(`proof_gallery.items ${i + 1}.caption`, item.caption, 14);
    });
    if (g.layout === "before_after" && g.items.length % 2 !== 0) {
      problems.push("proof_gallery with before_after needs photos in pairs (an even number).");
    }
    if (g.layout === "feature" && g.items.length < 2) problems.push("proof_gallery with feature needs at least 2 photos.");
  }
  if (used.has("process")) {
    const p = spec.process;
    head("process", p.eyebrow, p.headline, 10);
    max("process.intro", p.intro, 25);
    count("process.steps", p.steps, 3, 6);
    titledMax("process.steps", p.steps, 6, 28);
  }
  if (used.has("comparison")) {
    const c = spec.comparison;
    head("comparison", c.eyebrow, c.headline, 12);
    need("comparison.us_label", c.us_label);
    need("comparison.them_label", c.them_label);
    max("comparison.us_label", c.us_label, 4);
    max("comparison.them_label", c.them_label, 4);
    count("comparison.rows", c.rows, 3, 7);
    c.rows.forEach((r, i) => {
      max(`comparison.rows ${i + 1}.point`, r.point, 6);
      max(`comparison.rows ${i + 1}.us`, r.us, 10);
      max(`comparison.rows ${i + 1}.them`, r.them, 10);
    });
  }
  if (used.has("pricing")) {
    const p = spec.pricing;
    head("pricing", p.eyebrow, p.headline, 10);
    max("pricing.intro", p.intro, 25);
    count("pricing.plans", p.plans, 1, 3);
    if (p.layout === "single" && p.plans.length !== 1) problems.push("pricing with single needs exactly 1 plan.");
    if (p.plans.filter((x) => x.featured).length > 1) problems.push("pricing has more than one featured plan.");
    p.plans.forEach((x, i) => {
      need(`pricing.plans ${i + 1}.price`, x.price);
      max(`pricing.plans ${i + 1}.name`, x.name, 5);
      max(`pricing.plans ${i + 1}.price`, x.price, 4);
      max(`pricing.plans ${i + 1}.cadence`, x.cadence, 4);
      count(`pricing.plans ${i + 1}.points`, x.points, 2, 6);
      eachMax(`pricing.plans ${i + 1}.points`, x.points, 10);
    });
  }
  if (used.has("guarantee")) {
    const g = spec.guarantee;
    head("guarantee", g.eyebrow, g.headline, 12);
    max("guarantee.intro", g.intro, 25);
    count("guarantee.cards", g.cards, 1, 4);
    titledMax("guarantee.cards", g.cards, 6, 35);
    count("guarantee.fine_print", g.fine_print, 0, 8);
    eachMax("guarantee.fine_print", g.fine_print, 20);
  }
  if (used.has("objection")) {
    const o = spec.objection;
    need("objection.quote", o.quote);
    max("objection.quote", o.quote, 12);
    max("objection.headline", o.headline, 12);
    max("objection.body", o.body, 60);
  }
  if (used.has("testimonials")) {
    const t = spec.testimonials;
    max("testimonials.headline", t.headline, 8);
    count("testimonials.items", t.items, 1, 6);
    t.items.forEach((item, i) => {
      const record = ctx.proof.find((p) => p.ref_number && norm(p.ref_number) === norm(item.proof_ref));
      if (!record) {
        problems.push(`testimonials.items ${i + 1} cites "${item.proof_ref}", which is not cleared proof. Remove it.`);
        return;
      }
      const source = norm([record.claim, record.evidence, record.body, record.title].filter(Boolean).join(" \n "));
      if (!source.includes(norm(item.quote))) {
        problems.push(`testimonials.items ${i + 1} is not a verbatim quote from ${item.proof_ref}. Copy it exactly, or remove it.`);
      }
    });
    if (t.layout === "featured" && t.items.length < 2) problems.push("testimonials with featured needs at least 2 quotes.");
  }
  if (used.has("about")) {
    const a = spec.about;
    head("about", a.eyebrow, a.headline, 10);
    count("about.paragraphs", a.paragraphs, 1, 3);
    eachMax("about.paragraphs", a.paragraphs, 60);
    count("about.facts", a.facts, 0, 4);
    eachMax("about.facts", a.facts, 12);
    max("about.signoff", a.signoff, 6);
  }
  if (used.has("cta_band")) {
    need("cta_band.headline", spec.cta_band.headline);
    max("cta_band.headline", spec.cta_band.headline, 12);
    max("cta_band.line", spec.cta_band.line, 20);
  }
  if (used.has("contact")) {
    const c = spec.contact;
    head("contact", c.eyebrow, c.headline, 10);
    max("contact.body", c.body, 40);
  }
  if (used.has("faq")) {
    const f = spec.faq;
    max("faq.headline", f.headline, 10);
    count("faq.items", f.items, 3, 10);
    f.items.forEach((item, i) => {
      need(`faq.items ${i + 1} question`, item.question);
      max(`faq.items ${i + 1} question`, item.question, 16);
      max(`faq.items ${i + 1} answer`, item.answer, 70);
    });
  }
  if (used.has("final_cta")) {
    const c = spec.final_cta;
    need("final_cta.headline", c.headline);
    max("final_cta.headline", c.headline, 12);
    count("final_cta.lines", c.lines, 0, 2);
    eachMax("final_cta.lines", c.lines, 12);
    max("final_cta.micro", c.micro, 16);
  }
  max("footer.disclaimer", spec.footer.disclaimer, 60);

  const text = allText(spec);
  const total = text.reduce((n, s) => n + wordCount(s), 0);
  if (total > MAX_TOTAL_WORDS) {
    problems.push(
      `The page carries ${total} words; the limit is ${MAX_TOTAL_WORDS}. Cut, do not cram — move detail into FAQ answers or drop it.`,
    );
  }

  // The template draws its own structure; markup in a field would be escaped
  // and shown to the visitor as literal angle brackets.
  if (text.some((s) => /<[a-z/!]/i.test(s))) {
    problems.push("A field contains HTML. Fields are plain text; the template does the markup.");
  }

  // A figure nobody gave the agent is a made-up claim: a price, a count of
  // customers, a percentage, a rating. Checked against everything it was given.
  if (ctx.sourceText !== undefined) {
    const known = new Set(claimedFigures(ctx.sourceText, { all: true }));
    const invented = [...new Set(text.flatMap((t) => claimedFigures(t)))].filter((f) => !known.has(f));
    if (invented.length > 0) {
      problems.push(
        `These figures appear nowhere in what you were given: ${invented.join(", ")}. Remove them or use only figures from the brief, offer, proof or identity.`,
      );
    }
  }

  return problems;
}

/** Narrow an unknown tool payload to a PageSpec. The strict schema guarantees the shape. */
export function asPageSpec(value: unknown): PageSpec {
  return value as PageSpec;
}
