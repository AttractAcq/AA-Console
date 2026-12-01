begin;

-- Phase 0 of the local video worker: every approved video brief renders on
-- the local worker, from either entry point.
--
-- Until now the local path accepted a brief only while its status was exactly
-- 'approved'. A brief that an older producer had moved to in_production or
-- complete could not be rendered locally, and the Console sent it to the
-- dormant Remotion project panel instead, which failed with "The brief and
-- current campaign route could not be matched". Those statuses are still a
-- human approval of the same brief, so the local path now accepts all three.
--
-- The approval digest already binds the brief's status, so a job queued for a
-- brief in one status cannot file a render after the status changes.
--
-- request_local_video_v1 is the Content Production entry point: the same
-- queue as request_campaign_local_video_v1, without a campaign.

create or replace function mcp_internal.queue_local_video_render_v1(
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
    or b.status is null or b.status not in ('approved','in_production','complete')
    or b.media_type is distinct from 'video'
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

create or replace function public.local_video_worker_input_v1(p_job_id uuid,p_lease_owner text)
returns jsonb language sql stable security definer
set search_path=pg_catalog,public as $$
  select jsonb_build_object(
    'id',b.id,'client_id',b.client_id,'status',b.status,
    'media_type',b.media_type,'content_format',b.content_format,'script',b.script,
    'frame_plan',b.frame_plan,'call_to_action',b.call_to_action,
    'approval_digest',j.params->>'approval_digest',
    'object_id',o.id,'object_version',o.version,'object_updated_at',o.updated_at)
  from public.agent_jobs j
  join public.client_briefs b on b.id=j.input_id and b.client_id=j.client_id
  left join storage.objects o on o.bucket_id='client-media'
    and o.name=b.client_id::text||'/video/approved-briefs/'||b.id::text||'/'
      ||(j.params->>'approval_digest')||'/'||(j.params->>'profile')||'.mp4'
  where auth.role()='service_role' and j.id=p_job_id
    and j.agent_key='local_video_render' and j.input_table='client_briefs'
    and j.status in ('claimed','running') and j.lease_owner=p_lease_owner
    and j.lease_until>statement_timestamp()
    and b.status in ('approved','in_production','complete')
    and mcp_internal.local_video_brief_digest_v1(b)=j.params->>'approval_digest'
$$;

create or replace function mcp_internal.file_local_video_render_v1(
  p_job_id uuid,p_lease_owner text,p_sha256 text,p_file_bytes bigint,
  p_width integer,p_height integer,p_fps integer,p_frames integer,
  p_object_id uuid,p_object_version text,p_object_updated_at timestamptz)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public,storage as $$
declare j public.agent_jobs%rowtype; b public.client_briefs%rowtype;
  o storage.objects%rowtype; a public.client_media_assets%rowtype;
  profile text; digest text; object_path text; result uuid;
begin
  if auth.role() is distinct from 'service_role' then raise insufficient_privilege; end if;
  select * into j from public.agent_jobs where id=p_job_id for update;
  if not found or j.agent_key is distinct from 'local_video_render'
    or j.input_table is distinct from 'client_briefs' or j.client_id is null or j.input_id is null
    or j.status not in ('claimed','running') or nullif(btrim(p_lease_owner),'') is null
    or j.lease_owner is distinct from p_lease_owner or j.lease_until is null
    or j.lease_until <= clock_timestamp() then
    raise exception 'The local render job lease is no longer current.' using errcode='23514';
  end if;
  profile:=j.params->>'profile';
  digest:=j.params->>'approval_digest';
  if profile is null or profile not in ('social','motion') or coalesce(digest,'') !~ '^[0-9a-f]{64}$'
    or coalesce(p_sha256,'') !~ '^[0-9a-f]{64}$' or coalesce(p_file_bytes,0)<=100
    or p_fps is distinct from 30 or p_frames is null or p_frames not between 1 and 18000
    or p_width is distinct from (case profile when 'social' then 1080 else 1920 end)
    or p_height is distinct from (case profile when 'social' then 1920 else 1080 end) then
    raise exception 'The MP4 receipt differs from its approved render profile.' using errcode='23514';
  end if;
  object_path:=j.client_id::text||'/video/approved-briefs/'||j.input_id::text||'/'||digest||'/'||profile||'.mp4';
  select * into b from public.client_briefs where id=j.input_id and client_id=j.client_id for update;
  if not found then raise exception 'The source video brief is unavailable.' using errcode='23514'; end if;
  select * into o from storage.objects where bucket_id='client-media' and name=object_path for share;
  if not found or o.id is distinct from p_object_id or o.version is distinct from p_object_version
    or o.updated_at is distinct from p_object_updated_at
    or o.metadata->>'size' is distinct from p_file_bytes::text then
    raise exception 'Private MP4 changed before filing.' using errcode='23514';
  end if;
  select * into a from public.client_media_assets
    where client_id=b.client_id and brief_id=b.id and storage_path=object_path;
  if found then
    if a.delivery_bytes_sha256 is distinct from p_sha256
      or not exists(select 1 from public.generated_creative_storage_attestations_v8 t
        where t.asset_id=a.id and t.storage_path=object_path and t.sha256=p_sha256
          and t.file_bytes=p_file_bytes and t.object_id=o.id
          and t.object_version is not distinct from o.version and t.object_updated_at=o.updated_at) then
      raise exception 'An existing review asset has a different receipt.' using errcode='23514';
    end if;
    return a.id;
  end if;
  if b.status is null or b.status not in ('approved','in_production','complete')
    or mcp_internal.local_video_brief_digest_v1(b) is distinct from digest then
    raise exception 'The approved video brief changed before filing.' using errcode='23514';
  end if;
  insert into public.client_media_assets
    (client_id,brief_id,media_type,content_format,title,storage_path,render_path,review_status,
      edit_stage,width,height,duration_sec,edit_plan)
  values (b.client_id,b.id,'video',b.content_format,b.title,object_path,object_path,'pending',
    'review_ready',p_width,p_height,p_frames::numeric/p_fps,
    jsonb_build_object('renderer','local-html-ffmpeg','job_id',j.id,'approval_digest',digest))
  returning id into result;
  perform public.attest_creative_storage_bytes_v6(result,object_path,p_sha256,p_file_bytes,
    o.id,o.version,o.updated_at);
  return result;
end $$;

create function public.request_local_video_v1(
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
  return mcp_internal.queue_local_video_render_v1(b.client_id,b.id,p_expected_updated_at,'social');
end $$;
revoke all on function public.request_local_video_v1(uuid,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.request_local_video_v1(uuid,timestamptz) to authenticated;

commit;
