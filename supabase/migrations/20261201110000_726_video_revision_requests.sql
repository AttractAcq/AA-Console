begin;

-- Phase 4 of the local video worker: comment-driven revisions.
--
-- A reviewer writes comments on a rendered video, optionally pinned to a
-- moment in it. The video_revise agent turns them into an edit of the brief's
-- storyboard, and the local worker renders the revised storyboard as a new
-- version filed beside the old one. The request is the record of who asked
-- for what, what the storyboard was before, and what it became.

insert into public.agents(agent_key,name,initials,domain,description,requires_upstream,paused)
values ('video_revise','Video revision','VR','content_production',
  'Turns review comments on a rendered video into an edit of its storyboard and queues the re-render.','{}'::text[],true);

create table public.video_revision_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  asset_id uuid not null references public.client_media_assets(id) on delete cascade,
  brief_id uuid not null references public.client_briefs(id) on delete cascade,
  comments jsonb not null check (
    jsonb_typeof(comments) = 'array'
    and jsonb_array_length(comments) between 1 and 30
  ),
  status text not null default 'queued'
    check (status in ('queued','revising','rendering','done','failed')),
  notes text,
  previous_storyboard jsonb,
  revised_storyboard jsonb,
  job_id uuid references public.agent_jobs(id) on delete set null,
  render_job_id uuid references public.agent_jobs(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index video_revision_requests_asset_idx on public.video_revision_requests (asset_id, created_at desc);
create index video_revision_requests_brief_idx on public.video_revision_requests (brief_id, created_at desc);

alter table public.video_revision_requests enable row level security;
-- Humans read them in the Console; only the RPC below and the service role write.
create policy video_revision_requests_admin_read on public.video_revision_requests
  for select to authenticated using (coalesce(public.is_human_admin(), false));
revoke all on public.video_revision_requests from anon, authenticated;
grant select on public.video_revision_requests to authenticated;

comment on table public.video_revision_requests is
  'Review comments on a locally rendered video, the storyboard before and after the video_revise agent applied them, and the re-render job.';

create function public.request_video_revision_v1(p_asset_id uuid, p_comments jsonb)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare a public.client_media_assets%rowtype; b public.client_briefs%rowtype;
  request uuid; job uuid; c jsonb;
begin
  if auth.role() is distinct from 'authenticated' or not coalesce(public.is_human_admin(),false) then
    raise insufficient_privilege;
  end if;
  select * into a from public.client_media_assets where id=p_asset_id;
  if not found or a.media_type is distinct from 'video' or a.brief_id is null
    or a.edit_plan->>'renderer' is distinct from 'local-html-ffmpeg' then
    raise exception 'Only a video rendered by the local worker can be revised this way.' using errcode='23514';
  end if;
  select * into b from public.client_briefs where id=a.brief_id and client_id=a.client_id;
  if not found or b.video_storyboard is null then
    raise exception 'This video has no storyboard to revise.' using errcode='23514';
  end if;
  if p_comments is null or jsonb_typeof(p_comments) <> 'array'
    or jsonb_array_length(p_comments) not between 1 and 30 then
    raise exception 'Write between 1 and 30 comments.' using errcode='23514';
  end if;
  for c in select value from jsonb_array_elements(p_comments) loop
    if jsonb_typeof(c) <> 'object'
      or length(btrim(coalesce(c->>'text',''))) not between 1 and 600
      or (c ? 'at_seconds' and jsonb_typeof(c->'at_seconds') <> 'null'
        and (jsonb_typeof(c->'at_seconds') <> 'number' or (c->>'at_seconds')::numeric not between 0 and 600)) then
      raise exception 'Each comment needs 1–600 characters of text and an optional time of 0–600 seconds.' using errcode='23514';
    end if;
  end loop;
  if exists (select 1 from public.video_revision_requests r
    where r.asset_id=a.id and r.status in ('queued','revising','rendering')) then
    raise exception 'A revision of this video is already in progress.' using errcode='55000';
  end if;
  insert into public.video_revision_requests (client_id, asset_id, brief_id, comments)
  values (a.client_id, a.id, b.id, p_comments) returning id into request;
  job := public.enqueue_agent_job_internal('video_revise', a.client_id, 'video_revision_requests', request,
    auth.uid(), '{}'::jsonb, 'Queued a storyboard revision from review comments.');
  update public.video_revision_requests set job_id=job, updated_at=now() where id=request;
  return request;
end $$;
revoke all on function public.request_video_revision_v1(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.request_video_revision_v1(uuid,jsonb) to authenticated;

-- The agent applies the revised storyboard and queues the re-render in one
-- transaction, so a brief is never left revised without a render on the way.
create function public.apply_video_revision_v1(
  p_request_id uuid, p_storyboard jsonb, p_script text, p_frame_plan text[],
  p_call_to_action text, p_notes text
) returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare r public.video_revision_requests%rowtype; b public.client_briefs%rowtype;
  profile text; render uuid;
begin
  if auth.role() is distinct from 'service_role' then raise insufficient_privilege; end if;
  select * into r from public.video_revision_requests where id=p_request_id for update;
  if not found or r.status not in ('queued','revising') then
    raise exception 'This revision request is not open.' using errcode='23514';
  end if;
  select * into b from public.client_briefs where id=r.brief_id for update;
  if jsonb_typeof(p_storyboard) <> 'object' or jsonb_typeof(p_storyboard->'scenes') <> 'array' then
    raise exception 'The revised storyboard is malformed.' using errcode='23514';
  end if;
  select coalesce(j.params->>'profile','social') into profile from public.agent_jobs j
    where j.agent_key='local_video_render' and j.input_table='client_briefs' and j.input_id=b.id
    order by j.created_at desc limit 1;
  update public.client_briefs set
    video_storyboard=p_storyboard, script=p_script, frame_plan=p_frame_plan,
    frame_count=cardinality(p_frame_plan), call_to_action=p_call_to_action
    where id=b.id
    returning * into b;
  render := mcp_internal.queue_local_video_render_v1(b.client_id, b.id, b.updated_at, coalesce(profile,'social'));
  update public.video_revision_requests set status='rendering', notes=p_notes,
    previous_storyboard=r.previous_storyboard, revised_storyboard=p_storyboard,
    render_job_id=render, updated_at=now()
    where id=r.id;
  return render;
end $$;
revoke all on function public.apply_video_revision_v1(uuid,jsonb,text,text[],text,text) from public,anon,authenticated;
grant execute on function public.apply_video_revision_v1(uuid,jsonb,text,text[],text,text) to service_role;

-- The revision is done when its re-render is filed for review.
create function mcp_internal.close_video_revision_v1()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if coalesce(new.edit_plan->>'job_id','') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    update public.video_revision_requests set status='done', updated_at=now()
      where render_job_id=(new.edit_plan->>'job_id')::uuid and status='rendering';
  end if;
  return new;
end $$;
revoke all on function mcp_internal.close_video_revision_v1() from public,anon,authenticated,service_role;
create trigger close_video_revision_on_render_v1
  after insert on public.client_media_assets
  for each row when (new.edit_plan->>'renderer' = 'local-html-ffmpeg')
  execute function mcp_internal.close_video_revision_v1();

commit;
