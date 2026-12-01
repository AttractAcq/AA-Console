// The brand a local video renders in.
//
// Videos and landing pages share one theme system (agents/landing_page/acq/
// theme.ts): brand-profile colours and library fonts are forced, the rest of
// the look comes from the client's most recent template page, or the house
// theme when there is none. So a client's reels and pages match.
//
// The scene stage (video-render/code-video/scene-stage.mjs) reads the same CSS
// custom properties the page template does.

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadBrandProfile, type BrandProfile } from "../agents/creative_build/brand.js";
import { loadIdentity, type ClientIdentity } from "../agents/identity.js";
import { loadUsableProof } from "../agents/proof.js";
import { loadProofImages } from "../agents/landing_page/acq/proof-images.js";
import { readEmbeddedSpec } from "../agents/landing_page/acq/render.js";
import { HOUSE_THEME, resolveTheme, themeVariables, type ThemeSpec } from "../agents/landing_page/acq/theme.js";
import { isVoiceId, type VoiceId } from "./voices.js";

export interface VideoTheme {
  /** @font-face rules and :root custom properties for the scene stage. */
  css: string;
  businessName: string;
  /** The contact line on the end card, from identity on file only. */
  ctaLine: string | null;
}

export function ctaLineFor(identity: ClientIdentity): string | null {
  if (identity.whatsapp) return `WhatsApp ${identity.whatsapp}`;
  if (identity.website) return identity.website.replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (identity.phone) return identity.phone;
  return null;
}

export function videoThemeFor(brand: BrandProfile | null, choice: ThemeSpec | null, identity: ClientIdentity): VideoTheme {
  const theme = resolveTheme(choice ?? HOUSE_THEME, brand);
  return {
    css: `${theme.fonts.faces}\n${themeVariables(theme)}`,
    businessName: identity.businessName,
    ctaLine: ctaLineFor(identity),
  };
}

/** The proof references a storyboard cites, from any scene. */
export function citedProofRefs(storyboard: unknown): string[] {
  const scenes = (storyboard as { scenes?: Array<{ proof_ref?: unknown }> } | null)?.scenes;
  if (!Array.isArray(scenes)) return [];
  return [...new Set(scenes.map((s) => (typeof s?.proof_ref === "string" ? s.proof_ref.trim() : "")).filter(Boolean))];
}

/**
 * Everything the worker needs beyond the approved brief: the client's theme
 * and the cleared proof photos its storyboard cites, as data URIs.
 */
export async function loadVideoRenderContext(
  sb: SupabaseClient,
  clientId: string,
  briefId: string,
): Promise<{ theme: VideoTheme; images: Record<string, string>; voice: VoiceId | null }> {
  const [{ data: brief }, { data: client }, brand, { data: pages }] = await Promise.all([
    sb.from("client_briefs").select("video_storyboard").eq("id", briefId).eq("client_id", clientId).maybeSingle(),
    sb.from("clients").select("name").eq("id", clientId).maybeSingle(),
    loadBrandProfile(sb, clientId),
    sb.from("client_pages").select("html").eq("client_id", clientId).not("html", "is", null)
      .order("built_at", { ascending: false, nullsFirst: false }).limit(3),
  ]);
  const identity = await loadIdentity(sb, clientId, (client?.name as string | undefined) ?? "");

  let choice: ThemeSpec | null = null;
  for (const row of (pages ?? []) as { html: string | null }[]) {
    const theme = row.html ? readEmbeddedSpec(row.html)?.theme : null;
    if (theme) { choice = theme; break; }
  }

  const refs = citedProofRefs(brief?.video_storyboard);
  let images: Record<string, string> = {};
  if (refs.length) {
    const cleared = (await loadUsableProof(sb, clientId)).filter((p) => p.ref_number && refs.includes(p.ref_number));
    const loaded = await loadProofImages(sb, cleared);
    images = Object.fromEntries(Object.values(loaded).map((image) => [image.ref, image.src]));
  }

  // The client's default narrator, when the brand profile names one from the
  // library. A storyboard can still choose another for one video.
  const { data: profile } = await sb.from("client_brand_profiles").select("narrator_voice_id").eq("client_id", clientId).maybeSingle();
  const voice = isVoiceId(profile?.narrator_voice_id) ? profile.narrator_voice_id : null;
  return { theme: videoThemeFor(brand, choice, identity), images, voice };
}
