// The typefaces a page can be set in.
//
// Pages may not fetch anything over the network, so a brand's typeface has to
// travel inside the page. This is the set that can: eighteen OFL families
// covering the voices a business actually has — geometric and grotesk sans for
// most service businesses, condensed and display faces for trades and fitness,
// serifs for law, finance, hospitality and luxury, a rounded face for care and
// kids. A brand font on file that is in the library is used as-is; one that is
// not is mapped by the agent to the nearest voice here, and the gap is reported.
//
// A page embeds only the weights it uses from the two families it picks.

import { FONT_DATA } from "./font-data.generated.js";

export const FONT_IDS = [
  "inter",
  "poppins",
  "montserrat",
  "dm_sans",
  "manrope",
  "archivo",
  "space_grotesk",
  "plus_jakarta_sans",
  "outfit",
  "barlow",
  "oswald",
  "bebas_neue",
  "playfair_display",
  "dm_serif_display",
  "lora",
  "fraunces",
  "libre_baskerville",
  "nunito",
] as const;
export type FontId = (typeof FONT_IDS)[number];

export type FontVoice = "neutral" | "geometric" | "grotesk" | "condensed" | "display" | "serif" | "rounded";

export interface FontMeta {
  family: string;
  voice: FontVoice;
  /** Fine for paragraphs. Display faces are headings only. */
  body: boolean;
  /** The weight headings and buttons are set in. */
  headingWeight: number;
  /** Display and condensed faces read small at the same px size; this scales headings up. */
  headingScale: number;
  fallback: string;
  /** What a brand profile might call it. Compared lowercased with spaces, hyphens and quotes removed. */
  aliases: string[];
  /** One line for the agent: when this face fits. */
  suits: string;
}

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const CONDENSED = '"Arial Narrow", "Roboto Condensed", Impact, sans-serif';

export const FONT_LIBRARY: Record<FontId, FontMeta> = {
  inter: { family: "Inter", voice: "neutral", body: true, headingWeight: 800, headingScale: 1, fallback: SANS, aliases: ["inter", "interdisplay", "helvetica", "helveticaneue", "arial", "sfpro", "system"], suits: "neutral, modern, software and professional services" },
  poppins: { family: "Poppins", voice: "geometric", body: true, headingWeight: 700, headingScale: 1, fallback: SANS, aliases: ["poppins", "avenir", "avenirnext", "futura", "gotham", "proximanova"], suits: "friendly-confident direct response (the acquisition.com face)" },
  montserrat: { family: "Montserrat", voice: "geometric", body: true, headingWeight: 800, headingScale: 1, fallback: SANS, aliases: ["montserrat", "gothambold"], suits: "bold, wide, high-energy agencies, gyms, events" },
  dm_sans: { family: "DM Sans", voice: "neutral", body: true, headingWeight: 700, headingScale: 1, fallback: SANS, aliases: ["dmsans", "circular", "circularstd", "graphik"], suits: "clean, calm modern brands, clinics, consultancies" },
  manrope: { family: "Manrope", voice: "neutral", body: true, headingWeight: 800, headingScale: 1, fallback: SANS, aliases: ["manrope", "sora"], suits: "tech-forward, fintech, property" },
  archivo: { family: "Archivo", voice: "grotesk", body: true, headingWeight: 800, headingScale: 1, fallback: SANS, aliases: ["archivo", "archivoblack", "franklingothic", "libre franklin", "librefranklin"], suits: "sturdy, no-nonsense, trades and industrial" },
  space_grotesk: { family: "Space Grotesk", voice: "grotesk", body: true, headingWeight: 700, headingScale: 1, fallback: SANS, aliases: ["spacegrotesk", "spacemono", "grotesk"], suits: "technical, creative studios, engineering" },
  plus_jakarta_sans: { family: "Plus Jakarta Sans", voice: "neutral", body: true, headingWeight: 800, headingScale: 1, fallback: SANS, aliases: ["plusjakartasans", "jakarta", "satoshi", "generalsans"], suits: "premium modern, SaaS, design-led services" },
  outfit: { family: "Outfit", voice: "geometric", body: true, headingWeight: 700, headingScale: 1, fallback: SANS, aliases: ["outfit", "urbanist", "lexend"], suits: "soft geometric, lifestyle, wellness, beauty" },
  barlow: { family: "Barlow", voice: "grotesk", body: true, headingWeight: 800, headingScale: 1, fallback: SANS, aliases: ["barlow", "din", "dinpro", "rajdhani"], suits: "engineered, automotive, logistics, sport" },
  oswald: { family: "Oswald", voice: "condensed", body: false, headingWeight: 700, headingScale: 1.12, fallback: CONDENSED, aliases: ["oswald", "roboto condensed", "robotocondensed", "leaguegothic", "alternategothic"], suits: "loud condensed headlines, construction, fitness, motorsport" },
  bebas_neue: { family: "Bebas Neue", voice: "display", body: false, headingWeight: 400, headingScale: 1.3, fallback: CONDENSED, aliases: ["bebas", "bebasneue", "anton", "impact"], suits: "poster-style all-caps headlines, trades, gyms, barbers" },
  playfair_display: { family: "Playfair Display", voice: "serif", body: false, headingWeight: 700, headingScale: 1.02, fallback: SERIF, aliases: ["playfair", "playfairdisplay", "didot", "bodoni"], suits: "elegant high-contrast headlines, luxury, hospitality, beauty" },
  dm_serif_display: { family: "DM Serif Display", voice: "serif", body: false, headingWeight: 400, headingScale: 1.05, fallback: SERIF, aliases: ["dmserif", "dmserifdisplay", "recoleta", "cooper"], suits: "warm editorial headlines, food, interiors, boutique" },
  lora: { family: "Lora", voice: "serif", body: true, headingWeight: 700, headingScale: 1, fallback: SERIF, aliases: ["lora", "merriweather", "georgia", "garamond", "ebgaramond"], suits: "readable serif body, law, therapy, education" },
  fraunces: { family: "Fraunces", voice: "serif", body: true, headingWeight: 700, headingScale: 1, fallback: SERIF, aliases: ["fraunces", "sohne", "tiempos", "canela"], suits: "characterful soft serif, artisan, coffee, craft" },
  libre_baskerville: { family: "Libre Baskerville", voice: "serif", body: true, headingWeight: 700, headingScale: 0.95, fallback: SERIF, aliases: ["librebaskerville", "baskerville", "timesnewroman", "times"], suits: "traditional authority, law, finance, heritage" },
  nunito: { family: "Nunito", voice: "rounded", body: true, headingWeight: 800, headingScale: 1, fallback: SANS, aliases: ["nunito", "quicksand", "varelaround", "comfortaa"], suits: "warm rounded, childcare, care, pets, dental for families" },
};

const key = (s: string) => s.toLowerCase().replace(/["'\s_-]/g, "");

/**
 * The library font a brand profile names, or null. Reads the first family in a
 * CSS-style stack ("Archivo, Arial, sans-serif" → archivo).
 */
export function matchBrandFont(name: string | null | undefined): FontId | null {
  if (!name?.trim()) return null;
  const first = key(name.split(",")[0] ?? "");
  if (!first) return null;
  for (const id of FONT_IDS) {
    const meta = FONT_LIBRARY[id];
    if (key(meta.family) === first || meta.aliases.some((a) => key(a) === first)) return id;
  }
  return null;
}

function nearestWeight(id: FontId, wanted: number): number {
  const available = Object.keys(FONT_DATA[id] ?? {}).map(Number);
  if (available.length === 0) return wanted;
  return available.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a));
}

export interface FontPlan {
  headingFamily: string;
  bodyFamily: string;
  headingWeight: number;
  bodyWeight: number;
  strongWeight: number;
  headingScale: number;
  faces: string;
}

/** The @font-face rules and weights a page needs for one heading and one body face. */
export function planFonts(heading: FontId, body: FontId): FontPlan {
  const h = FONT_LIBRARY[heading];
  const b = FONT_LIBRARY[body];
  const headingWeight = nearestWeight(heading, h.headingWeight);
  const bodyWeight = nearestWeight(body, 400);
  const strongWeight = nearestWeight(body, 600);

  const wanted = new Map<string, Set<number>>();
  const want = (id: FontId, w: number) => {
    if (!wanted.has(id)) wanted.set(id, new Set());
    wanted.get(id)!.add(w);
  };
  want(heading, headingWeight);
  want(body, bodyWeight);
  want(body, strongWeight);

  const faces = [...wanted.entries()]
    .flatMap(([id, weights]) =>
      [...weights].map((w) => {
        const data = FONT_DATA[id]?.[w];
        if (!data) return "";
        return `@font-face{font-family:"${FONT_LIBRARY[id as FontId].family}";font-style:normal;font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${data}) format("woff2")}`;
      }),
    )
    .filter(Boolean)
    .join("\n");

  return {
    headingFamily: `"${h.family}", ${h.fallback}`,
    bodyFamily: `"${b.family}", ${b.fallback}`,
    headingWeight,
    bodyWeight,
    strongWeight,
    headingScale: h.headingScale,
    faces,
  };
}

/** The library as the agent reads it. */
export function fontMenu(): string {
  return FONT_IDS.map((id) => {
    const m = FONT_LIBRARY[id];
    return `- ${id}: ${m.family} (${m.voice}${m.body ? "" : ", headings only"}) — ${m.suits}`;
  }).join("\n");
}
