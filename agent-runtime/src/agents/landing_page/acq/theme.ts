// A business's look, as the page template understands it.
//
// The layout system (sections, word budgets, one action, proof over prose) is
// the same for every client. The skin is not: colours, typefaces, corner
// radius, borders, shadows, button shape, label style and spacing all come from
// the brand. Two sources feed it, in strict precedence:
//
//   1. The brand profile on file. Hex colours and a library typeface named
//      there are FORCED — the agent cannot override them, because a page in the
//      wrong colours is the wrong client's page.
//   2. The agent's theme choices, from closed lists, for everything a profile
//      does not record (shape, weight of borders, button style, mood of the
//      surfaces). It reads the brand's mood, never-do list and industry.
//
// Every colour the page uses is derived here, in code, and checked for
// contrast, so a pale brand accent never produces unreadable text.

import type { BrandProfile } from "../../creative_build/brand.js";
import { FONT_IDS, FONT_LIBRARY, matchBrandFont, planFonts, type FontId, type FontPlan } from "./font-library.js";

export const THEME_CHOICES = {
  radius: ["sharp", "soft", "round"],
  border: ["none", "hairline", "bold"],
  shadow: ["none", "soft", "lifted"],
  button: ["solid", "pill", "outline", "offset"],
  button_case: ["upper", "sentence"],
  heading_case: ["sentence", "upper"],
  surface: ["light", "warm", "cool", "tinted", "dark"],
  hero_tone: ["light", "dark", "accent"],
  eyebrow: ["text", "pill", "rule"],
  density: ["airy", "compact"],
} as const;

type Choice<K extends keyof typeof THEME_CHOICES> = (typeof THEME_CHOICES)[K][number];

export interface ThemeSpec {
  heading_font: FontId;
  body_font: FontId;
  radius: Choice<"radius">;
  border: Choice<"border">;
  shadow: Choice<"shadow">;
  button: Choice<"button">;
  button_case: Choice<"button_case">;
  heading_case: Choice<"heading_case">;
  surface: Choice<"surface">;
  hero_tone: Choice<"hero_tone">;
  eyebrow: Choice<"eyebrow">;
  density: Choice<"density">;
}

const en = (values: readonly string[], description: string) => ({ type: "string", enum: [...values], description });

export const THEME_SCHEMA = {
  type: "object",
  description:
    "The page's skin. Brand colours and any library typeface named in the brand profile are applied automatically and override these; choose everything else to fit the brand.",
  properties: {
    heading_font: en(FONT_IDS, "Typeface for headlines and buttons, from the font library."),
    body_font: en(FONT_IDS, "Typeface for paragraphs. Must be one marked as fine for body text."),
    radius: en(THEME_CHOICES.radius, "Corner shape: sharp 0px, soft 12px, round 22px."),
    border: en(THEME_CHOICES.border, "Card and panel borders: none, a hairline, or a bold 2px ink line."),
    shadow: en(THEME_CHOICES.shadow, "Depth on cards and the hero visual."),
    button: en(THEME_CHOICES.button, "solid, pill (fully rounded), outline, or offset (hard ink shadow, poster/neo-brutal)."),
    button_case: en(THEME_CHOICES.button_case, "Button text in capitals or as written."),
    heading_case: en(THEME_CHOICES.heading_case, "Headlines as written, or set in capitals (best with condensed/display faces)."),
    surface: en(THEME_CHOICES.surface, "Background family for body sections: light (white/grey), warm (cream/sand), cool (blue-grey), tinted (a whisper of the accent), dark."),
    hero_tone: en(THEME_CHOICES.hero_tone, "The hero's background: light, dark ink, or the accent colour."),
    eyebrow: en(THEME_CHOICES.eyebrow, "Section labels as plain coloured text, a tinted pill, or text after a short rule."),
    density: en(THEME_CHOICES.density, "Vertical spacing: airy for premium and considered purchases, compact for direct, busy offers."),
  },
  required: [
    "heading_font",
    "body_font",
    "radius",
    "border",
    "shadow",
    "button",
    "button_case",
    "heading_case",
    "surface",
    "hero_tone",
    "eyebrow",
    "density",
  ],
  additionalProperties: false,
};

/** acquisition.com's own skin: the default when nothing else is known. */
export const HOUSE_THEME: ThemeSpec = {
  heading_font: "poppins",
  body_font: "poppins",
  radius: "soft",
  border: "hairline",
  shadow: "soft",
  button: "solid",
  button_case: "upper",
  heading_case: "sentence",
  surface: "warm",
  hero_tone: "light",
  eyebrow: "text",
  density: "airy",
};

export const DEFAULT_ACCENT = "#6f00ff";

// ---------------------------------------------------------------------------
// Colour maths
// ---------------------------------------------------------------------------

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function validHex(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!HEX.test(v)) return null;
  const h = v.slice(1);
  return `#${(h.length === 3 ? h.replace(/./g, (c) => c + c) : h).toLowerCase()}`;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

/** a mixed toward b by t (0 = a, 1 = b). */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return toHex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * t) as [number, number, number]);
}

export function luminance(hex: string): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const rgba = (hex: string, alpha: number) => {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
};

/** Whichever of the candidates reads best on the background. */
function bestOn(bg: string, ...candidates: string[]): string {
  return candidates.reduce((a, b) => (contrast(b, bg) > contrast(a, bg) ? b : a));
}

/** The colour, pushed toward light or dark until it reaches the ratio on bg (or as close as it gets). */
function readableOn(color: string, bg: string, ratio: number): string {
  if (contrast(color, bg) >= ratio) return color;
  const toward = luminance(bg) > 0.4 ? "#000000" : "#ffffff";
  for (let t = 0.1; t <= 1; t += 0.1) {
    const c = mix(color, toward, t);
    if (contrast(c, bg) >= ratio) return c;
  }
  return toward;
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

export interface Palette {
  accent: string;
  onAccent: string;
  onAccentSoft: string;
  accentTint: string;
  /** The accent where it is used as text on the page background. */
  accentText: string;
  /** Accent too pale to be text: highlights become a marker stripe instead. */
  markerHighlight: boolean;
  bg: string;
  bgAlt: string;
  card: string;
  ink: string;
  body: string;
  muted: string;
  line: string;
  band: string;
  bandInk: string;
  bandBody: string;
  bandMuted: string;
  bandCard: string;
  bandLine: string;
  accentOnBand: string;
  shadowColor: string;
  dark: boolean;
}

export interface ResolvedTheme {
  spec: ThemeSpec;
  palette: Palette;
  fonts: FontPlan;
  /** What the brand profile overrode, for the operator. */
  notes: string[];
}

const SURFACES: Record<Exclude<ThemeSpec["surface"], "tinted">, { bg: string; alt: string }> = {
  light: { bg: "#ffffff", alt: "#f6f7fa" },
  warm: { bg: "#fbf8f1", alt: "#f4eedf" },
  cool: { bg: "#f6f8fb", alt: "#eaeff6" },
  dark: { bg: "#0e1016", alt: "#161922" },
};

export function resolveTheme(choice: ThemeSpec, brand: BrandProfile | null): ResolvedTheme {
  const notes: string[] = [];
  const spec: ThemeSpec = { ...choice };

  // Typefaces: a library font named on the profile wins.
  const brandHeading = matchBrandFont(brand?.font_heading);
  if (brandHeading && brandHeading !== spec.heading_font) {
    notes.push(`Headings set in ${FONT_LIBRARY[brandHeading].family} from the brand profile.`);
    spec.heading_font = brandHeading;
  } else if (brand?.font_heading && !brandHeading) {
    notes.push(`Brand heading font "${brand.font_heading}" is not in the page font library; ${FONT_LIBRARY[spec.heading_font].family} stands in.`);
  }
  const brandBody = matchBrandFont(brand?.font_body);
  if (brandBody && FONT_LIBRARY[brandBody].body && brandBody !== spec.body_font) {
    notes.push(`Body set in ${FONT_LIBRARY[brandBody].family} from the brand profile.`);
    spec.body_font = brandBody;
  } else if (brand?.font_body && !brandBody) {
    notes.push(`Brand body font "${brand.font_body}" is not in the page font library; ${FONT_LIBRARY[spec.body_font].family} stands in.`);
  }
  if (!FONT_LIBRARY[spec.body_font].body) {
    // A display face cannot set paragraphs; the heading font pairs with Inter.
    spec.body_font = FONT_LIBRARY[spec.heading_font].body ? spec.heading_font : "inter";
  }

  // Colours: hex on the profile wins.
  const accent = validHex(brand?.colour_accent) ?? validHex(brand?.colour_primary) ?? DEFAULT_ACCENT;
  const secondary = validHex(brand?.colour_secondary);
  const brandBg = validHex(brand?.colour_background);

  let bg: string;
  let bgAlt: string;
  if (brandBg) {
    bg = brandBg;
    const darkBg = luminance(bg) < 0.18;
    bgAlt = mix(bg, darkBg ? "#ffffff" : "#000000", darkBg ? 0.06 : 0.035);
    if ((spec.surface === "dark") !== darkBg) notes.push("Page background taken from the brand profile.");
  } else if (spec.surface === "tinted") {
    bg = mix("#ffffff", accent, 0.045);
    bgAlt = mix("#ffffff", accent, 0.1);
  } else {
    bg = SURFACES[spec.surface].bg;
    bgAlt = SURFACES[spec.surface].alt;
  }
  const dark = luminance(bg) < 0.18;

  const brandInk = validHex(brand?.colour_text);
  const defaultInk = dark ? "#f4f5f7" : "#131628";
  let ink = defaultInk;
  if (brandInk) {
    if (contrast(brandInk, bg) >= 7) ink = brandInk;
    else notes.push(`Brand text colour ${brandInk} is too faint on this background; ${defaultInk} used instead.`);
  }

  const card = dark ? mix(bg, "#ffffff", 0.06) : luminance(bg) > 0.97 ? "#f7f7fa" : "#ffffff";
  const onAccent = bestOn(accent, "#ffffff", "#131628");
  const accentText = readableOn(accent, bg, 3);
  const markerHighlight = contrast(accent, bg) < 3;

  const band = secondary && luminance(secondary) < 0.08 ? secondary : dark ? mix(bg, "#000000", 0.4) : mix(ink, "#000000", 0.1);
  const bandInk = bestOn(band, "#ffffff", "#131628");

  return {
    spec,
    notes,
    fonts: planFonts(spec.heading_font, spec.body_font),
    palette: {
      accent,
      onAccent,
      onAccentSoft: mix(onAccent, accent, 0.18),
      accentTint: mix(bg, accent, dark ? 0.2 : 0.11),
      accentText,
      markerHighlight,
      bg,
      bgAlt,
      card,
      ink,
      body: mix(ink, bg, 0.22),
      muted: mix(ink, bg, 0.42),
      line: mix(ink, bg, 0.86),
      band,
      bandInk,
      bandBody: mix(bandInk, band, 0.2),
      bandMuted: mix(bandInk, band, 0.4),
      bandCard: mix(band, bandInk, 0.07),
      bandLine: mix(band, bandInk, 0.16),
      accentOnBand: readableOn(accent, band, 3),
      shadowColor: dark ? "#000000" : ink,
      dark,
    },
  };
}

/** Problems with a theme choice the schema cannot express. */
export function themeProblems(spec: ThemeSpec): string[] {
  const problems: string[] = [];
  if (!FONT_LIBRARY[spec.body_font]?.body) {
    problems.push(`theme.body_font "${spec.body_font}" is a headings-only face. Choose one marked fine for body text.`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// CSS custom properties and body classes
// ---------------------------------------------------------------------------

const RADIUS = { sharp: ["0px", "0px"], soft: ["12px", "12px"], round: ["22px", "999px"] } as const;

export function themeVariables(theme: ResolvedTheme): string {
  const p = theme.palette;
  const s = theme.spec;
  const [radius, radiusLarge] = RADIUS[s.radius];
  const btnRadius = s.button === "pill" ? "999px" : s.button === "offset" ? (s.radius === "sharp" ? "0px" : "8px") : radius;
  const shadow =
    s.shadow === "none"
      ? "none"
      : s.shadow === "soft"
        ? `0 10px 30px ${rgba(p.shadowColor, p.dark ? 0.35 : 0.08)}`
        : `0 22px 48px ${rgba(p.shadowColor, p.dark ? 0.5 : 0.18)}`;
  const glow = s.shadow === "none" ? "none" : `0 8px 24px ${rgba(p.accent, 0.3)}`;
  const borderWidth = s.border === "none" ? "0px" : s.border === "hairline" ? "1px" : "2px";
  const pad = s.density === "airy" ? "clamp(64px,10vw,104px)" : "clamp(44px,7vw,68px)";

  return `:root{
--accent:${p.accent};--on-accent:${p.onAccent};--on-accent-soft:${p.onAccentSoft};--accent-tint:${p.accentTint};--accent-text:${p.accentText};
--bg:${p.bg};--bg-alt:${p.bgAlt};--card:${p.card};--ink:${p.ink};--body:${p.body};--muted:${p.muted};--line:${p.line};
--band:${p.band};--band-ink:${p.bandInk};--band-body:${p.bandBody};--band-muted:${p.bandMuted};--band-card:${p.bandCard};--band-line:${p.bandLine};--accent-on-band:${p.accentOnBand};
--radius:${radius};--radius-lg:${radiusLarge === "999px" ? "28px" : radiusLarge};--btn-radius:${btnRadius};
--shadow:${shadow};--glow:${glow};--bw:${borderWidth};--pad:${pad};
--font-head:${theme.fonts.headingFamily};--font-body:${theme.fonts.bodyFamily};
--w-head:${theme.fonts.headingWeight};--w-body:${theme.fonts.bodyWeight};--w-strong:${theme.fonts.strongWeight};--head-scale:${theme.fonts.headingScale};
}`;
}

export function themeBodyClasses(theme: ResolvedTheme): string {
  const s = theme.spec;
  return [
    `btn-${s.button}`,
    `btn-${s.button_case}`,
    `head-${s.heading_case}`,
    `border-${s.border}`,
    `eyebrow-${s.eyebrow}`,
    theme.palette.markerHighlight ? "hl-marker" : "hl-text",
    theme.palette.dark ? "is-dark" : "is-light",
  ].join(" ");
}
