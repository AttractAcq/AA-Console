begin;

-- Phase 5 of the local video worker: one video path, and VSLs on it.
--
-- 1. Higgsfield, Remotion and the old Motion Design renderer are retired. Their
--    agents are archived and paused, nothing left queued for them will run,
--    and the engine no longer routes reel slots to them. Their tables stay as
--    history; nothing is dropped.
-- 2. The render profile follows the storyboard: a 16:9 storyboard (a VSL)
--    renders on the 1920x1080 motion profile, everything else on the
--    1080x1920 social profile.
-- 3. Motion Design is now VSLs: a person describes one, the vsl_storyboard
--    agent writes its 16:9 storyboard as a draft video brief, and it is
--    approved, rendered and revised like any other local video.

-- ---------------------------------------------------------------------------
-- 1. Retire the old producers
-- ---------------------------------------------------------------------------

update public.agents set paused=true, archived_at=coalesce(archived_at, now()), updated_at=now()
  where agent_key in ('video_build','video_edit','motion_design','video_script','video_audio','video_render');

update public.agent_jobs set status='cancelled', completed_at=now(),
    error='Retired: video now renders on the local worker from the brief''s storyboard.'
  where agent_key in ('video_build','video_edit','motion_design','video_script','video_audio','video_render')
    and status in ('queued','paused');

-- A reel slot at building would otherwise queue video_build, and one at
-- editing video_edit. Without these rows a reel slot falls to the format-
-- agnostic creative_build row, which says the video renders from its brief.
delete from public.slot_pipeline where format='reel' and agent_key in ('video_build','video_edit');

-- ---------------------------------------------------------------------------
-- 2. The profile follows the storyboard
-- ---------------------------------------------------------------------------

create function mcp_internal.local_video_profile_v1(p_storyboard jsonb)
returns text language sql immutable set search_path=pg_catalog as $$
  select case when p_storyboard->>'aspect'='16:9' then 'motion' else 'social' end
$$;
revoke all on function mcp_internal.local_video_profile_v1(jsonb) from public,anon,authenticated;
grant execute on function mcp_internal.local_video_profile_v1(jsonb) to service_role;

create or replace function public.request_local_video_v1(
  p_brief_id uuid,p_expected_updated_at timestamptz
) returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare b public.client_briefs%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or not coalesce(public.is_human_admin(),false) then
    raise insufficient_privilege;
  end if;
  select * into b from public.client_briefs where id=p_brief_id;
  if not found then
    raise exception 'This video brief is unavailable.' using errcode='23514';
  end if;
  if not exists (select 1 from public.agents where agent_key='local_video_render' and paused=false) then
    raise exception 'The local video render worker is paused.' using errcode='55000';
  end if;
  return mcp_internal.queue_local_video_render_v1(b.client_id,b.id,p_expected_updated_at,
    mcp_internal.local_video_profile_v1(b.video_storyboard));
end $$;

create or replace function public.request_campaign_local_video_v1(
  p_campaign_id uuid,p_brief_id uuid,p_expected_updated_at timestamptz
) returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare c public.client_campaigns%rowtype; b public.client_briefs%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or not coalesce(public.is_human_admin(),false) then
    raise insufficient_privilege;
  end if;
  select * into c from public.client_campaigns where id=p_campaign_id for update;
  if not found or c.archived_at is not null or not exists (
    select 1 from public.client_briefs x join public.client_ideas i on i.id=x.source_idea_id
    where x.id=p_brief_id and x.client_id=c.client_id
      and i.client_id=c.client_id and i.campaign_id=c.id
  ) then
    raise exception 'This video brief does not belong to the active campaign.' using errcode='23514';
  end if;
  if not exists (select 1 from public.agents where agent_key='local_video_render' and paused=false) then
    raise exception 'The local video render worker is paused.' using errcode='55000';
  end if;
  select * into b from public.client_briefs where id=p_brief_id;
  return mcp_internal.queue_local_video_render_v1(c.client_id,p_brief_id,p_expected_updated_at,
    mcp_internal.local_video_profile_v1(b.video_storyboard));
end $$;

-- ---------------------------------------------------------------------------
-- 3. VSL requests
-- ---------------------------------------------------------------------------

insert into public.agents(agent_key,name,initials,domain,description,requires_upstream,paused)
values ('vsl_storyboard','VSL storyboard','VS','content_production',
  'Writes the 16:9 storyboard brief for a Motion Design VSL request.','{}'::text[],true);

create table public.vsl_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  prompt text not null check (length(btrim(prompt)) between 20 and 4000),
  target_seconds integer not null check (target_seconds between 20 and 120),
  status text not null default 'queued' check (status in ('queued','writing','written','failed')),
  idea_id uuid references public.client_ideas(id) on delete set null,
  brief_id uuid references public.client_briefs(id) on delete set null,
  job_id uuid references public.agent_jobs(id) on delete set null,
  error text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vsl_requests_client_idx on public.vsl_requests (client_id, created_at desc);

alter table public.vsl_requests enable row level security;
create policy vsl_requests_admin_read on public.vsl_requests
  for select to authenticated using (coalesce(public.is_human_admin(), false));
revoke all on public.vsl_requests from anon, authenticated;
grant select on public.vsl_requests to authenticated;

comment on table public.vsl_requests is
  'A Motion Design VSL: what a person asked for, the 16:9 storyboard brief the vsl_storyboard agent wrote, and its job.';

create function public.request_vsl_v1(p_client_id uuid, p_prompt text, p_target_seconds integer)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare request uuid; job uuid;
begin
  if auth.role() is distinct from 'authenticated' or not coalesce(public.is_human_admin(),false) then
    raise insufficient_privilege;
  end if;
  if not exists (select 1 from public.clients where id=p_client_id) then
    raise exception 'Client not found.' using errcode='23514';
  end if;
  if length(btrim(coalesce(p_prompt,''))) not between 20 and 4000 then
    raise exception 'Describe the VSL in 20 to 4,000 characters.' using errcode='23514';
  end if;
  if p_target_seconds is null or p_target_seconds not between 20 and 120 then
    raise exception 'A VSL runs 20 to 120 seconds.' using errcode='23514';
  end if;
  if not exists (select 1 from public.agents where agent_key='vsl_storyboard' and paused=false) then
    raise exception 'The VSL storyboard agent is paused.' using errcode='55000';
  end if;
  insert into public.vsl_requests (client_id, prompt, target_seconds)
  values (p_client_id, btrim(p_prompt), p_target_seconds) returning id into request;
  job := public.enqueue_agent_job_internal('vsl_storyboard', p_client_id, 'vsl_requests', request,
    auth.uid(), '{}'::jsonb, 'Queued a VSL storyboard from a Motion Design request.');
  update public.vsl_requests set job_id=job, updated_at=now() where id=request;
  return request;
end $$;
revoke all on function public.request_vsl_v1(uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.request_vsl_v1(uuid,text,integer) to authenticated;

commit;
