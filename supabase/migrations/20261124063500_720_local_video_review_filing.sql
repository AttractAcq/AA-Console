begin;

-- Render objects are written by the trusted worker. Client upload permissions
-- continue to apply to the other client-media paths.
create policy local_video_render_insert_v1 on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'client-media' or name !~ '^[^/]+/video/approved-briefs/');
create policy local_video_render_update_v1 on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'client-media' or name !~ '^[^/]+/video/approved-briefs/')
  with check (bucket_id <> 'client-media' or name !~ '^[^/]+/video/approved-briefs/');
create policy local_video_render_delete_v1 on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'client-media' or name !~ '^[^/]+/video/approved-briefs/');

create function mcp_internal.file_local_video_render_v1(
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
  if b.status is distinct from 'approved'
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
revoke all on function mcp_internal.file_local_video_render_v1(uuid,text,text,bigint,integer,integer,integer,integer,uuid,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function mcp_internal.file_local_video_render_v1(uuid,text,text,bigint,integer,integer,integer,integer,uuid,text,timestamptz)
  to service_role;

commit;
