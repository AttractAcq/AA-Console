import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// 731: a frameless local render is attested and declared on its own MP4 bytes.
// The frame identity (604), rights hash and declaration (663) run first exactly
// as committed, then 731 replaces them; image and framed assets must not move.

const ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CLIENT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const BRIEF = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const JOB = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const DIGEST = "d".repeat(64);
const SHA = "e".repeat(64);
const MP4 = `${CLIENT}/video/approved-briefs/${BRIEF}/${DIGEST}/social.mp4`;
const PLAN = { renderer: "local-html-ffmpeg", job_id: JOB, approval_digest: DIGEST };
const BASIS = "Rendered from the client's approved brief and owned footage.";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const REEL = id(1);
const IMAGE = id(2);
const CAROUSEL = id(3);
let db: PGlite;

const migration = (file: string) =>
  readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8");
function cut(source: string, start: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`Missing ${start}`);
  const rest = source.slice(from);
  return rest.slice(0, rest.indexOf("end $$;") + "end $$;".length);
}

async function as<T extends Record<string, unknown>>(role: "service_role" | "authenticated", sql: string, params: unknown[] = []) {
  await db.query("select set_config('request.jwt.claim.role',$1,false)", [role]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [role === "authenticated" ? ADMIN : ""]);
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}
const frames = (asset: string) =>
  as<{ v: unknown }>("service_role", "select public.creative_frame_storage_identities_v8($1) as v", [asset]);
const rightsHash = async (asset: string) =>
  (await as<{ v: string | null }>("service_role", "select public.generated_creative_rights_source_hash_v8($1) as v", [asset]))[0]!.v;
const declare = (asset: string) =>
  as<{ v: string }>("authenticated", "select public.declare_generated_creative_rights_v8($1,'client_owned',$2) as v", [asset, BASIS]);

async function asset(row: { id: string; media: string; format: string; path: string;
  render?: string | null; plan?: Record<string, unknown> }) {
  await db.query(`insert into public.client_media_assets
    (id,client_id,brief_id,media_type,content_format,storage_path,render_path,edit_plan,delivery_bytes_sha256)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  [row.id, CLIENT, BRIEF, row.media, row.format, row.path, row.render ?? null, row.plan ?? {}, SHA]);
  const object = await db.query<{ id: string; version: string; updated_at: string }>(
    `insert into storage.objects(bucket_id,name) values ('client-media',$1)
     on conflict (bucket_id,name) do update set name=excluded.name
     returning id,version,updated_at`, [row.path]);
  const o = object.rows[0]!;
  await db.query(`insert into public.generated_creative_storage_attestations_v8
    (asset_id,storage_path,sha256,file_bytes,object_id,object_version,object_updated_at)
    values ($1,$2,$3,1234,$4,$5,$6)`, [row.id, row.path, SHA, o.id, o.version, o.updated_at]);
}

let imageHashBefore: string | null;
let carouselHashBefore: string | null;

beforeAll(async () => {
  db = new PGlite();
  await db.exec("set timezone='UTC'");
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
    create table storage.objects (id uuid primary key default gen_random_uuid(),
      bucket_id text, name text, version text default 'v1',
      updated_at timestamptz default '2026-12-03T10:00:00Z', unique(bucket_id,name));
    create table public.profiles (id uuid primary key, role text);
    insert into public.profiles values ('${ADMIN}','admin');
    create table public.client_media_assets (id uuid primary key, client_id uuid, brief_id uuid,
      media_type text, content_format text, storage_path text, render_path text,
      edit_plan jsonb default '{}'::jsonb, delivery_bytes_sha256 text, archived_at timestamptz,
      review_status text default 'pending', human_approved_at timestamptz, usage_rights text);
    create table public.client_media_frames (id uuid primary key default gen_random_uuid(),
      asset_id uuid, position int, storage_path text, caption text);
    create table public.agent_jobs (id uuid primary key, agent_key text, client_id uuid,
      input_table text, input_id uuid, params jsonb);
    create table public.creative_renders (asset_id uuid, status text);
    create table public.creative_frame_bytes_v8 (frame_id uuid, asset_id uuid, storage_path text,
      sha256 text, file_bytes bigint, object_id uuid, object_version text, object_updated_at timestamptz);
    create table public.generated_creative_storage_attestations_v8 (asset_id uuid primary key,
      storage_path text, sha256 text, file_bytes bigint, object_id uuid, object_version text,
      object_updated_at timestamptz);
    create table public.generated_creative_rights_declarations_v8 (
      id uuid primary key default gen_random_uuid(), asset_id uuid, client_id uuid,
      source_hash text, file_sha256 text, usage_rights text, basis text, declared_by uuid);
    create function public.current_role_of() returns text language sql stable security definer
      set search_path=public as $$ select role from public.profiles where id=auth.uid() $$;
    create function public.is_admin() returns boolean language sql stable security definer
      set search_path=public as $$ select coalesce(public.current_role_of()='admin',false) $$;
    create function public.can_access_client(uuid) returns boolean language sql stable as $$ select true $$;
    create function public.active_video_approval_manager(uuid) returns uuid language sql stable as $$ select null::uuid $$;
    create function public.framed_creative_evidence_current_v8(uuid) returns boolean
      language sql stable as $$ select true $$;
    create function public.lock_down_definer_functions() returns integer language sql as $$ select 0 $$;
    grant usage on schema public,auth,storage to authenticated,service_role;
    grant execute on all functions in schema auth,public to authenticated,service_role;
  `);
  await db.exec(cut(await migration("20261124043900_604_single_frame_story_review.sql"),
    "create or replace function public.creative_frame_storage_identities_v8"));
  const rights = await migration("20261124053800_663_generated_creative_rights_declaration.sql");
  await db.exec(cut(rights, "create function public.generated_creative_rights_source_hash_v8"));
  await db.exec(cut(rights, "create function public.declare_generated_creative_rights_v8"));
  await db.exec("grant execute on all functions in schema public to authenticated,service_role");

  await db.query(`insert into public.agent_jobs values ($1,'local_video_render',$2,'client_briefs',$3,$4)`,
    [JOB, CLIENT, BRIEF, { profile: "social", approval_digest: DIGEST }]);
  await asset({ id: REEL, media: "video", format: "reel", path: MP4, render: MP4, plan: PLAN });
  await asset({ id: IMAGE, media: "image", format: "single", path: `${CLIENT}/img.png` });
  await db.query("insert into public.creative_renders values ($1,'done')", [IMAGE]);
  await asset({ id: CAROUSEL, media: "image", format: "carousel", path: `${CLIENT}/c1.png` });
  for (const p of [1, 2]) {
    await db.query(`insert into storage.objects(bucket_id,name) values ('client-media',$1)
      on conflict do nothing`, [`${CLIENT}/c${p}.png`]);
    await db.query(`insert into public.client_media_frames(asset_id,position,storage_path) values ($1,$2,$3)`,
      [CAROUSEL, p, `${CLIENT}/c${p}.png`]);
  }
  await db.query(`insert into public.creative_frame_bytes_v8(frame_id,asset_id,sha256)
    select id,asset_id,$2 from public.client_media_frames where asset_id=$1`, [CAROUSEL, SHA]);

  // The blocked state reproduced on the QA reel.
  await expect(frames(REEL)).rejects.toThrow(/frames or stored files are incomplete/);
  expect(await rightsHash(REEL)).toBeNull();
  await expect(declare(REEL)).rejects.toThrow(/Only a pending, completed generated creative/);
  imageHashBefore = await rightsHash(IMAGE);
  carouselHashBefore = await rightsHash(CAROUSEL);

  await db.exec(await migration("20261203090000_731_local_video_rights_evidence.sql"));
}, 60_000);
afterAll(async () => { await db?.close(); });

describe("a frameless local render after 731", () => {
  it("has no frames to inspect, so the attest route verifies the MP4 alone", async () => {
    expect((await frames(REEL))[0]!.v).toBeNull();
  });

  it("gets a rights hash over its attested MP4 and can have rights declared", async () => {
    const hash = await rightsHash(REEL);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const [row] = await declare(REEL);
    expect(row!.v).toBeTruthy();
    const [stored] = (await db.query<{ usage_rights: string; source_hash: string }>(
      `select a.usage_rights, d.source_hash from public.client_media_assets a
       join public.generated_creative_rights_declarations_v8 d on d.asset_id=a.id where a.id=$1`, [REEL])).rows;
    expect(stored).toEqual({ usage_rights: "client_owned", source_hash: hash });
  });

  it("loses its hash when the attested bytes no longer match", async () => {
    await db.query("update public.client_media_assets set delivery_bytes_sha256=$2 where id=$1", [REEL, "f".repeat(64)]);
    try {
      expect(await rightsHash(REEL)).toBeNull();
    } finally {
      await db.query("update public.client_media_assets set delivery_bytes_sha256=$2 where id=$1", [REEL, SHA]);
    }
  });
});

describe("what 731 does not loosen", () => {
  async function variant(n: number, change: { plan?: Record<string, unknown>; path?: string; frames?: number }) {
    const assetId = id(100 + n);
    const real = change.path ?? `${CLIENT}/video/approved-briefs/${BRIEF}/${DIGEST}/motion.mp4`;
    await db.query(`insert into public.client_media_assets
      (id,client_id,brief_id,media_type,content_format,storage_path,render_path,edit_plan,delivery_bytes_sha256)
      values ($1,$2,$3,'video','reel',$4,$4,$5,$6)`, [assetId, CLIENT, BRIEF, real, change.plan ?? PLAN, SHA]);
    await db.query(`insert into storage.objects(bucket_id,name) values ('client-media',$1) on conflict do nothing`, [real]);
    await db.query(`insert into public.generated_creative_storage_attestations_v8
      select $1,$2,$3,1234,o.id,o.version,o.updated_at from storage.objects o where o.name=$2`, [assetId, real, SHA]);
    for (let p = 1; p <= (change.frames ?? 0); p += 1) {
      await db.query(`insert into public.client_media_frames(asset_id,position,storage_path) values ($1,$2,$3)`,
        [assetId, p, p === 1 ? real : `${real}.${p}`]);
    }
    return assetId;
  }

  it("refuses a frameless reel that another renderer, job or path produced", async () => {
    const others = [
      await variant(1, { plan: { ...PLAN, renderer: "other" } }),
      await variant(2, { plan: { ...PLAN, job_id: id(999) } }),
      await variant(3, { plan: { ...PLAN, approval_digest: "0".repeat(64) } }),
      await variant(4, { path: `${CLIENT}/uploads/reel.mp4` }),
    ];
    for (const other of others) {
      await expect(frames(other)).rejects.toThrow(/frames or stored files are incomplete/);
      expect(await rightsHash(other)).toBeNull();
      await expect(declare(other)).rejects.toThrow(/Only a pending, completed generated creative/);
    }
  });

  it("still checks frame rows on a local render that has any", async () => {
    await expect(frames(await variant(5, { frames: 1 }))).rejects.toThrow(/frames or stored files are incomplete/);
  });

  it("keeps image and carousel rights hashes byte-for-byte", async () => {
    expect(imageHashBefore).toMatch(/^[0-9a-f]{64}$/);
    expect(carouselHashBefore).toMatch(/^[0-9a-f]{64}$/);
    expect(await rightsHash(IMAGE)).toBe(imageHashBefore);
    expect(await rightsHash(CAROUSEL)).toBe(carouselHashBefore);
    const carousel = (await frames(CAROUSEL))[0]!.v as { frames: unknown[] };
    expect(carousel.frames).toHaveLength(2);
  });
});
