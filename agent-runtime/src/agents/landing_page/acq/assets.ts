// What a page build needs beyond the words: the client's proof photos, their
// own stylesheet, and the theme their other pages already wear.
//
// Shared by the builder and the reviser so a revision re-renders with exactly
// what a fresh build would have had.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { BrandProfile } from "../../creative_build/brand.js";
import type { ProofRecord } from "../../proof.js";
import { FONT_LIBRARY, matchBrandFont } from "./font-library.js";
import { loadProofImages, type ProofImage } from "./proof-images.js";
import { readEmbeddedSpec } from "./render.js";
import { validHex, type ThemeSpec } from "./theme.js";

export interface PageAssets {
  images: Record<string, ProofImage>;
  customCss: string | null;
  /** The theme of this client's most recent template-built page, so a client's pages match. */
  siblingTheme: ThemeSpec | null;
}

export async function loadPageAssets(
  sb: SupabaseClient,
  clientId: string,
  pageId: string,
  proof: ProofRecord[],
): Promise<PageAssets> {
  const [images, { data: brandRow }, { data: siblings }] = await Promise.all([
    loadProofImages(sb, proof),
    sb.from("client_brand_profiles").select("custom_css").eq("client_id", clientId).maybeSingle(),
    sb
      .from("client_pages")
      .select("html")
      .eq("client_id", clientId)
      .neq("id", pageId)
      .not("html", "is", null)
      .order("built_at", { ascending: false, nullsFirst: false })
      .limit(3),
  ]);
  let siblingTheme: ThemeSpec | null = null;
  for (const row of (siblings ?? []) as { html: string | null }[]) {
    const theme = row.html ? readEmbeddedSpec(row.html)?.theme : null;
    if (theme) {
      siblingTheme = theme;
      break;
    }
  }
  return {
    images,
    customCss: (brandRow?.custom_css as string | null | undefined) ?? null,
    siblingTheme,
  };
}

/** The brand as the theme chooser needs to see it: what is fixed, and what is left to choose. */
export function brandThemeBlock(brand: BrandProfile | null, sibling: ThemeSpec | null): string {
  const lines: string[] = ["BRAND ON FILE — applied to the page automatically"];
  const colour = (label: string, v: string | null | undefined) => {
    const hex = validHex(v);
    if (hex) lines.push(`- ${label}: ${hex}`);
  };
  colour("Accent (buttons, highlights)", brand?.colour_accent ?? brand?.colour_primary);
  colour("Secondary", brand?.colour_secondary);
  colour("Page background", brand?.colour_background);
  colour("Text", brand?.colour_text);
  const font = (label: string, name: string | null | undefined) => {
    if (!name) return;
    const id = matchBrandFont(name);
    lines.push(
      id
        ? `- ${label}: ${name} → ${FONT_LIBRARY[id].family} (in the library; applied automatically)`
        : `- ${label}: ${name} → NOT in the library. Choose the closest voice from the font library.`,
    );
  };
  font("Heading font", brand?.font_heading);
  font("Body font", brand?.font_body);
  if (lines.length === 1) lines.push("- Nothing on file. Choose a palette-free theme; the house accent will be used.");
  if (brand?.mood) lines.push(`- Mood: ${brand.mood}`);
  if (brand?.imagery_style) lines.push(`- Imagery style: ${brand.imagery_style}`);
  if (brand?.never_do) lines.push(`- Never, for this brand: ${brand.never_do}`);
  if (sibling) {
    lines.push(
      "",
      "THIS CLIENT'S OTHER PAGES ALREADY USE THIS THEME — reuse it exactly so their pages look like one business, unless the brief asks for a different look:",
      JSON.stringify(sibling),
    );
  }
  return lines.join("\n");
}
