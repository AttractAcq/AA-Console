import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, it } from "vitest";

// Migrations 726 and 728 against a stub of what they touch: a revision keeps
// the storyboard it replaced.

const admin = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const client = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const brief = "11111111-1111-4111-8111-111111111111";
const asset = "22222222-2222-4222-8222-222222222222";
let db: PGlite;

const migration = (file: string) => readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8");
async function as(role: string) {
  await db.query("select set_config('test.role',$1,false), set_config('test.user_id',$2,false)", [role, admin]);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema mcp_internal;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.user_id', true),'')::uuid $$;
    create function auth.role() returns text language sql stable as
      $$ select current_setting('test.role', true) $$;
    create function public.is_human_admin() returns boolean language sql stable as
      $$ select auth.uid() = '${admin}'::uuid $$;
    create table clients(id uuid primary key);
    create table agents(agent_key text primary key, name text, initials text, domain text, description text,
      requires_upstream text[], paused boolean default false);
    create table agent_jobs(id uuid primary key default gen_random_uuid(), agent_key text, client_id uuid,
      input_table text, input_id uuid, params jsonb, created_at timestamptz default clock_timestamp());
    create table client_briefs(id uuid primary key, client_id uuid, video_storyboard jsonb, script text,
      frame_plan text[], frame_count int, call_to_action text, updated_at timestamptz default now());
    create table client_media_assets(id uuid primary key, client_id uuid, brief_id uuid, media_type text, edit_plan jsonb);
    create function public.enqueue_agent_job_internal(p_agent text, p_client uuid, p_table text, p_input uuid,
      p_by uuid, p_params jsonb, p_note text) returns uuid language sql as $$
      insert into agent_jobs(agent_key, client_id, input_table, input_id, params)
      values (p_agent, p_client, p_table, p_input, p_params) returning id $$;
    create function mcp_internal.queue_local_video_render_v1(p_client uuid, p_brief uuid, p_at timestamptz, p_profile text)
      returns uuid language sql as $$
      insert into agent_jobs(agent_key, client_id, input_table, input_id, params)
      values ('local_video_render', p_client, 'client_briefs', p_brief, jsonb_build_object('profile', p_profile))
      returning id $$;
    insert into clients values ('${client}');
    insert into client_briefs(id, client_id, video_storyboard) values ('${brief}', '${client}', '{"aspect":"9:16","scenes":[{"headline":"Before"}]}');
    insert into client_media_assets values ('${asset}', '${client}', '${brief}', 'video', '{"renderer":"local-html-ffmpeg"}');
    insert into agent_jobs(agent_key, client_id, input_table, input_id, params)
      values ('local_video_render', '${client}', 'client_briefs', '${brief}', '{"profile":"social"}');
  `);
  await db.exec(await migration("20261201110000_726_video_revision_requests.sql"));
  await db.exec(await migration("20261202090000_728_revision_keeps_previous_storyboard.sql"));
});
afterAll(async () => { await db?.close(); });

it("records the storyboard a revision replaced, and what it became", async () => {
  await as("authenticated");
  const { rows } = await db.query<{ id: string }>("select request_video_revision_v1($1, $2) as id",
    [asset, JSON.stringify([{ text: "Make the hook bigger", at_seconds: 1 }])]);
  const request = rows[0]!.id;
  await as("service_role");
  await db.query("select apply_video_revision_v1($1, $2, 'SHOT 1: After', array['{}'], 'Book now', 'Bigger hook')",
    [request, JSON.stringify({ aspect: "9:16", scenes: [{ headline: "After" }] })]);
  const saved = await db.query<{ previous: unknown; revised: unknown; status: string; current: unknown }>(
    `select r.previous_storyboard as previous, r.revised_storyboard as revised, r.status, b.video_storyboard as current
       from video_revision_requests r join client_briefs b on b.id=r.brief_id where r.id=$1`, [request]);
  expect(saved.rows[0]).toEqual({
    previous: { aspect: "9:16", scenes: [{ headline: "Before" }] },
    revised: { aspect: "9:16", scenes: [{ headline: "After" }] },
    current: { aspect: "9:16", scenes: [{ headline: "After" }] },
    status: "rendering",
  });
});
