begin;

-- PostgREST exposes public RPCs to the worker. The internal filing function
-- still owns the transactional lease, approval and object-version checks.
create function public.local_video_worker_input_v1(p_job_id uuid,p_lease_owner text)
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
    and j.lease_until>statement_timestamp() and b.status='approved'
    and mcp_internal.local_video_brief_digest_v1(b)=j.params->>'approval_digest'
$$;

create function public.file_local_video_worker_render_v1(
  p_job_id uuid,p_lease_owner text,p_sha256 text,p_file_bytes bigint,
  p_width integer,p_height integer,p_fps integer,p_frames integer,
  p_object_id uuid,p_object_version text,p_object_updated_at timestamptz)
returns uuid language sql security invoker
set search_path=pg_catalog,public as $$
  select mcp_internal.file_local_video_render_v1(
    p_job_id,p_lease_owner,p_sha256,p_file_bytes,p_width,p_height,p_fps,p_frames,
    p_object_id,p_object_version,p_object_updated_at)
$$;

revoke all on function public.local_video_worker_input_v1(uuid,text) from public,anon,authenticated;
revoke all on function public.file_local_video_worker_render_v1(uuid,text,text,bigint,integer,integer,integer,integer,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.local_video_worker_input_v1(uuid,text) to service_role;
grant execute on function public.file_local_video_worker_render_v1(uuid,text,text,bigint,integer,integer,integer,integer,uuid,text,timestamptz) to service_role;

commit;
