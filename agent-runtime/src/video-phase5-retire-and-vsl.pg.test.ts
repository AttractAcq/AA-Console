import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Migration 727 against a stub of the tables and functions it touches.

const admin = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const client = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const social = "11111111-1111-4111-8111-111111111111";
const vsl = "22222222-2222-4222-8222-222222222222";
const campaign = "33333333-3333-4333-8333-333333333333";
const idea = "44444444-4444-4444-8444-444444444444";
let db: PGlite;

async function as(role: "authenticated" | "service_role", user: string | null = admin) {
  await db.query("select set_config('test.role',$1,false), set_config('test.user_id',$2,false)", [role, user ?? ""]);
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
      requires_upstream text[], paused boolean default false, archived_at timestamptz, updated_at timestamptz);
    create table agent_jobs(id uuid primary key default gen_random_uuid(), agent_key text, client_id uuid,
      input_table text, input_id uuid, params jsonb, status text default 'queued', error text, completed_at timestamptz);
    create table slot_pipeline(stage text, format text, agent_key text);
    create table client_ideas(id uuid primary key, client_id uuid, campaign_id uuid);
    create table client_briefs(id uuid primary key, client_id uuid, source_idea_id uuid, video_storyboard jsonb);
    create table client_campaigns(id uuid primary key, client_id uuid, archived_at timestamptz);
    create table queued(brief uuid, profile text);
    create function mcp_internal.queue_local_video_render_v1(p_client uuid, p_brief uuid, p_at timestamptz, p_profile text)
      returns uuid language plpgsql as $$
      begin insert into queued values (p_brief, p_profile); return gen_random_uuid(); end $$;
    create function public.enqueue_agent_job_internal(p_agent text, p_client uuid, p_table text, p_input uuid,
      p_by uuid, p_params jsonb, p_note text) returns uuid language sql as $$
      insert into agent_jobs(agent_key, client_id, input_table, input_id, params)
      values (p_agent, p_client, p_table, p_input, p_params) returning id $$;

    insert into clients values ('${client}');
    insert into agents(agent_key, paused) values ('local_video_render', false), ('video_build', false),
      ('video_edit', false), ('motion_design', false), ('video_script', true), ('creative_build', false);
    insert into agent_jobs(agent_key, status) values ('video_build','queued'), ('video_edit','paused'),
      ('video_build','completed'), ('creative_build','queued');
    insert into slot_pipeline values ('building', null, 'creative_build'), ('building', 'reel', 'video_build'),
      ('editing', 'reel', 'video_edit');
    insert into client_campaigns values ('${campaign}', '${client}', null);
    insert into client_ideas values ('${idea}', '${client}', '${campaign}');
    insert into client_briefs values
      ('${social}', '${client}', '${idea}', '{"aspect":"9:16"}'),
      ('${vsl}', '${client}', '${idea}', '{"aspect":"16:9"}');
  `);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261201120000_727_retire_old_video_and_vsl.sql", import.meta.url), "utf8"));
});
afterAll(async () => { await db?.close(); });

describe("retiring the old video producers", () => {
  it("archives and pauses their agents and cancels only their unstarted jobs", async () => {
    const agents = await db.query<{ agent_key: string; paused: boolean; archived: boolean }>(
      "select agent_key, paused, archived_at is not null as archived from agents order by agent_key");
    expect(agents.rows.filter((a) => a.archived).map((a) => a.agent_key))
      .toEqual(["motion_design", "video_build", "video_edit", "video_script"]);
    expect(agents.rows.find((a) => a.agent_key === "local_video_render")).toMatchObject({ paused: false, archived: false });
    const jobs = await db.query<{ agent_key: string; status: string }>("select agent_key, status from agent_jobs order by agent_key, status");
    expect(jobs.rows).toEqual([
      { agent_key: "creative_build", status: "queued" },
      { agent_key: "video_build", status: "cancelled" },
      { agent_key: "video_build", status: "completed" },
      { agent_key: "video_edit", status: "cancelled" },
    ]);
  });

  it("stops routing reel slots to them", async () => {
    const rows = await db.query("select stage, format, agent_key from slot_pipeline");
    expect(rows.rows).toEqual([{ stage: "building", format: null, agent_key: "creative_build" }]);
  });
});

describe("the render profile follows the storyboard", () => {
  it("renders a 16:9 storyboard on the motion profile and anything else on social", async () => {
    await as("authenticated");
    await db.query("select request_local_video_v1($1, now())", [social]);
    await db.query("select request_local_video_v1($1, now())", [vsl]);
    await db.query("select request_campaign_local_video_v1($1, $2, now())", [campaign, vsl]);
    const queued = await db.query<{ brief: string; profile: string }>("select brief, profile from queued");
    expect(queued.rows).toEqual([
      { brief: social, profile: "social" }, { brief: vsl, profile: "motion" }, { brief: vsl, profile: "motion" },
    ]);
  });
});

describe("requesting a VSL", () => {
  it("refuses while the agent is paused, and refuses a non-admin", async () => {
    await as("authenticated");
    await expect(db.query("select request_vsl_v1($1, $2, 60)", [client, "A sixty second VSL for the scope sheet offer."]))
      .rejects.toThrow(/paused/);
    await db.exec("update agents set paused=false where agent_key='vsl_storyboard'");
    await as("authenticated", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    await expect(db.query("select request_vsl_v1($1, $2, 60)", [client, "A sixty second VSL for the scope sheet offer."]))
      .rejects.toThrow();
  });

  it("checks the prompt and length", async () => {
    await as("authenticated");
    await expect(db.query("select request_vsl_v1($1, 'Too short', 60)", [client])).rejects.toThrow(/20 to 4,000/);
    await expect(db.query("select request_vsl_v1($1, $2, 300)", [client, "A five minute VSL for the scope sheet offer."]))
      .rejects.toThrow(/20 to 120 seconds/);
  });

  it("records the request and queues the storyboard job against it", async () => {
    await as("authenticated");
    const created = await db.query<{ id: string }>(
      "select request_vsl_v1($1, $2, 75) as id", [client, "  A VSL that walks a builder through the scope sheet.  "]);
    const id = created.rows[0]!.id;
    const request = await db.query<{ prompt: string; target_seconds: number; status: string; job_ok: boolean }>(
      `select r.prompt, r.target_seconds, r.status, (j.agent_key='vsl_storyboard' and j.input_table='vsl_requests'
        and j.input_id=r.id) as job_ok from vsl_requests r join agent_jobs j on j.id=r.job_id where r.id=$1`, [id]);
    expect(request.rows).toEqual([{ prompt: "A VSL that walks a builder through the scope sheet.",
      target_seconds: 75, status: "queued", job_ok: true }]);
  });
});
