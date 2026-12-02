import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The brief output guard (423) as amended by 729, against stubs of what it reads.

const client = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const other = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const idea = "11111111-1111-4111-8111-111111111111";
const otherIdea = "12121212-1212-4121-8121-121212121212";
const request = "22222222-2222-4222-8222-222222222222";
const vslJob = "33333333-3333-4333-8333-333333333333";
const briefJob = "44444444-4444-4444-8444-444444444444";
let db: PGlite;

const migration = (file: string) => readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8");
const insertBrief = (id: string, job: string, sourceIdea = idea, clientId = client) =>
  db.query("insert into client_briefs(id, client_id, source_idea_id, job_id) values ($1,$2,$3,$4)", [id, clientId, sourceIdea, job]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema mcp_internal;
    create table agent_jobs(id uuid primary key, agent_key text, client_id uuid, input_table text, input_id uuid);
    create table client_ideas(id uuid primary key, client_id uuid, status text, archived_at timestamptz, source text, proof_id uuid);
    create table client_briefs(id uuid primary key, client_id uuid, source_idea_id uuid, job_id uuid);
    create table vsl_requests(id uuid primary key, client_id uuid, idea_id uuid, job_id uuid, status text);
    create table engine_decisions(idea_id uuid, client_id uuid, kind text);
    create table mcp_internal.mcp_content_requests(idea_id uuid, client_id uuid, bot_id text, tool text);
    create table client_proof_assets(id uuid, client_id uuid, usage_rights text, permission_basis text, expires_on date);
    create function public.human_idea_approval_current_v6(uuid) returns boolean language sql as $$ select false $$;
    create function public.lock_down_definer_functions() returns void language sql as $$ select $$;
    insert into client_ideas values ('${idea}', '${client}', 'briefed', null, 'manual', null),
      ('${otherIdea}', '${client}', 'approved', null, 'manual', null);
    insert into agent_jobs values ('${vslJob}', 'vsl_storyboard', '${client}', 'vsl_requests', '${request}'),
      ('${briefJob}', 'brief', '${client}', 'client_ideas', '${otherIdea}');
    insert into vsl_requests values ('${request}', '${client}', '${idea}', '${vslJob}', 'writing');
  `);
  await db.exec(await migration("20261124013800_423_brief_output_current_gate.sql"));
  await db.exec(await migration("20261202100000_729_vsl_brief_output.sql"));
});
afterAll(async () => { await db?.close(); });

describe("filing a VSL's storyboard brief", () => {
  it("accepts the brief from the VSL job for its own request and holder idea", async () => {
    await expect(insertBrief("55555555-5555-4555-8555-555555555555", vslJob)).resolves.toBeDefined();
  });

  it("refuses a VSL brief for another idea, another client or a closed request", async () => {
    await expect(insertBrief("66666666-6666-4666-8666-666666666666", vslJob, otherIdea)).rejects.toThrow(/Brief output is held/);
    await expect(insertBrief("77777777-7777-4777-8777-777777777777", vslJob, idea, other)).rejects.toThrow(/Brief output is held/);
    await db.exec(`update vsl_requests set status='written'`);
    await expect(insertBrief("88888888-8888-4888-8888-888888888888", vslJob)).rejects.toThrow(/Brief output is held/);
  });

  it("still holds an ordinary brief job whose idea nobody selected", async () => {
    await expect(insertBrief("99999999-9999-4999-8999-999999999999", briefJob, otherIdea)).rejects.toThrow(/Brief output is held/);
    await db.exec(`insert into engine_decisions values ('${otherIdea}', '${client}', 'idea_selected')`);
    await expect(insertBrief("99999999-9999-4999-8999-999999999999", briefJob, otherIdea)).resolves.toBeDefined();
  });
});
