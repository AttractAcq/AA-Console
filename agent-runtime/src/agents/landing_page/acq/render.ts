// The house page template.
//
// Structure and discipline come from acquisition.com: a centred hero with one
// highlighted phrase, a big offer visual, one fat button, short sections that
// alternate background, numbered cards, a dark close. Measured from
// acquisition.com/salesteams and /workshop-4b (Dec 2026).
//
// The skin comes from the business (theme.ts): colours, typefaces, corners,
// borders, shadows, button shape, label style and spacing are all CSS custom
// properties and body classes, so the same section markup reads as a law
// firm, a roofer or a salon.
//
// Nothing here is chosen by a model. The agent supplies words, a section
// order, a layout per section and theme choices (spec.ts). Every string is
// escaped on the way in, so the output cannot carry markup the model wrote,
// and the result still goes through htmlSafetyProblem like any other page.

import { createHash } from "node:crypto";
import type { BrandProfile } from "../../creative_build/brand.js";
import type { ClientIdentity } from "../../identity.js";
import type { ProofImage } from "./proof-images.js";
import type { CtaTarget, PageSpec, SectionKind, TitledText } from "./spec.js";
import { resolveTheme, themeBodyClasses, themeVariables, type ResolvedTheme } from "./theme.js";

export interface RenderContext {
  identity: ClientIdentity;
  brand: BrandProfile | null;
  meta: { title: string; description: string; lang?: string };
  /** Cleared proof photos by reference (proof-images.ts). */
  images?: Record<string, ProofImage>;
  /** The client's own stylesheet from client_brand_profiles.custom_css, applied last. */
  customCss?: string | null;
}

const SPEC_MARKER = "aa-page-spec:v1:";

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const digits = (s: string) => s.replace(/[^\d]/g, "");

/** Where a CTA target goes, built from identity on file — never from model text. */
export function ctaHref(target: CtaTarget, identity: ClientIdentity): string | null {
  if (target === "whatsapp" && identity.whatsapp && digits(identity.whatsapp)) {
    return `https://wa.me/${digits(identity.whatsapp)}`;
  }
  if (target === "phone" && identity.phone && digits(identity.phone)) {
    return `tel:${identity.phone.trim().startsWith("+") ? "+" : ""}${digits(identity.phone)}`;
  }
  if (target === "website" && identity.website) {
    const w = identity.website.trim();
    if (/^https?:\/\//i.test(w)) return w;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(w)) return `https://${w}`;
  }
  return null;
}

/** Which CTA targets this client can actually use. */
export function availableCtaTargets(identity: ClientIdentity): CtaTarget[] {
  return (["whatsapp", "phone", "website"] as const).filter((t) => ctaHref(t, identity) !== null);
}

/**
 * The client's own CSS, made safe to drop into a <style> block: it cannot
 * close the block, import a stylesheet, or fetch anything from the network.
 */
export function sanitizeCustomCss(css: string | null | undefined): string {
  if (!css?.trim()) return "";
  return css
    .replace(/<[^>]*>?/g, "")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/url\(\s*(['"]?)(?!data:)[^)]*\1\s*\)/gi, "none")
    .replace(/expression\s*\(/gi, "");
}

// ---------------------------------------------------------------------------
// The stylesheet. Theme values arrive as custom properties (theme.ts); this is
// the one structure every business shares.
// ---------------------------------------------------------------------------

const BASE_CSS = `
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--body);font-family:var(--font-body);font-weight:var(--w-body);font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased}
img{max-width:100%;display:block}
p{margin:0}
.wrap{width:100%;max-width:1120px;margin:0 auto;padding:0 20px}
.narrow{max-width:780px}
.center{text-align:center}
.center .intro{margin-left:auto;margin-right:auto}

/* tones: every section reads its colours from these */
.tone-base,.tone-alt{--sec-ink:var(--ink);--sec-body:var(--body);--sec-muted:var(--muted);--sec-card:var(--card);--sec-line:var(--line);--sec-accent:var(--accent-text);--sec-tint:var(--accent-tint);--btn-fill:var(--accent);--btn-text:var(--on-accent);--cover-bg:var(--band);--cover-ink:var(--band-ink);--cover-body:var(--band-body)}
.tone-base{--sec-bg:var(--bg)}
.tone-alt{--sec-bg:var(--bg-alt)}
.tone-dark{--sec-bg:var(--band);--sec-ink:var(--band-ink);--sec-body:var(--band-body);--sec-muted:var(--band-muted);--sec-card:var(--band-card);--sec-line:var(--band-line);--sec-accent:var(--accent-on-band);--sec-tint:var(--band-card);--btn-fill:var(--accent);--btn-text:var(--on-accent);--cover-bg:var(--accent);--cover-ink:var(--on-accent);--cover-body:var(--on-accent-soft)}
.tone-accent{--sec-bg:var(--accent);--sec-ink:var(--on-accent);--sec-body:var(--on-accent-soft);--sec-muted:var(--on-accent-soft);--sec-card:color-mix(in srgb,var(--on-accent) 9%,transparent);--sec-line:color-mix(in srgb,var(--on-accent) 26%,transparent);--sec-accent:var(--on-accent);--sec-tint:color-mix(in srgb,var(--on-accent) 14%,transparent);--btn-fill:var(--on-accent);--btn-text:var(--accent);--cover-bg:var(--band);--cover-ink:var(--band-ink);--cover-body:var(--band-body)}
.s{padding:var(--pad) 0;background:var(--sec-bg);color:var(--sec-body)}

/* type */
h1,h2,h3{font-family:var(--font-head);font-weight:var(--w-head);color:var(--sec-ink);margin:0;letter-spacing:-.015em}
h1{font-size:calc(clamp(32px,6vw,58px) * var(--head-scale));line-height:1.08}
h1.xl{font-size:calc(clamp(38px,8vw,84px) * var(--head-scale));line-height:1.02}
h2{font-size:calc(clamp(27px,4.2vw,42px) * var(--head-scale));line-height:1.12}
h3{font-size:calc(18px * var(--head-scale));line-height:1.3}
.head-upper h1,.head-upper h2,.head-upper h3{text-transform:uppercase;letter-spacing:.01em}
.intro{color:var(--sec-body);font-size:17px;margin-top:16px;max-width:640px}
.eyebrow{display:inline-block;font-size:12px;font-weight:var(--w-strong);letter-spacing:.14em;text-transform:uppercase;color:var(--sec-accent);margin:0 0 14px}
.eyebrow-pill .eyebrow{background:var(--sec-tint);padding:6px 12px;border-radius:999px;letter-spacing:.1em}
.eyebrow-rule .eyebrow::before{content:"";display:inline-block;width:28px;height:2px;background:currentColor;vertical-align:middle;margin:-2px 10px 0 0}
.hl{display:block}
.hl-text .hl{color:var(--sec-accent)}
.hl-marker .hl{display:inline;background:linear-gradient(transparent 60%,var(--accent) 60%)}
.tone-accent .hl,.hl-marker .tone-dark .hl{display:inline;color:inherit;background:none;text-decoration:underline;text-decoration-color:var(--accent);text-decoration-thickness:.08em;text-underline-offset:.14em}
.tone-accent .hl{text-decoration-color:currentColor}
.punch{margin-top:28px;font-weight:var(--w-strong);color:var(--sec-ink);font-size:17px;line-height:1.5}
.muted{color:var(--sec-muted)}

/* buttons */
.cta{margin-top:36px}
.btn{display:inline-flex;align-items:center;justify-content:center;width:100%;max-width:440px;min-height:60px;padding:16px 30px;border-radius:var(--btn-radius);font-family:var(--font-head);font-weight:var(--w-head);font-size:17px;letter-spacing:.01em;line-height:1.2;text-decoration:none;text-align:center;transition:transform .12s ease,box-shadow .12s ease,background .12s ease,color .12s ease,filter .12s ease}
@media(min-width:560px){.btn{width:auto;min-width:320px}}
.btn-upper .btn{text-transform:uppercase}
.btn-solid .btn,.btn-pill .btn{background:var(--btn-fill);color:var(--btn-text);border:2px solid var(--btn-fill);box-shadow:var(--glow)}
.btn-solid .btn:hover,.btn-pill .btn:hover{transform:translateY(-1px);filter:brightness(1.07)}
.btn-outline .btn{background:transparent;color:var(--sec-accent);border:2px solid var(--sec-accent)}
.btn-outline .btn:hover{background:var(--btn-fill);color:var(--btn-text);border-color:var(--btn-fill)}
.btn-offset .btn{background:var(--btn-fill);color:var(--btn-text);border:2px solid var(--sec-ink);box-shadow:5px 5px 0 var(--sec-ink)}
.btn-offset .btn:hover{transform:translate(-2px,-2px);box-shadow:7px 7px 0 var(--sec-ink)}
a:focus-visible,summary:focus-visible{outline:3px solid var(--sec-accent);outline-offset:3px}
.micro{font-size:13px;color:var(--sec-muted);margin-top:12px}

/* cards and grids */
.grid{display:grid;gap:16px;margin-top:36px}
@media(min-width:640px){.g2,.g3,.g4{grid-template-columns:repeat(2,1fr)}}
@media(min-width:980px){.g3{grid-template-columns:repeat(3,1fr)}.g4{grid-template-columns:repeat(4,1fr)}}
.card{background:var(--sec-card);border:var(--bw) solid var(--sec-line);border-radius:var(--radius);padding:24px;box-shadow:var(--shadow)}
.border-bold .card{border-color:var(--sec-ink)}
.card h3{margin-bottom:8px}
.card p{font-size:15px}
.num{display:block;font-family:var(--font-head);font-weight:var(--w-head);color:var(--sec-accent);font-size:14px;letter-spacing:.08em;margin-bottom:12px}
.split{display:grid;gap:36px}
@media(min-width:900px){.split{grid-template-columns:1fr 1fr;gap:64px;align-items:start}.split.mid{align-items:center}}
.tick,.cross{position:relative;padding-left:34px}
.tick::before,.cross::before{position:absolute;left:0;top:1px;width:22px;height:22px;border-radius:50%;font-size:12px;font-weight:800;line-height:22px;text-align:center}
.tick::before{content:"\\2713";background:var(--btn-fill);color:var(--btn-text)}
.cross::before{content:"\\2715";background:var(--sec-tint);color:var(--sec-muted)}
ul.plain{list-style:none;margin:0;padding:0;display:grid;gap:14px}

/* top bar */
.topbar{background:var(--band);color:var(--band-ink)}
.topbar .wrap{display:flex;justify-content:center;align-items:center;min-height:56px}
.wordmark{font-family:var(--font-head);font-weight:var(--w-head);font-size:14px;letter-spacing:.12em;text-transform:uppercase}

/* hero */
.hero{padding:clamp(28px,6vw,60px) 0 clamp(52px,8vw,84px)}
.pill{display:inline-flex;align-items:center;gap:8px;background:var(--sec-tint);color:var(--sec-accent);border-radius:999px;padding:6px 14px;font-size:12px;font-weight:var(--w-strong);letter-spacing:.08em;text-transform:uppercase;margin-bottom:20px}
.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.hero .sub{color:var(--sec-body);font-size:clamp(16px,2.2vw,19px);max-width:640px;margin-top:18px}
.hero.center h1{max-width:920px;margin:0 auto}
.hero.center .sub{margin-left:auto;margin-right:auto}
.trust{margin-top:22px;font-size:14px;font-weight:var(--w-strong);color:var(--sec-ink)}
.trust::before{content:"\\2726\\00a0";color:var(--sec-accent)}
.stack{position:relative;max-width:720px;margin:36px auto;height:clamp(250px,44vw,330px)}
.ghost,.cover{position:absolute;border-radius:var(--radius)}
.ghost{top:18%;width:38%;height:64%;background:var(--sec-card);border:1px solid var(--sec-line);box-shadow:var(--shadow);padding:16px}
.ghost.l{left:0;transform:rotate(-4deg)}
.ghost.r{right:0;transform:rotate(4deg)}
.ghost i{display:block;height:8px;border-radius:4px;background:var(--sec-line);margin-bottom:10px}
.ghost i:first-child{width:45%;background:var(--sec-tint)}
.ghost i:nth-child(2){width:85%}.ghost i:nth-child(3){width:70%}.ghost i:nth-child(4){width:78%}.ghost i:nth-child(5){width:55%}
.cover{left:50%;top:0;transform:translateX(-50%);width:min(380px,76%);height:100%;padding:clamp(18px,3vw,26px);text-align:left;box-shadow:var(--shadow),0 22px 44px rgba(0,0,0,.18);display:flex;flex-direction:column;overflow:hidden;isolation:isolate;background:var(--cover-bg);color:var(--cover-ink)}
.cover::after{content:"";position:absolute;z-index:-1;right:-60px;top:-60px;width:180px;height:180px;border-radius:50%;background:var(--accent);opacity:.35;filter:blur(30px)}
.cover.static{position:relative;left:auto;transform:none;width:100%;max-width:440px;height:auto;min-height:0;margin-left:auto}
.cover .label{font-size:11px;font-weight:var(--w-strong);letter-spacing:.14em;text-transform:uppercase;color:var(--cover-body)}
.cover .title{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(clamp(20px,3.4vw,26px) * var(--head-scale));line-height:1.15;margin-top:8px}
.cover .price{display:inline-block;margin-top:12px;font-weight:800;font-size:15px;background:var(--btn-fill);color:var(--btn-text);border-radius:calc(var(--radius) / 1.5);padding:4px 10px;align-self:flex-start}
.tone-dark .cover .price{background:var(--band);color:var(--band-ink)}
.cover ul{list-style:none;padding:0;margin:auto 0 0;display:grid;gap:8px;padding-top:20px}
.cover li{font-size:14px;line-height:1.35;color:var(--cover-body);padding-left:24px;position:relative}
.cover li::before{content:"\\2713";position:absolute;left:0;top:0;width:16px;height:16px;border-radius:50%;background:var(--accent);color:var(--on-accent);font-size:10px;font-weight:800;line-height:16px;text-align:center}
.tone-dark .cover li::before{background:var(--on-accent);color:var(--accent)}
@media(max-width:560px){.ghost{display:none}.cover{width:100%}}
.hero-split{display:grid;gap:40px;align-items:center}
@media(min-width:900px){.hero-split{grid-template-columns:1.1fr .9fr;gap:56px}}
.hero-split .btn{margin-top:0}
.chips{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:28px;padding:0;list-style:none}
.chips li{background:var(--sec-card);border:var(--bw) solid var(--sec-line);border-radius:999px;padding:8px 16px;font-size:14px;font-weight:var(--w-strong);color:var(--sec-ink)}
.photo{position:relative;margin:0}
.photo img{width:100%;height:auto;border-radius:var(--radius-lg);box-shadow:var(--shadow),0 24px 50px rgba(0,0,0,.18);object-fit:cover;max-height:560px}
.photo .badge{position:absolute;left:16px;bottom:16px;background:var(--cover-bg);color:var(--cover-ink);border-radius:var(--radius);padding:12px 16px;max-width:80%;box-shadow:var(--shadow)}
.photo .badge b{display:block;font-family:var(--font-head);font-weight:var(--w-head)}
.photo .badge span{font-size:13px;color:var(--cover-body)}

/* fact strip */
.facts{padding:18px 0;background:var(--sec-bg);color:var(--sec-ink)}
.facts ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;justify-content:center;gap:6px 0}
.facts li{font-size:14px;font-weight:var(--w-strong);letter-spacing:.02em}
.facts li+li::before{content:"\\00b7";margin:0 14px;color:var(--sec-accent);font-weight:800}
.tiles .card{text-align:center;padding:28px 20px}
.tiles .stat{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(clamp(20px,2.6vw,26px) * var(--head-scale));color:var(--sec-ink);line-height:1.2}

/* problem */
.symptoms{list-style:none;margin:0;padding:0 0 0 20px;border-left:3px solid var(--sec-accent)}
.symptoms li{padding:10px 0;font-size:16px}
.symptoms.centered{border:0;padding:0;margin:32px auto 0;max-width:640px}
.symptoms.centered li{border-bottom:var(--bw) solid var(--sec-line);padding:14px 0}

/* offer */
.rows{margin-top:36px;border-top:var(--bw) solid var(--sec-line)}
.rows .row{display:grid;grid-template-columns:72px 1fr;gap:20px;padding:26px 0;border-bottom:var(--bw) solid var(--sec-line);align-items:start}
.rows .big{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(44px * var(--head-scale));line-height:1;color:var(--sec-accent)}
.rows h3{margin-bottom:6px}
.dlist{margin-top:32px;border-top:var(--bw) solid var(--sec-line)}
.dlist .item{padding:18px 0;border-bottom:var(--bw) solid var(--sec-line)}
@media(min-width:760px){.dlist .item{display:grid;grid-template-columns:1fr 2fr;gap:24px}}
.dlist h3{font-size:calc(17px * var(--head-scale))}
.initial{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:var(--radius);background:var(--sec-tint);color:var(--sec-accent);font-family:var(--font-head);font-weight:var(--w-head);font-size:20px;margin-bottom:14px}

/* included */
.checks{list-style:none;margin:32px 0 0;padding:0;display:grid;gap:14px}
@media(min-width:760px){.checks{grid-template-columns:1fr 1fr;column-gap:40px}}
.checks li{color:var(--sec-ink);font-size:16px;font-weight:var(--w-strong)}
.receipt{max-width:640px;margin:32px auto 0}
.receipt li{padding:12px 0 12px 34px;border-bottom:1px dashed var(--sec-line);color:var(--sec-ink)}
.receipt li::before{top:13px}
.receipt li:last-child{border-bottom:0}
.pills{display:flex;flex-wrap:wrap;gap:10px;list-style:none;padding:0;margin:28px 0 0}
.pills li{background:var(--sec-card);border:var(--bw) solid var(--sec-line);border-radius:999px;padding:10px 18px 10px 40px;font-weight:var(--w-strong);color:var(--sec-ink);position:relative}
.pills li::before{left:12px;top:10px}

/* proof gallery */
.shot{margin:0}
.shot img{width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;border-radius:var(--radius);box-shadow:var(--shadow)}
.pairs{display:grid;gap:24px;margin-top:36px}
@media(min-width:900px){.pairs{grid-template-columns:1fr 1fr}}
.shot figcaption{margin-top:10px;font-size:14px;color:var(--sec-body)}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pair .tag{position:absolute;left:10px;top:10px;background:var(--band);color:var(--band-ink);font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;padding:4px 8px;border-radius:calc(var(--radius) / 2)}
.pair .tag.after{background:var(--accent);color:var(--on-accent)}
.pair figure{position:relative}
.feature-grid{display:grid;gap:16px;margin-top:36px}
@media(min-width:900px){.feature-grid{grid-template-columns:1.4fr 1fr}.feature-grid .rest{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-content:start}}
.feature-grid .lead img{aspect-ratio:auto;max-height:520px}

/* process */
.steps{list-style:none;margin:36px 0 0;padding:0;display:grid;gap:14px}
.steps li{display:grid;grid-template-columns:48px 1fr;gap:16px;align-items:start}
.steps .n{width:48px;height:48px;border-radius:var(--radius);background:var(--sec-tint);color:var(--sec-accent);font-family:var(--font-head);font-weight:var(--w-head);display:flex;align-items:center;justify-content:center;font-size:16px}
.steps h3{margin-bottom:4px}
.steps p{font-size:15px}
.timeline{list-style:none;margin:36px 0 0;padding:0 0 0 28px;border-left:2px solid var(--sec-line)}
.timeline li{position:relative;padding:0 0 30px 12px}
.timeline li::before{content:"";position:absolute;left:-36px;top:4px;width:14px;height:14px;border-radius:50%;background:var(--sec-accent);box-shadow:0 0 0 5px var(--sec-bg)}
.timeline .n{font-size:12px;font-weight:var(--w-strong);letter-spacing:.12em;color:var(--sec-accent);text-transform:uppercase}
.timeline h3{margin:4px 0 6px}

/* comparison */
.compare{width:100%;border-collapse:separate;border-spacing:0;margin-top:36px;background:var(--sec-card);border:var(--bw) solid var(--sec-line);border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow);font-size:15px}
.compare th,.compare td{padding:16px 18px;text-align:left;vertical-align:top;border-bottom:1px solid var(--sec-line)}
.compare tr:last-child td{border-bottom:0}
.compare thead th{font-family:var(--font-head);font-weight:var(--w-head);color:var(--sec-ink)}
.compare .us{background:var(--sec-tint);color:var(--sec-ink);font-weight:var(--w-strong)}
.compare tbody th{font-weight:var(--w-strong);color:var(--sec-ink)}
@media(max-width:600px){.compare th,.compare td{padding:12px 10px;font-size:14px}}
.card.featured{border:2px solid var(--sec-accent);box-shadow:var(--shadow),0 0 0 4px var(--sec-tint)}

/* pricing */
.plan h3{font-size:calc(17px * var(--head-scale))}
.plan .price{font-family:var(--font-head);font-weight:var(--w-head);font-size:calc(clamp(32px,4vw,44px) * var(--head-scale));color:var(--sec-ink);line-height:1.1;margin-top:12px}
.plan .cadence{font-size:14px;color:var(--sec-muted)}
.plan ul{margin-top:20px}
.plan .btn{width:100%;min-width:0;margin-top:24px}
.plan-wide{display:grid;gap:28px}
@media(min-width:860px){.plan-wide{grid-template-columns:1fr 1.2fr;align-items:center}}

/* guarantee */
.promise{border-top:4px solid var(--sec-accent)}
.seal{display:flex;flex-direction:column;align-items:center;text-align:center;max-width:640px;margin:36px auto 0}
.seal .mark{width:88px;height:88px;border-radius:50%;background:var(--btn-fill);color:var(--btn-text);display:flex;align-items:center;justify-content:center;font-size:40px;font-weight:800;box-shadow:0 0 0 8px var(--sec-tint);margin-bottom:22px}
.seal h3{font-size:calc(24px * var(--head-scale));margin-bottom:10px}
.fine{margin-top:32px;padding:24px;border-radius:var(--radius);background:var(--sec-card);border:1px dashed var(--sec-line)}
.fine h3{font-size:13px;letter-spacing:.1em;text-transform:uppercase;color:var(--sec-muted);margin-bottom:12px;font-family:var(--font-body);font-weight:var(--w-strong)}
.fine ul{margin:0;padding-left:18px;font-size:14px;display:grid;gap:6px}

/* objection */
.quote{font-family:var(--font-head);font-size:calc(clamp(22px,3.4vw,30px) * var(--head-scale));font-style:italic;color:var(--sec-muted);margin-bottom:18px;line-height:1.3}
.quote::before{content:"\\201C";color:var(--sec-accent);font-style:normal}
.quote::after{content:"\\201D";color:var(--sec-accent);font-style:normal}
.answer{font-size:17px;max-width:640px;margin-top:18px}
.center .answer{margin-left:auto;margin-right:auto}

/* testimonials */
.review{margin:0}
.review blockquote{margin:0;color:var(--sec-ink);font-size:16px}
.review figcaption{margin-top:14px;font-size:14px;font-weight:var(--w-strong);color:var(--sec-ink)}
.review figcaption span{display:block;font-weight:var(--w-body);color:var(--sec-muted)}
.review.lead blockquote{font-family:var(--font-head);font-size:calc(clamp(20px,2.8vw,28px) * var(--head-scale));line-height:1.35}
.wall{columns:1;column-gap:16px;margin-top:36px}
@media(min-width:700px){.wall{columns:2}}
@media(min-width:1000px){.wall{columns:3}}
.wall .card{break-inside:avoid;margin-bottom:16px}

/* about */
.factlist{list-style:none;margin:0;padding:24px;display:grid;gap:12px}
.factlist li{font-size:15px;color:var(--sec-ink);font-weight:var(--w-strong);padding-left:22px;position:relative}
.factlist li::before{content:"\\2726";position:absolute;left:0;color:var(--sec-accent)}
.prose p{margin-top:16px}
.signoff{font-family:var(--font-head);font-weight:var(--w-head);color:var(--sec-ink);margin-top:20px}

/* contact */
.channel .label{display:block;font-size:12px;font-weight:var(--w-strong);letter-spacing:.12em;text-transform:uppercase;color:var(--sec-muted);margin-bottom:6px}
.channel a,.channel .value{font-family:var(--font-head);font-weight:var(--w-head);color:var(--sec-ink);font-size:17px;text-decoration:none;word-break:break-word}
.channel a:hover{color:var(--sec-accent)}

/* faq */
.faq{margin-top:32px;display:grid;gap:12px}
.faq details{background:var(--sec-card);border:var(--bw) solid var(--sec-line);border-radius:var(--radius)}
.border-none .faq details{border:1px solid var(--sec-line)}
.border-bold .faq details{border-color:var(--sec-ink)}
.faq summary{cursor:pointer;list-style:none;padding:20px 56px 20px 22px;position:relative;font-weight:var(--w-strong);color:var(--sec-ink);font-size:16px}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";position:absolute;right:20px;top:50%;transform:translateY(-50%);width:26px;height:26px;border-radius:50%;background:var(--sec-tint);color:var(--sec-accent);font-weight:700;text-align:center;line-height:26px}
.faq details[open] summary::after{content:"\\2013"}
.faq .a{padding:0 22px 20px;font-size:15px}
.qa h3{font-size:calc(17px * var(--head-scale));margin-bottom:8px}
.qa p{font-size:15px}

/* close */
.close{text-align:center;padding:clamp(64px,10vw,108px) 0}
.close.tone-dark{background:radial-gradient(120% 140% at 50% 0%,color-mix(in srgb,var(--accent) 30%,var(--band)) 0%,var(--band) 58%)}
.close h2{max-width:780px;margin:0 auto}
.close .lines{margin-top:16px;font-size:18px}
.close .lines span{display:block}
.close-card{max-width:820px;margin:0 auto;padding:clamp(32px,6vw,64px) clamp(20px,5vw,56px)}
.band{padding:clamp(40px,6vw,60px) 0;text-align:center}
.band .line{margin-top:10px;font-size:17px}
.band .cta{margin-top:24px}

footer{background:var(--band);color:var(--band-muted);font-size:13px;padding:36px 0 44px}
footer .name{color:var(--band-ink);font-family:var(--font-head);font-weight:var(--w-head);margin-bottom:8px}
footer a{color:var(--band-ink)}
footer .disclaimer{margin-top:16px;max-width:780px;line-height:1.6}

@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
`;

// ---------------------------------------------------------------------------
// Section pieces
// ---------------------------------------------------------------------------

interface Ctx {
  spec: PageSpec;
  cta: string;
  images: Record<string, ProofImage>;
  identity: ClientIdentity;
}

const button = (label: string, href: string) => `<a class="btn" href="${esc(href)}">${esc(label)}</a>`;
const when = (cond: unknown, html: string) => (cond ? html : "");
const p = (text: string, cls = "") => when(text, `<p${cls ? ` class="${cls}"` : ""}>${esc(text)}</p>`);
const eyebrow = (text: string) => when(text, `<span class="eyebrow">${esc(text)}</span>`);
const pad2 = (i: number) => String(i + 1).padStart(2, "0");

function heading(e: string, h: string, intro = "", center = false): string {
  return `<div${center ? ' class="center"' : ""}>${eyebrow(e)}<h2>${esc(h)}</h2>${p(intro, "intro")}</div>`;
}

function headlineWithHighlight(headline: string, highlight: string): string {
  if (!highlight || !headline.includes(highlight)) return esc(headline);
  const at = headline.indexOf(highlight);
  const before = headline.slice(0, at).trim();
  const after = headline.slice(at + highlight.length).trim();
  return [before ? esc(before) : "", `<span class="hl">${esc(highlight)}</span>`, after ? esc(after) : ""]
    .filter(Boolean)
    .join(" ");
}

function gridClass(n: number): string {
  return n % 3 === 0 || n > 4 ? "grid g3" : n === 4 ? "grid g2" : "grid g2";
}

function cards(items: TitledText[], opts: { numbered?: boolean; cls?: string } = {}): string {
  return `<div class="${gridClass(items.length)}">${items
    .map(
      (c, i) =>
        `<div class="card${opts.cls ? ` ${opts.cls}` : ""}">${when(opts.numbered, `<span class="num">${pad2(i)}</span>`)}<h3>${esc(c.title)}</h3>${p(c.body)}</div>`,
    )
    .join("")}</div>`;
}

function img(image: ProofImage, alt: string, eager = false): string {
  return `<img src="${image.src}" alt="${esc(alt || image.describe)}" width="${image.width}" height="${image.height}"${eager ? "" : ' loading="lazy"'}>`;
}

function offerCover(spec: PageSpec, staticCard: boolean): string {
  const v = spec.hero.visual;
  return `<div class="cover${staticCard ? " static" : ""}" aria-hidden="true">${when(v.label, `<span class="label">${esc(v.label)}</span>`)}<span class="title">${esc(v.title)}</span>${when(
    v.price,
    `<span class="price">${esc(v.price)}</span>`,
  )}<ul>${v.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
}

function contactChannels(identity: ClientIdentity): { label: string; html: string }[] {
  const out: { label: string; html: string }[] = [];
  const wa = ctaHref("whatsapp", identity);
  const tel = ctaHref("phone", identity);
  const web = ctaHref("website", identity);
  if (wa && identity.whatsapp) out.push({ label: "WhatsApp", html: `<a href="${esc(wa)}">${esc(identity.whatsapp)}</a>` });
  if (tel && identity.phone) out.push({ label: "Phone", html: `<a href="${esc(tel)}">${esc(identity.phone)}</a>` });
  if (web && identity.website) out.push({ label: "Website", html: `<a href="${esc(web)}">${esc(identity.website.replace(/^https?:\/\//, ""))}</a>` });
  if (identity.instagram) out.push({ label: "Instagram", html: `<span class="value">${esc(identity.instagram)}</span>` });
  if (identity.address) out.push({ label: "Address", html: `<span class="value">${esc(identity.address)}</span>` });
  return out;
}

// ---------------------------------------------------------------------------
// Sections, by layout
// ---------------------------------------------------------------------------

type Renderer = (c: Ctx, tone: string) => string;

const SECTIONS: Record<SectionKind, Renderer> = {
  hero: ({ spec, cta, images }, tone) => {
    const h = spec.hero;
    const pill = when(h.pill, `<span class="pill">${esc(h.pill)}</span>`);
    const h1 = (cls = "") => `<h1${cls ? ` class="${cls}"` : ""}>${headlineWithHighlight(h.headline, h.highlight)}</h1>`;
    const sub = p(h.subheadline, "sub");
    const after = `${p(h.micro, "micro")}${p(h.trust_line, "trust")}`;

    if (h.layout === "split" || h.layout === "photo") {
      const image = images[h.proof_ref];
      const right =
        h.layout === "photo" && image
          ? `<figure class="photo">${img(image, h.visual.title || image.describe, true)}${when(
              h.visual.title,
              `<div class="badge"><b>${esc(h.visual.title)}</b>${when(h.visual.price, `<span>${esc(h.visual.price)}</span>`)}</div>`,
            )}</figure>`
          : offerCover(spec, true);
      return `<section class="s hero ${tone}"><div class="wrap hero-split">
<div>${pill}${h1()}${sub}<div class="cta">${cta}</div>${after}</div>
<div>${right}</div>
</div></section>`;
    }

    if (h.layout === "statement") {
      return `<section class="s hero center ${tone}"><div class="wrap">
${pill}${h1("xl")}${sub}
${when(h.visual.points.length, `<ul class="chips">${h.visual.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`)}
<div class="cta">${cta}</div>${after}
</div></section>`;
    }

    const v = h.visual;
    return `<section class="s hero center ${tone}"><div class="wrap">
${pill}${h1()}${sub}
<div class="stack" role="img" aria-label="${esc(`${v.title}${v.price ? `, ${v.price}` : ""}`)}">
<div class="ghost l" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
<div class="ghost r" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
${offerCover(spec, false)}
</div>
${cta}${after}
</div></section>`;
  },

  fact_strip: ({ spec }, tone) => {
    const f = spec.fact_strip;
    if (f.layout === "tiles") {
      return `<section class="s ${tone}" style="padding:clamp(28px,5vw,44px) 0"><div class="wrap"><div class="grid g4 tiles" style="margin-top:0">${f.items
        .map((x) => `<div class="card"><span class="stat">${esc(x)}</span></div>`)
        .join("")}</div></div></section>`;
    }
    return `<div class="facts ${tone}"><div class="wrap"><ul>${f.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div>`;
  },

  problem: ({ spec }, tone) => {
    const pr = spec.problem;
    if (pr.layout === "cards") {
      return `<section class="s ${tone}"><div class="wrap">${heading(pr.eyebrow, pr.headline)}
<div class="${gridClass(pr.symptoms.length)}">${pr.symptoms.map((x) => `<div class="card"><p class="cross" style="color:var(--sec-ink)">${esc(x)}</p></div>`).join("")}</div>
${p(pr.punchline, "punch")}</div></section>`;
    }
    if (pr.layout === "centered") {
      return `<section class="s ${tone}"><div class="wrap narrow center">${heading(pr.eyebrow, pr.headline, "", true)}
<ul class="symptoms centered">${pr.symptoms.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${p(pr.punchline, "punch")}</div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap split">
<div>${eyebrow(pr.eyebrow)}<h2>${esc(pr.headline)}</h2></div>
<div><ul class="symptoms">${pr.symptoms.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>${p(pr.punchline, "punch")}</div>
</div></section>`;
  },

  audience: ({ spec }, tone) => {
    const a = spec.audience;
    const list = (label: string, items: string[], cls: string) =>
      when(items.length, `<div class="card">${when(label, `<h3 style="margin-bottom:18px">${esc(label)}</h3>`)}<ul class="plain">${items.map((x) => `<li class="${cls}">${esc(x)}</li>`).join("")}</ul></div>`);
    const both = [list(a.for_label, a.for_items, "tick"), list(a.not_label, a.not_items, "cross")].filter(Boolean);
    return `<section class="s ${tone}"><div class="wrap${a.layout === "stacked" ? " narrow" : ""}">${heading(a.eyebrow, a.headline, "", a.layout === "stacked")}
<div class="grid${a.layout === "columns" && both.length > 1 ? " g2" : ""}">${both.join("")}</div></div></section>`;
  },

  offer: ({ spec, cta }, tone) => {
    const o = spec.offer;
    let body: string;
    if (o.layout === "rows") {
      body = `<div class="rows">${o.cards
        .map((c, i) => `<div class="row"><span class="big">${pad2(i)}</span><div><h3>${esc(c.title)}</h3>${p(c.body)}</div></div>`)
        .join("")}</div>`;
    } else if (o.layout === "list") {
      body = `<div class="dlist">${o.cards.map((c) => `<div class="item"><h3>${esc(c.title)}</h3>${p(c.body)}</div>`).join("")}</div>`;
    } else {
      body = cards(o.cards, { numbered: true });
    }
    return `<section class="s ${tone}"><div class="wrap">${heading(o.eyebrow, o.headline, o.intro)}${body}<div class="cta center">${cta}</div></div></section>`;
  },

  services: ({ spec }, tone) => {
    const s = spec.services;
    let body: string;
    if (s.layout === "list") {
      body = `<div class="dlist">${s.items.map((c) => `<div class="item"><h3>${esc(c.title)}</h3>${p(c.body)}</div>`).join("")}</div>`;
    } else if (s.layout === "tiles") {
      body = `<div class="${gridClass(s.items.length)}">${s.items
        .map((c) => `<div class="card"><span class="initial" aria-hidden="true">${esc(c.title.trim().charAt(0).toUpperCase())}</span><h3>${esc(c.title)}</h3>${p(c.body)}</div>`)
        .join("")}</div>`;
    } else {
      body = cards(s.items);
    }
    return `<section class="s ${tone}"><div class="wrap">${heading(s.eyebrow, s.headline, s.intro)}${body}</div></section>`;
  },

  included: ({ spec }, tone) => {
    const inc = spec.included;
    if (inc.layout === "receipt") {
      return `<section class="s ${tone}"><div class="wrap narrow">${heading(inc.eyebrow, inc.headline, "", true)}
<div class="card receipt"><ul class="plain" style="gap:0">${inc.items.map((x) => `<li class="tick">${esc(x)}</li>`).join("")}</ul></div></div></section>`;
    }
    if (inc.layout === "pills") {
      return `<section class="s ${tone}"><div class="wrap">${heading(inc.eyebrow, inc.headline)}
<ul class="pills">${inc.items.map((x) => `<li class="tick">${esc(x)}</li>`).join("")}</ul></div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap">${heading(inc.eyebrow, inc.headline)}
<ul class="checks">${inc.items.map((x) => `<li class="tick">${esc(x)}</li>`).join("")}</ul></div></section>`;
  },

  proof_gallery: ({ spec, images }, tone) => {
    const g = spec.proof_gallery;
    const shots = g.items.map((x) => ({ ...x, image: images[x.proof_ref] })).filter((x) => x.image);
    const shot = (x: (typeof shots)[number], cls = "") =>
      `<figure class="shot${cls ? ` ${cls}` : ""}">${img(x.image!, x.caption)}${when(x.caption, `<figcaption>${esc(x.caption)}</figcaption>`)}</figure>`;
    let body: string;
    if (g.layout === "before_after") {
      const pairs: string[] = [];
      for (let i = 0; i + 1 < shots.length; i += 2) {
        const [b, a] = [shots[i]!, shots[i + 1]!];
        pairs.push(`<div><div class="pair">
<figure class="shot">${img(b.image!, b.caption)}<span class="tag">Before</span></figure>
<figure class="shot">${img(a.image!, a.caption)}<span class="tag after">After</span></figure>
</div>${when(a.caption || b.caption, `<p class="micro" style="text-align:left">${esc(a.caption || b.caption)}</p>`)}</div>`);
      }
      body = `<div class="pairs">${pairs.join("")}</div>`;
    } else if (g.layout === "feature" && shots.length > 1) {
      body = `<div class="feature-grid">${shot(shots[0]!, "lead")}<div class="rest">${shots.slice(1).map((x) => shot(x)).join("")}</div></div>`;
    } else {
      body = `<div class="${gridClass(shots.length)}">${shots.map((x) => shot(x)).join("")}</div>`;
    }
    return `<section class="s ${tone}"><div class="wrap">${heading(g.eyebrow, g.headline, g.intro)}${body}</div></section>`;
  },

  process: ({ spec }, tone) => {
    const pr = spec.process;
    if (pr.layout === "timeline") {
      return `<section class="s ${tone}"><div class="wrap narrow">${heading(pr.eyebrow, pr.headline, pr.intro)}
<ol class="timeline">${pr.steps.map((s, i) => `<li><span class="n">Step ${i + 1}</span><h3>${esc(s.title)}</h3>${p(s.body)}</li>`).join("")}</ol></div></section>`;
    }
    if (pr.layout === "columns") {
      const cls = pr.steps.length === 4 ? "grid g4" : gridClass(pr.steps.length);
      return `<section class="s ${tone}"><div class="wrap">${heading(pr.eyebrow, pr.headline, pr.intro)}
<ol class="${cls}" style="list-style:none;padding:0">${pr.steps.map((s, i) => `<li class="card"><span class="initial">${i + 1}</span><h3>${esc(s.title)}</h3>${p(s.body)}</li>`).join("")}</ol></div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap narrow">${heading(pr.eyebrow, pr.headline, pr.intro)}
<ol class="steps">${pr.steps
      .map((s, i) => `<li class="card"><span class="n" aria-hidden="true">${pad2(i)}</span><div><h3>${esc(s.title)}</h3>${p(s.body)}</div></li>`)
      .join("")}</ol></div></section>`;
  },

  comparison: ({ spec }, tone) => {
    const c = spec.comparison;
    if (c.layout === "cards") {
      const side = (label: string, key: "us" | "them", cls: string) =>
        `<div class="card${key === "us" ? " featured" : ""}"><h3 style="margin-bottom:16px">${esc(label)}</h3><ul class="plain">${c.rows
          .map((r) => `<li class="${cls}"><b style="color:var(--sec-ink)">${esc(r.point)}:</b> ${esc(r[key])}</li>`)
          .join("")}</ul></div>`;
      return `<section class="s ${tone}"><div class="wrap">${heading(c.eyebrow, c.headline)}<div class="grid g2">${side(c.us_label, "us", "tick")}${side(c.them_label, "them", "cross")}</div></div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap narrow">${heading(c.eyebrow, c.headline, "", true)}
<table class="compare"><thead><tr><th scope="col"><span class="sr"></span></th><th scope="col" class="us">${esc(c.us_label)}</th><th scope="col">${esc(c.them_label)}</th></tr></thead>
<tbody>${c.rows.map((r) => `<tr><th scope="row">${esc(r.point)}</th><td class="us">${esc(r.us)}</td><td>${esc(r.them)}</td></tr>`).join("")}</tbody></table>
</div></section>`;
  },

  pricing: ({ spec, cta }, tone) => {
    const pr = spec.pricing;
    const plan = (x: PageSpec["pricing"]["plans"][number], wide: boolean) => {
      const top = `<h3>${esc(x.name)}</h3><div class="price">${esc(x.price)}</div>${p(x.cadence, "cadence")}`;
      const list = `<ul class="plain">${x.points.map((pt) => `<li class="tick">${esc(pt)}</li>`).join("")}</ul>`;
      return wide
        ? `<div class="card plan featured plan-wide"><div>${top}</div><div>${list}${cta}</div></div>`
        : `<div class="card plan${x.featured ? " featured" : ""}">${top}${list}${cta}</div>`;
    };
    const body =
      pr.layout === "single" && pr.plans[0]
        ? `<div style="margin-top:36px">${plan(pr.plans[0], true)}</div>`
        : `<div class="grid${pr.plans.length === 3 ? " g3" : pr.plans.length === 2 ? " g2" : ""}${pr.plans.length === 1 ? " narrow" : ""}" style="${pr.plans.length === 1 ? "margin-left:auto;margin-right:auto;max-width:460px" : ""}">${pr.plans.map((x) => plan(x, false)).join("")}</div>`;
    return `<section class="s ${tone}"><div class="wrap">${heading(pr.eyebrow, pr.headline, pr.intro, true)}${body}</div></section>`;
  },

  guarantee: ({ spec, cta }, tone) => {
    const g = spec.guarantee;
    const fine = when(
      g.fine_print.length,
      `<div class="fine"><h3>What this does not cover</h3><ul>${g.fine_print.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`,
    );
    if (g.layout === "seal" && g.cards[0]) {
      const [lead, ...rest] = g.cards;
      return `<section class="s ${tone}"><div class="wrap">${heading(g.eyebrow, g.headline, g.intro, true)}
<div class="seal"><span class="mark" aria-hidden="true">&#10003;</span><h3>${esc(lead.title)}</h3>${p(lead.body)}</div>
${when(rest.length, cards(rest, { cls: "promise" }))}${fine}<div class="cta center">${cta}</div></div></section>`;
    }
    if (g.layout === "split") {
      return `<section class="s ${tone}"><div class="wrap">${heading(g.eyebrow, g.headline, g.intro)}
<div class="split" style="margin-top:36px"><div class="grid" style="margin-top:0">${g.cards
        .map((c) => `<div class="card promise"><h3>${esc(c.title)}</h3>${p(c.body)}</div>`)
        .join("")}</div><div>${fine.replace('class="fine"', 'class="fine" style="margin-top:0"')}</div></div>
<div class="cta center">${cta}</div></div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap">${heading(g.eyebrow, g.headline, g.intro)}
${cards(g.cards, { cls: "promise" })}${fine}<div class="cta center">${cta}</div></div></section>`;
  },

  objection: ({ spec }, tone) => {
    const o = spec.objection;
    if (o.layout === "split") {
      return `<section class="s ${tone}"><div class="wrap split mid">
<p class="quote" style="margin:0">${esc(o.quote)}</p>
<div>${when(o.headline, `<h2>${esc(o.headline)}</h2>`)}${p(o.body, "answer")}</div>
</div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap narrow center">
<p class="quote">${esc(o.quote)}</p>${when(o.headline, `<h2>${esc(o.headline)}</h2>`)}${p(o.body, "answer")}
</div></section>`;
  },

  testimonials: ({ spec }, tone) => {
    const t = spec.testimonials;
    const review = (r: PageSpec["testimonials"]["items"][number], cls = "") =>
      `<figure class="card review${cls ? ` ${cls}` : ""}"><blockquote>${esc(r.quote)}</blockquote><figcaption>${esc(r.name)}${when(r.detail, `<span>${esc(r.detail)}</span>`)}</figcaption></figure>`;
    let body: string;
    if (t.layout === "featured" && t.items.length > 1) {
      const [lead, ...rest] = t.items;
      body = `<div class="grid" style="margin-top:36px">${review(lead!, "lead")}</div><div class="${gridClass(rest.length)}" style="margin-top:16px">${rest.map((r) => review(r)).join("")}</div>`;
    } else if (t.layout === "wall") {
      body = `<div class="wall">${t.items.map((r) => review(r)).join("")}</div>`;
    } else {
      body = `<div class="${gridClass(t.items.length)}">${t.items.map((r) => review(r)).join("")}</div>`;
    }
    return `<section class="s ${tone}"><div class="wrap">${when(t.headline, `<h2 class="center">${esc(t.headline)}</h2>`)}${body}</div></section>`;
  },

  about: ({ spec }, tone) => {
    const a = spec.about;
    const facts = when(a.facts.length, `<ul class="factlist card">${a.facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`);
    const prose = `<div class="prose">${a.paragraphs.map((x) => `<p>${esc(x)}</p>`).join("")}</div>${when(a.signoff, `<p class="signoff">${esc(a.signoff)}</p>`)}`;
    if (a.layout === "letter") {
      return `<section class="s ${tone}"><div class="wrap narrow">${heading(a.eyebrow, a.headline)}${prose}${when(facts, `<div style="margin-top:28px">${facts}</div>`)}</div></section>`;
    }
    if (a.layout === "card") {
      return `<section class="s ${tone}"><div class="wrap narrow"><div class="card" style="padding:clamp(24px,5vw,44px)">${heading(a.eyebrow, a.headline)}${prose}${when(
        a.facts.length,
        `<ul class="factlist" style="padding:24px 0 0">${a.facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>`,
      )}</div></div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap split">
<div>${heading(a.eyebrow, a.headline)}${prose}</div><div>${facts}</div>
</div></section>`;
  },

  cta_band: ({ spec, cta }, tone) => {
    const b = spec.cta_band;
    return `<section class="band ${tone}" style="background:var(--sec-bg);color:var(--sec-body)"><div class="wrap narrow">
<h2>${esc(b.headline)}</h2>${p(b.line, "line")}<div class="cta">${cta}</div>
</div></section>`;
  },

  contact: ({ spec, identity }, tone) => {
    const c = spec.contact;
    const channels = contactChannels(identity);
    const list = channels.map((ch) => `<div class="card channel"><span class="label">${esc(ch.label)}</span>${ch.html}</div>`).join("");
    if (c.layout === "split") {
      return `<section class="s ${tone}"><div class="wrap split">
<div>${heading(c.eyebrow, c.headline, c.body)}</div><div class="grid" style="margin-top:0">${list}</div>
</div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap">${heading(c.eyebrow, c.headline, c.body)}<div class="${gridClass(channels.length)}">${list}</div></div></section>`;
  },

  faq: ({ spec }, tone) => {
    const f = spec.faq;
    if (f.layout === "columns") {
      return `<section class="s ${tone}"><div class="wrap"><h2 class="center">${esc(f.headline || "Questions")}</h2>
<div class="grid g2" style="gap:36px 48px">${f.items.map((q) => `<div class="qa"><h3>${esc(q.question)}</h3><p>${esc(q.answer)}</p></div>`).join("")}</div></div></section>`;
    }
    return `<section class="s ${tone}"><div class="wrap narrow"><h2 class="center">${esc(f.headline || "Questions")}</h2>
<div class="faq">${f.items.map((q) => `<details><summary>${esc(q.question)}</summary><div class="a"><p>${esc(q.answer)}</p></div></details>`).join("")}</div>
</div></section>`;
  },

  final_cta: ({ spec, cta }, tone) => {
    const c = spec.final_cta;
    const inner = `<h2>${esc(c.headline)}</h2>${when(c.lines.length, `<p class="lines">${c.lines.map((l) => `<span>${esc(l)}</span>`).join("")}</p>`)}<div class="cta">${cta}</div>${p(c.micro, "micro")}`;
    if (c.layout === "card") {
      return `<section class="s close ${tone}"><div class="wrap"><div class="card close-card">${inner}</div></div></section>`;
    }
    return `<section class="s close ${tone}"><div class="wrap">${inner}</div></section>`;
  },
};

/** Which tone each section sits in. Body sections alternate; bands and closes are fixed. */
function tones(spec: PageSpec): string[] {
  const heroTone = { light: "tone-base", dark: "tone-dark", accent: "tone-accent" }[spec.theme.hero_tone];
  let alt = 0;
  return spec.order.map((kind) => {
    if (kind === "hero") return heroTone;
    if (kind === "fact_strip") {
      if (spec.fact_strip.layout === "tiles") return alt++ % 2 === 0 ? "tone-alt" : "tone-base";
      return heroTone === "tone-dark" ? "tone-accent" : "tone-dark";
    }
    if (kind === "cta_band") return spec.cta_band.layout === "accent" ? "tone-accent" : "tone-dark";
    if (kind === "final_cta") {
      return spec.final_cta.layout === "accent" ? "tone-accent" : spec.final_cta.layout === "card" ? "tone-alt" : "tone-dark";
    }
    return alt++ % 2 === 0 ? "tone-alt" : "tone-base";
  });
}

function footer(spec: PageSpec, identity: ClientIdentity): string {
  const lines = contactChannels(identity).map((c) => `${esc(c.label)}: ${c.html}`);
  return `<footer><div class="wrap">
<p class="name">${esc(identity.businessName)}</p>
${when(lines.length, `<p>${lines.join(" &nbsp;·&nbsp; ")}</p>`)}
${p(spec.footer.disclaimer, "disclaimer")}
</div></footer>`;
}

// ---------------------------------------------------------------------------
// The page, and the spec carried inside it
// ---------------------------------------------------------------------------

/**
 * The spec rides along in an HTML comment so the reviser can edit words and
 * re-render, instead of hand-editing generated markup. Base64 and hex cannot
 * contain "--", so the comment cannot be closed early.
 *
 * It carries a fingerprint of the HTML it rendered. The console can change a
 * page's HTML without going through a spec — "Edit page", an uploaded file,
 * "Add lead form" — and re-rendering from the spec after that would silently
 * throw those changes away. So a spec only counts while the HTML around it is
 * exactly what it produced.
 */
const SPEC_COMMENT = new RegExp(`\\n?<!-- ${SPEC_MARKER}([0-9a-f]{64}):([A-Za-z0-9+/=]+) -->`);

function fingerprint(html: string): string {
  return createHash("sha256").update(html, "utf8").digest("hex");
}

function embedSpec(html: string, spec: PageSpec): string {
  const comment = `<!-- ${SPEC_MARKER}${fingerprint(html)}:${Buffer.from(JSON.stringify(spec), "utf8").toString("base64")} -->`;
  return html.replace(/<\/body>/, `${comment}\n</body>`);
}

function decode(payload: string | undefined): PageSpec | null {
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64").toString("utf8")) as PageSpec;
  } catch {
    return null;
  }
}

/** The spec a page was rendered from, or null if there is none or the HTML has changed since. */
export function extractSpec(html: string): PageSpec | null {
  const [, hash, payload] = html.match(SPEC_COMMENT) ?? [];
  if (!hash || !payload) return null;
  if (fingerprint(html.replace(SPEC_COMMENT, "")) !== hash) return null;
  return decode(payload);
}

/**
 * The spec a page was rendered from, even if the HTML was edited since. Only
 * for reading things the edit cannot have changed — the theme a client's
 * pages share — never for re-rendering.
 */
export function readEmbeddedSpec(html: string): PageSpec | null {
  const [, , payload] = html.match(SPEC_COMMENT) ?? [];
  return decode(payload);
}

const DATA_URI = /data:(font\/woff2|image\/(?:webp|jpeg|png));base64,[A-Za-z0-9+/=]+/g;

/**
 * Swap embedded fonts and photos for short tokens before a page is shown to a
 * model, and put them back afterwards. They are tens or hundreds of kilobytes
 * of base64 that no finding could ever be about, and a model asked to copy
 * them back out would be paying for — and risking corrupting — every byte.
 */
export function shrinkEmbeddedFonts(html: string): { html: string; restore: (revised: string) => string } {
  const blobs: string[] = [];
  const small = html.replace(DATA_URI, (m, type: string) => `data:${type};AA_BLOB_${blobs.push(m) - 1}`);
  return {
    html: small,
    restore: (revised) =>
      revised.replace(/data:(?:font\/woff2|image\/(?:webp|jpeg|png));AA_BLOB_(\d+)/g, (m, i) => blobs[Number(i)] ?? m),
  };
}

export function renderPage(spec: PageSpec, ctx: RenderContext): string {
  const href = ctaHref(spec.cta.target, ctx.identity);
  // pageSpecProblems refuses an unavailable target before we get here; this is
  // the belt to that brace, so a page never ships a dead button.
  if (!href) throw new Error(`CTA target "${spec.cta.target}" has no value on file.`);

  const theme: ResolvedTheme = resolveTheme(spec.theme, ctx.brand);
  const c: Ctx = { spec, cta: button(spec.cta.label, href), images: ctx.images ?? {}, identity: ctx.identity };
  const sectionTones = tones(spec);
  const body = spec.order.map((kind, i) => SECTIONS[kind](c, sectionTones[i]!)).join("\n");
  const custom = sanitizeCustomCss(ctx.customCss);

  const html = `<!doctype html>
<html lang="${esc(ctx.meta.lang ?? "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(ctx.meta.title)}</title>
<meta name="description" content="${esc(ctx.meta.description)}">
<meta name="theme-color" content="${theme.palette.band}">
<style>${theme.fonts.faces}
${themeVariables(theme)}
${BASE_CSS}${custom ? `\n/* client stylesheet */\n${custom}` : ""}</style>
</head>
<body class="${themeBodyClasses(theme)}">
<header class="topbar"><div class="wrap"><span class="wordmark">${esc(ctx.identity.businessName)}</span></div></header>
<main>
${body}
</main>
${footer(spec, ctx.identity)}
</body>
</html>`;
  return embedSpec(html, spec);
}

/** What the brand profile overrode in the agent's theme choices, for the operator's notes. */
export function themeNotes(spec: PageSpec, brand: BrandProfile | null): string[] {
  return resolveTheme(spec.theme, brand).notes;
}
