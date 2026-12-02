begin;

-- A revision records the storyboard it replaced.
--
-- apply_video_revision_v1 (726) wrote previous_storyboard from the request
-- row itself, which is always empty, so the "before" half of every revision
-- was lost. It now keeps the brief's storyboard as it was before the update.
-- Revisions already applied cannot be backfilled: the old storyboard was
-- overwritten on the brief.

create or replace function public.apply_video_revision_v1(
  p_request_id uuid, p_storyboard jsonb, p_script text, p_frame_plan text[],
  p_call_to_action text, p_notes text
) returns uuid language plpgsql security definer
set search_path=pg_catalog,public as $$
declare r public.video_revision_requests%rowtype; b public.client_briefs%rowtype;
  profile text; render uuid; before jsonb;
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
  before := b.video_storyboard;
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
    previous_storyboard=before, revised_storyboard=p_storyboard,
    render_job_id=render, updated_at=now()
    where id=r.id;
  return render;
end $$;

commit;
