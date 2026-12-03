begin;

-- A locally rendered video is one finished file. Its rights evidence is the
-- MP4's own attested bytes.
--
-- Since 730 the local video worker files a reel or Story as one MP4 with no
-- frame rows. Three gates still assumed every non-single creative is a set of
-- frames or an image-builder render, so such a video could not be approved:
--   * creative_frame_storage_identities_v8 (604) raised for a reel with fewer
--     than two frame rows, so the attest route answered 409;
--   * generated_creative_rights_source_hash_v8 (663) returned null for any
--     video or any asset with a render_path;
--   * declare_generated_creative_rights_v8 (663) required a creative_renders
--     row, which the local renderer never writes.
-- Without rights, request_video_seat_review_v6 (406) refuses the sign-off.
--
-- local_video_render_evidence_v9 names exactly one kind of asset: a video the
-- local renderer filed through file_local_video_render_v1 (724), with no frame
-- rows, at its deterministic render path, whose job row matches. For that
-- asset the stored MP4 is the single file of evidence. Every other asset,
-- including framed carousels, stories and reels, is checked exactly as before.

create function public.local_video_render_evidence_v9(p_asset_id uuid)
returns boolean language plpgsql stable security definer
set search_path=pg_catalog,public as $$
declare a public.client_media_assets%rowtype;
  v_job_id text; v_digest text;
begin
  select * into a from public.client_media_assets where id=p_asset_id;
  if a.id is null or a.media_type is distinct from 'video'
    or a.content_format not in ('single','story','reel')
    or a.brief_id is null
    or nullif(btrim(a.render_path),'') is null
    or a.render_path is distinct from a.storage_path
    or a.edit_plan->>'renderer' is distinct from 'local-html-ffmpeg' then
    return false;
  end if;
  v_job_id:=a.edit_plan->>'job_id';
  v_digest:=a.edit_plan->>'approval_digest';
  if coalesce(v_job_id,'') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(v_digest,'') !~ '^[0-9a-f]{64}$'
    or a.storage_path !~ ('^'||a.client_id::text||'/video/approved-briefs/'
      ||a.brief_id::text||'/'||v_digest||'/(social|motion)\.mp4$') then
    return false;
  end if;
  if exists(select 1 from public.client_media_frames f where f.asset_id=a.id) then
    return false;
  end if;
  return exists(select 1 from public.agent_jobs j
    where j.id=v_job_id::uuid and j.agent_key='local_video_render'
      and j.client_id=a.client_id and j.input_table='client_briefs'
      and j.input_id=a.brief_id and j.params->>'approval_digest'=v_digest);
end $$;
revoke all on function public.local_video_render_evidence_v9(uuid)
  from public,anon,authenticated,service_role;

-- 604, plus: a frameless local render has no frames to inspect, like a single.
create or replace function public.creative_frame_storage_identities_v8(p_asset_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,storage as $$
declare a public.client_media_assets%rowtype;
  v_frames jsonb; v_count integer; v_found integer;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Only the trusted verifier may read frame identity.' using errcode='42501';
  end if;
  select * into a from public.client_media_assets where id=p_asset_id;
  if a.id is null then raise exception 'Asset not found.' using errcode='23514'; end if;
  if a.content_format='single' then return null; end if;
  if public.local_video_render_evidence_v9(a.id) then return null; end if;
  select count(*),count(o.id),jsonb_agg(jsonb_build_object(
      'frame_id',f.id,'position',f.position,'storage_path',f.storage_path,
      'object_id',o.id,'object_version',o.version,'object_updated_at',o.updated_at,
      'caption',f.caption) order by f.position)
    into v_count,v_found,v_frames
  from public.client_media_frames f
  left join storage.objects o on o.bucket_id='client-media' and o.name=f.storage_path
  where f.asset_id=a.id;
  if v_count < (case when a.content_format='story' then 1 else 2 end) or v_found<>v_count or
    (v_frames->0->>'storage_path') is distinct from a.storage_path or
    exists(select 1 from (
      select f.position,row_number() over(order by f.position) as expected
      from public.client_media_frames f where f.asset_id=a.id
    ) numbered where numbered.position<>numbered.expected) then
    raise exception 'The ordered creative frames or stored files are incomplete.'
      using errcode='23514';
  end if;
  return jsonb_build_object('asset_id',a.id,'client_id',a.client_id,
    'content_format',a.content_format,'frames',v_frames);
end $$;

-- 663, plus: a frameless local render hashes its attested MP4. Image and text
-- hashes are byte-for-byte what 663 produced, so existing declarations stay
-- bound; the render keys are added only for a local render.
create or replace function public.generated_creative_rights_source_hash_v8(p_asset_id uuid)
returns text language plpgsql stable security definer
set search_path=pg_catalog,public,storage as $$
declare a public.client_media_assets%rowtype;
  o storage.objects%rowtype;
  v_attestation public.generated_creative_storage_attestations_v8%rowtype;
  v_frames jsonb;
  v_local boolean;
begin
  select * into a from public.client_media_assets where id=p_asset_id;
  if a.id is null or auth.role() not in ('authenticated','service_role')
    or (auth.role()='authenticated' and not public.can_access_client(a.client_id))
    or a.delivery_bytes_sha256 is null
    or a.archived_at is not null then return null; end if;
  v_local:=public.local_video_render_evidence_v9(a.id);
  if not v_local and (a.media_type not in ('image','text')
    or a.content_format not in ('single','carousel','story')
    or a.render_path is not null) then return null; end if;
  select * into o from storage.objects
    where bucket_id='client-media' and name=a.storage_path;
  if o.id is null then return null; end if;
  select * into v_attestation from public.generated_creative_storage_attestations_v8
    where asset_id=a.id;
  if v_attestation.asset_id is null
    or v_attestation.storage_path is distinct from a.storage_path
    or v_attestation.sha256 is distinct from a.delivery_bytes_sha256
    or v_attestation.object_id is distinct from o.id
    or v_attestation.object_version is distinct from o.version
    or v_attestation.object_updated_at is distinct from o.updated_at then
    return null; end if;
  if not v_local and a.content_format in ('carousel','story') then
    if not public.framed_creative_evidence_current_v8(a.id) then return null; end if;
    select jsonb_agg(jsonb_build_object(
      'frame_id',f.id,'position',f.position,'path',f.storage_path,
      'caption',f.caption,'sha256',b.sha256,'bytes',b.file_bytes,
      'object_id',b.object_id,'object_version',b.object_version,
      'object_updated_at',b.object_updated_at) order by f.position)
      into v_frames
    from public.client_media_frames f
    join public.creative_frame_bytes_v8 b on b.frame_id=f.id and b.asset_id=a.id
    where f.asset_id=a.id;
  end if;
  return encode(sha256(convert_to((jsonb_build_object(
    'asset_id',a.id,'client_id',a.client_id,'storage_path',a.storage_path,
    'file_sha256',a.delivery_bytes_sha256,'object_id',o.id,
    'object_version',o.version,'object_updated_at',o.updated_at,
    'file_bytes',v_attestation.file_bytes,
    'frames',v_frames)
    || case when v_local then jsonb_build_object(
      'render_path',a.render_path,'renderer','local-html-ffmpeg',
      'render_job_id',a.edit_plan->>'job_id',
      'content_format',a.content_format,'media_type',a.media_type)
      else '{}'::jsonb end)::text,'UTF8')),'hex');
end $$;

-- 663, plus: a filed local render stands in for a completed creative_renders row.
create or replace function public.declare_generated_creative_rights_v8(
  p_asset_id uuid,p_rights text,p_basis text
) returns uuid language plpgsql volatile security definer
set search_path=pg_catalog,public,storage set timezone='UTC' as $$
declare a public.client_media_assets%rowtype;
  v_hash text; v_id uuid;
begin
  if auth.role()<>'authenticated' or auth.uid() is null
    or public.current_role_of() is null then
    raise exception 'A provisioned human must declare creative rights.' using errcode='42501';
  end if;
  select * into a from public.client_media_assets where id=p_asset_id for update;
  if a.id is null or not (coalesce(public.is_admin(),false)
    or coalesce(auth.uid()=public.active_video_approval_manager(a.client_id),false)) then
    raise exception 'Only the client manager or admin may declare creative rights.' using errcode='42501';
  end if;
  if p_rights not in ('client_owned','licensed','agency_owned')
    or length(btrim(coalesce(p_basis,''))) not between 20 and 1000 then
    raise exception 'Choose a rights category and record its evidence in 20–1000 characters.'
      using errcode='23514';
  end if;
  if a.review_status<>'pending' or a.human_approved_at is not null
    or not (exists(select 1 from public.creative_renders r
        where r.asset_id=a.id and r.status='done')
      or public.local_video_render_evidence_v9(a.id)) then
    raise exception 'Only a pending, completed generated creative may receive this declaration.'
      using errcode='23514';
  end if;
  v_hash:=public.generated_creative_rights_source_hash_v8(a.id);
  if v_hash is null then
    raise exception 'Attest the current stored file and every frame before declaring rights.'
      using errcode='23514';
  end if;
  insert into public.generated_creative_rights_declarations_v8
    (asset_id,client_id,source_hash,file_sha256,usage_rights,basis,declared_by)
  values(a.id,a.client_id,v_hash,a.delivery_bytes_sha256,p_rights,btrim(p_basis),auth.uid())
  returning id into v_id;
  update public.client_media_assets set usage_rights=p_rights where id=a.id;
  return v_id;
end $$;

revoke all on function public.creative_frame_storage_identities_v8(uuid)
  from public,anon,authenticated;
grant execute on function public.creative_frame_storage_identities_v8(uuid) to service_role;
revoke all on function public.generated_creative_rights_source_hash_v8(uuid)
  from public,anon,authenticated;
grant execute on function public.generated_creative_rights_source_hash_v8(uuid)
  to authenticated,service_role;
revoke all on function public.declare_generated_creative_rights_v8(uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.declare_generated_creative_rights_v8(uuid,text,text)
  to authenticated;
select public.lock_down_definer_functions();
commit;
