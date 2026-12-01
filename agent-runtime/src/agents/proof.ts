import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The proof a client may actually use, as an agent needs to hear it.
 *
 * Proof used to reach agents as "- Title (source): body" — a filing cabinet
 * read aloud. An agent given that cannot tell a cleared customer result from
 * an uncleared Google review, so it does the safe thing and cites neither.
 * That is exactly what happened: a live brief said "No proof point is used,
 * deliberately. The single item on file is a Google review."
 *
 * usable_proof does the filtering in the database — cleared, unexpired,
 * strongest first — so what arrives here is already safe to cite. What this
 * adds is saying so, and saying plainly when the list is empty and why.
 */
export interface ProofRecord {
  id: string;
  ref_number: string | null;
  proof_type: string | null;
  title: string | null;
  claim: string | null;
  evidence: string | null;
  avatar_relevance: string | null;
  services: string | null;
  strength: string;
  body: string | null;
  source: string | null;
  captured_on: string | null;
  permission_basis?: string | null;
  /** Present on proof that carries a file (usable_proof returns the whole row). */
  storage_path?: string | null;
  media_type?: "image" | "text" | "video" | null;
  capture_file_mime?: string | null;
}

/** Resolve a reference the model chose back to the record it names. */
export function proofIdForRef(records: ProofRecord[], ref: unknown): string | null {
  const wanted = typeof ref === "string" ? ref.trim() : "";
  if (!wanted) return null;
  // Only a record that was actually offered. The schema already constrains
  // this to an enum, so a mismatch here means something changed underneath —
  // better to store no link than a wrong one.
  const found = records.find((r) => r.ref_number === wanted);
  return found?.id ?? null;
}

export async function loadUsableProof(
  sb: SupabaseClient,
  clientId: string,
  avatar?: string | null,
): Promise<ProofRecord[]> {
  const { data } = await sb.rpc("usable_proof", {
    p_client_id: clientId,
    p_avatar: avatar ?? undefined,
    p_limit: 12,
  });
  return (data ?? []) as ProofRecord[];
}

/** A text draft can cite only the source selected on its own brief. */
export async function loadSelectedBriefProof(sb: SupabaseClient, clientId: string, proofId: string | null) {
  if (!proofId) return [];
  const { data, error } = await sb.from("client_proof_assets").select("*")
    .eq("id", proofId).eq("client_id", clientId).maybeSingle();
  if (error) throw new Error("Could not verify the brief's selected proof.");
  if (!data || data.usage_rights !== "approved" || !data.permission_basis?.trim() ||
      (data.expires_on && data.expires_on < new Date().toISOString().slice(0, 10))) return [];
  return [data as ProofRecord];
}

function line(label: string, value: string | null): string | null {
  return value && value.trim() ? `  ${label}: ${value.trim()}` : null;
}

/**
 * Renders proof so an agent can pick one and cite it exactly. The reference
 * is included because a brief that names PRF-style ref can be traced back to
 * the record that justified the claim.
 */
export function renderProof(records: ProofRecord[], counts?: { held: number }): string {
  if (records.length === 0) {
    // Absence stated, and the reason distinguished. "None on file" and "some
    // on file but none cleared for use" call for different action from the
    // operator, and only the second is a job someone can go and do.
    const held = counts?.held ?? 0;
    return held > 0
      ? `None usable. ${held} proof record${held === 1 ? " is" : "s are"} on file but not cleared for use, so this piece must work without a proof claim. Say so rather than implying one.`
      : "None on file. This piece must work without a proof claim. Say so rather than implying one.";
  }

  return records
    .map((p) => {
      const head = `- ${p.ref_number ?? "unreferenced"} · ${p.proof_type ?? "proof"} · strength ${p.strength}`;
      const rest = [
        line("Claim", p.claim ?? p.title),
        line("Evidence", p.evidence ?? p.body),
        line("Lands with", p.avatar_relevance),
        line("Service", p.services),
        line("Source", p.source),
        line("Permitted use", p.permission_basis ?? null),
        line("Captured", p.captured_on),
      ].filter(Boolean);
      return [head, ...rest].join("\n");
    })
    .join("\n\n");
}
