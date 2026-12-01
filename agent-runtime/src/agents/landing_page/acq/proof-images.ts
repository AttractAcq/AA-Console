// Cleared proof photos, ready to sit inside a page.
//
// "Less words, more proof": for a trade, a clinic or a salon the strongest
// thing a page can show is the work itself — the before and after, the
// finished job, the screenshot of the review. That proof already exists as
// client_proof_assets rows with a file in the private `proof` bucket, and
// usable_proof() only returns what has been cleared for use.
//
// Pages may not fetch anything, so each image is downscaled and embedded as a
// data URI. The agent sees only references and descriptions; it chooses which
// to show and writes captions, and the template places the pixels.

import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { logger } from "../../../logging/logger.js";
import type { ProofRecord } from "../../proof.js";

export interface ProofImage {
  ref: string;
  src: string;
  width: number;
  height: number;
  /** What the record says it shows, for the agent and as fallback alt text. */
  describe: string;
}

/** At most this many photos are prepared for one page; each is ~60–120 KB embedded. */
export const MAX_PAGE_IMAGES = 8;

export function isImageProof(p: ProofRecord): boolean {
  return Boolean(
    p.ref_number &&
      p.storage_path &&
      (p.media_type === "image" || (p.capture_file_mime ?? "").toLowerCase().startsWith("image/")),
  );
}

/** Downscale to fit 1200px and re-encode as WebP, so a phone photo does not ship at 6 MB. */
export async function toPageImage(bytes: Buffer): Promise<{ src: string; width: number; height: number }> {
  const { data, info } = await sharp(bytes)
    .rotate()
    .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 74 })
    .toBuffer({ resolveWithObject: true });
  return { src: `data:image/webp;base64,${data.toString("base64")}`, width: info.width, height: info.height };
}

export async function loadProofImages(
  sb: SupabaseClient,
  proof: ProofRecord[],
): Promise<Record<string, ProofImage>> {
  const out: Record<string, ProofImage> = {};
  for (const p of proof.filter(isImageProof).slice(0, MAX_PAGE_IMAGES)) {
    try {
      const { data, error } = await sb.storage.from("proof").download(p.storage_path!);
      if (error || !data) throw new Error(error?.message ?? "no file");
      const image = await toPageImage(Buffer.from(await data.arrayBuffer()));
      out[p.ref_number!] = {
        ref: p.ref_number!,
        ...image,
        describe: [p.title, p.claim, p.services].filter(Boolean).join(" — ") || "proof photo",
      };
    } catch (error) {
      // One unreadable file should not cost the page; it just is not offered.
      logger.warn("page_proof_image_skipped", {
        ref: p.ref_number,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return out;
}

/** The photos as the agent reads them: reference, shape, and what each shows. */
export function imageMenu(images: Record<string, ProofImage>): string {
  const list = Object.values(images);
  if (list.length === 0) {
    return "PROOF PHOTOS — none cleared. Do not use proof_gallery or the photo hero layout.";
  }
  return [
    "PROOF PHOTOS — cleared for use; show them with proof_gallery or the photo hero layout by reference",
    ...list.map((i) => {
      const shape = i.width > i.height * 1.15 ? "landscape" : i.height > i.width * 1.15 ? "portrait" : "square";
      return `- ${i.ref} (${shape}): ${i.describe}`;
    }),
  ].join("\n");
}
