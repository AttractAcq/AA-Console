begin;

-- Phase 1 of the local video worker: a video brief carries a storyboard.
--
-- The storyboard is the motion-graphics contract the worker renders: per scene
-- the voiceover line, the words on screen, the animated template, transition,
-- sound cue and length; per video the aspect, voice, music and captions. It is
-- written by the brief agent (agent-runtime/src/agents/brief/storyboard.ts),
-- which also derives script and frame_plan from it so the current caption
-- renderer keeps working until the scene engine lands.
--
-- The approval digest now covers the storyboard. Editing it after approval
-- invalidates any render queued against the old version, exactly as editing
-- the script already did.

alter table public.client_briefs
  add column video_storyboard jsonb;

alter table public.client_briefs
  add constraint client_briefs_video_storyboard_shape check (
    video_storyboard is null
    or (jsonb_typeof(video_storyboard) = 'object'
        and jsonb_typeof(video_storyboard->'scenes') = 'array'
        and media_type is not distinct from 'video')
  );

comment on column public.client_briefs.video_storyboard is
  'Motion-graphics storyboard for the local video worker: scenes (voiceover, on-screen text, template, transition, sfx, seconds) plus aspect, voice, music and captions. Covered by the local video approval digest.';

create or replace function mcp_internal.local_video_brief_digest_v1(b public.client_briefs)
returns text language sql stable set search_path=pg_catalog,public set timezone='UTC' as $$
  select encode(sha256(convert_to(jsonb_build_object(
    'id',b.id,'client_id',b.client_id,'updated_at',b.updated_at,'status',b.status,
    'media_type',b.media_type,'content_format',b.content_format,'script',b.script,
    'frame_plan',b.frame_plan,'call_to_action',b.call_to_action,
    'video_storyboard',b.video_storyboard)::text,'UTF8')),'hex')
$$;

create or replace function public.local_video_worker_input_v1(p_job_id uuid,p_lease_owner text)
returns jsonb language sql stable security definer
set search_path=pg_catalog,public as $$
  select jsonb_build_object(
    'id',b.id,'client_id',b.client_id,'status',b.status,
    'media_type',b.media_type,'content_format',b.content_format,'script',b.script,
    'frame_plan',b.frame_plan,'call_to_action',b.call_to_action,
    'video_storyboard',b.video_storyboard,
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

commit;
