begin;

-- The existing agent job ledger carries local render work. Keep the worker
-- paused until the renderer and transactional review filing are installed.
insert into public.agents(agent_key,name,initials,domain,description,requires_upstream,paused)
values ('local_video_render','Local video render','LV','content_production',
  'Renders an exact approved brief through the local HTML and FFmpeg worker.','{}'::text[],true);

create function mcp_internal.local_video_brief_digest_v1(b public.client_briefs)
returns text language sql stable set search_path=pg_catalog,public set timezone='UTC' as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'id',b.id,'client_id',b.client_id,'updated_at',b.updated_at,'status',b.status,
    'media_type',b.media_type,'content_format',b.content_format,'script',b.script,
    'frame_plan',b.frame_plan,'call_to_action',b.call_to_action)::text,'UTF8')),'hex')
$$;
revoke all on function mcp_internal.local_video_brief_digest_v1(public.client_briefs)
  from public,anon,authenticated,service_role;

-- Internal module adapters call this after resolving the intended brief.
-- Locking the brief serializes requests for the same approved revision.
create function mcp_internal.queue_local_video_render_v1(
  p_client_id uuid,p_brief_id uuid,p_expected_updated_at timestamptz,p_profile text)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare b public.client_briefs%rowtype; digest text; prior uuid; args jsonb;
begin
  if auth.role() is distinct from 'service_role' and not coalesce(public.is_human_admin(),false) then
    raise insufficient_privilege;
  end if;
  if p_profile is null or p_profile not in ('social','motion') then
    raise exception 'Choose the social or motion render profile.' using errcode='23514';
  end if;
  select * into b from public.client_briefs
    where id=p_brief_id and client_id=p_client_id for update;
  if not found or b.updated_at is distinct from p_expected_updated_at
    or b.status is distinct from 'approved' or b.media_type is distinct from 'video'
    or b.content_format is null or b.content_format not in ('single','story','reel')
    or nullif(btrim(b.script),'') is null or coalesce(cardinality(b.frame_plan),0)=0 then
    raise exception 'The exact approved video brief or shot plan is unavailable.' using errcode='23514';
  end if;
  digest:=mcp_internal.local_video_brief_digest_v1(b);
  args:=jsonb_build_object('approval_digest',digest,'profile',p_profile);
  select id into prior from public.agent_jobs
    where client_id=b.client_id and input_id=b.id and input_table='client_briefs'
      and agent_key='local_video_render' and params @> args
      and status in ('queued','claimed','running','completed')
    order by created_at desc limit 1;
  if prior is not null then return prior; end if;
  return public.enqueue_agent_job_internal('local_video_render',b.client_id,
    'client_briefs',b.id,null,args,'Queued exact approved brief for local video rendering.');
end $$;
revoke all on function mcp_internal.queue_local_video_render_v1(uuid,uuid,timestamptz,text)
  from public,anon,authenticated,service_role;
grant execute on function mcp_internal.queue_local_video_render_v1(uuid,uuid,timestamptz,text)
  to service_role;

-- A single campaign video can be rendered directly from its reviewed brief.
-- The campaign and idea establish ownership before a job enters the queue.
create function public.request_campaign_local_video_v1(
  p_campaign_id uuid,p_brief_id uuid,p_expected_updated_at timestamptz
) returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare c public.client_campaigns%rowtype;
begin
  if auth.role() is distinct from 'authenticated' or not coalesce(public.is_human_admin(),false) then
    raise insufficient_privilege;
  end if;
  select * into c from public.client_campaigns where id=p_campaign_id for update;
  if not found or c.archived_at is not null or not exists (
    select 1 from public.client_briefs b join public.client_ideas i on i.id=b.source_idea_id
    where b.id=p_brief_id and b.client_id=c.client_id
      and i.client_id=c.client_id and i.campaign_id=c.id
  ) then
    raise exception 'This video brief does not belong to the active campaign.' using errcode='23514';
  end if;
  if not exists (select 1 from public.agents where agent_key='local_video_render' and paused=false) then
    raise exception 'The local video render worker is paused.' using errcode='55000';
  end if;
  return mcp_internal.queue_local_video_render_v1(c.client_id,p_brief_id,p_expected_updated_at,'social');
end $$;
revoke all on function public.request_campaign_local_video_v1(uuid,uuid,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.request_campaign_local_video_v1(uuid,uuid,timestamptz) to authenticated;

commit;
