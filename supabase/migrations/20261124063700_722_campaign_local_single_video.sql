begin;

create or replace function enqueue_workflow_step_job(
  p_run workflow_runs, p_step workflow_steps, p_resolved_input uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_brief client_briefs;
  v_prior video_render_candidates;
  v_generation_id uuid;
  v_render_id uuid;
  v_job_id uuid;
  v_params jsonb;
begin
  if auth.role() <> 'service_role' then raise exception 'AUTH: service role required'; end if;
  v_params := p_step.input_params || jsonb_build_object(
    'v5_workflow_run_id', p_run.id, 'v5_step_key', p_step.step_key);
  if p_step.agent_key = 'local_video_render' then
    if p_run.kind is distinct from 'campaign_sweep'
      or p_run.input_snapshot->>'local_single_video' is distinct from 'true'
      or p_step.input_table is distinct from 'client_briefs' then
      raise exception 'Local render requires an enabled campaign video step.';
    end if;
    select * into v_brief from client_briefs
      where id=p_resolved_input and client_id=p_run.client_id for update;
    if not found or v_brief.status is distinct from 'approved'
      or v_brief.media_type is distinct from 'video'
      or coalesce(v_brief.content_format::text, '') not in ('single','story','reel')
      or nullif(btrim(v_brief.script),'') is null
      or coalesce(cardinality(v_brief.frame_plan),0)=0 then
      raise exception 'Approve the exact video brief with its storyboard before generating.';
    end if;
    v_params := v_params || jsonb_build_object('profile','social',
      'approval_digest',mcp_internal.local_video_brief_digest_v1(v_brief));
  elsif p_step.agent_key = 'creative_build' then
    if p_step.input_table <> 'client_briefs' then
      raise exception 'Creative workflow step requires a brief.';
    end if;
    select * into v_brief from client_briefs where id = p_resolved_input;
    if not found or v_brief.client_id <> p_run.client_id then
      raise exception 'Creative brief is missing or belongs to another client.';
    end if;
    if v_brief.media_type = 'video' and
      ((v_brief.content_format <> 'reel' and not (
        p_run.kind = 'campaign_sweep' and (
          (v_brief.content_format = 'story' and p_step.input_params->>'campaign_video_story' = 'true')
          or (v_brief.content_format = 'single' and p_step.input_params->>'campaign_video_single' = 'true')
        ) is true
      )) or
        coalesce(v_brief.format_code, 'F6') not in ('F6', 'F7')) then
      raise exception 'Opening stills require a Phase 1 Reel, campaign video Story, or campaign single-video post.';
    end if;
    insert into creative_generations
      (client_id, brief_id, media_type, quality, size, created_by, remake_feedback)
    values (p_run.client_id, p_resolved_input,
      case when v_brief.media_type = 'video' then 'image'::media_type else v_brief.media_type end,
      'high', '1024x1536', p_run.created_by,
      nullif(btrim(p_step.input_params->>'v5_source_rebuild_feedback'), ''))
    returning id into v_generation_id;
    insert into creative_renders
      (generation_id, client_id, quality, size, created_by)
    values (v_generation_id, p_run.client_id, 'high', '1024x1536', p_run.created_by)
    returning id into v_render_id;
    v_params := v_params || jsonb_build_object('render_id', v_render_id);
  elsif p_step.agent_key = 'video_edit' and p_step.input_table = 'client_media_assets' then
    select * into v_prior from video_render_candidates c
      where c.asset_id = p_resolved_input and c.client_id = p_run.client_id
        and c.verdict = 'rejected'
      order by c.attempt desc, c.created_at desc, c.id desc limit 1;
    if found then
      v_params := v_params || jsonb_build_object('v5_video_revision',
        jsonb_build_object('candidate_id', v_prior.id,
          'reason', left(v_prior.rejection_reason, 1000),
          'edit_plan', v_prior.edit_plan));
    end if;
  end if;
  v_job_id := enqueue_agent_job_internal(
    p_step.agent_key, p_run.client_id, p_step.input_table, p_resolved_input,
    p_run.created_by, v_params, 'V5 workflow step queued.');
  if v_generation_id is not null then
    update creative_generations set job_id = v_job_id where id = v_generation_id;
    update creative_renders set job_id = v_job_id where id = v_render_id;
  end if;
  return v_job_id;
end;
$$;

create or replace function accept_workflow_step(
  p_step_id uuid, p_artifact_kind text, p_record_id uuid,
  p_version_key text, p_qa_evidence jsonb
) returns workflow_steps
language plpgsql security definer set search_path to 'public' as $$
declare v_step workflow_steps; v_run workflow_runs; v_job agent_jobs;
  v_exists boolean;
begin
  if auth.role() <> 'service_role' then raise exception 'AUTH: service role required'; end if;
  select * into v_step from workflow_steps where id = p_step_id for update;
  if not found then raise exception 'No such workflow step.'; end if;
  select * into v_run from workflow_runs where id = v_step.run_id for update;
  if v_step.status = 'completed' then
    if exists (select 1 from workflow_artifacts a where a.step_id = p_step_id
      and a.artifact_kind = p_artifact_kind and a.record_id = p_record_id
      and a.version_key = p_version_key and a.qa_evidence = p_qa_evidence) then
      return v_step;
    end if;
    raise exception 'idempotency_conflict';
  end if;
  if v_step.status <> 'needs_internal_qa' or v_run.status not in ('running', 'needs_internal_qa') then
    raise exception 'Only a completed job awaiting internal QA can be accepted.';
  end if;
  select * into v_job from agent_jobs where id = v_step.job_id;
  if v_job.status <> 'completed' then raise exception 'Agent job is not complete.'; end if;
  if nullif(btrim(coalesce(p_artifact_kind, '')), '') is null or p_record_id is null
     or nullif(btrim(coalesce(p_version_key, '')), '') is null
     or p_qa_evidence is null or jsonb_typeof(p_qa_evidence) <> 'object'
     or p_qa_evidence->>'result' is distinct from 'pass'
     or jsonb_typeof(p_qa_evidence->'checks') is distinct from 'array'
     or jsonb_array_length(p_qa_evidence->'checks') = 0 then
    raise exception 'Accepted output needs an artefact, version and QA evidence.';
  end if;
  -- An artefact ID is not evidence if it names nothing, or another client's
  -- record. Only these known domain outputs may satisfy a workflow step.
  v_exists := case p_artifact_kind
    when 'agent_record' then exists (select 1 from client_agent_records a
      where a.id = p_record_id and a.client_id = v_run.client_id
        and a.job_id = v_step.job_id and nullif(btrim(a.body), '') is not null)
    when 'idea' then exists (select 1 from client_ideas a
      where a.id = p_record_id and a.client_id = v_run.client_id
        and a.job_id = v_step.job_id and nullif(btrim(a.title), '') is not null)
    when 'brief' then exists (select 1 from client_briefs a
      where a.id = p_record_id and a.client_id = v_run.client_id
        and a.job_id = v_step.job_id and nullif(btrim(a.body), '') is not null)
    when 'asset' then exists (select 1 from client_media_assets a
      where a.id = p_record_id and a.client_id = v_run.client_id
        and (
          (v_step.agent_key = 'video_build' and v_step.input_table = 'client_briefs'
            and a.brief_id = v_step.resolved_input_id
            and exists (select 1 from workflow_steps prior_step
              join workflow_artifacts prior_asset on prior_asset.step_id = prior_step.id
              where prior_step.run_id = v_run.id
                and prior_step.step_key = any(v_step.dependencies)
                and prior_asset.artifact_kind = 'asset'
                and prior_asset.record_id = a.id))
          or (v_step.agent_key = 'local_video_render'
            and v_step.input_table = 'client_briefs' and a.brief_id = v_step.resolved_input_id
            and a.edit_plan->>'renderer' = 'local-html-ffmpeg'
            and a.edit_plan->>'approval_digest' = v_job.params->>'approval_digest'
            and a.storage_path = v_run.client_id::text||'/video/approved-briefs/'
              ||v_step.resolved_input_id::text||'/'||(v_job.params->>'approval_digest')||'/social.mp4')
          or (v_step.agent_key not in ('video_build','local_video_render')
            and v_step.input_table = 'client_briefs' and a.brief_id = v_step.resolved_input_id
            and a.created_at >= v_job.created_at)
          or (v_step.input_table = 'client_media_assets' and a.id = v_step.resolved_input_id
            and a.updated_at >= v_job.created_at)
        ) and (
          (v_step.agent_key = 'video_build' and exists (
            select 1 from client_media_frames f where f.asset_id = a.id)
            and not exists (select 1 from client_media_frames f
              where f.asset_id = a.id and nullif(btrim(f.clip_path), '') is null))
          or (v_step.agent_key in ('video_edit', 'source_video_edit')
            and nullif(btrim(a.render_path), '') is not null)
          or (v_step.agent_key not in ('video_build', 'video_edit', 'source_video_edit')
            and nullif(btrim(a.storage_path), '') is not null)
        ))
    when 'page' then exists (select 1 from client_pages a
      where a.id = p_record_id and a.client_id = v_run.client_id
        and a.job_id = v_step.job_id and nullif(btrim(a.body), '') is not null)
    when 'sales_agent' then exists (select 1 from client_sales_agents a
      where a.id = p_record_id and a.client_id = v_run.client_id
        and a.job_id = v_step.job_id and a.built_at is not null
        and nullif(btrim(a.system_prompt), '') is not null)
    else false end;
  if not v_exists then raise exception 'Accepted artefact is missing or belongs to another client.'; end if;
  insert into workflow_artifacts (run_id, step_id, artifact_kind, record_id, version_key, qa_evidence)
  values (v_run.id, v_step.id, btrim(p_artifact_kind), p_record_id, btrim(p_version_key), p_qa_evidence)
  on conflict (step_id, artifact_kind, record_id, version_key) do nothing;
  update workflow_steps set status = 'completed', blocker = null,
    completed_at = now(), updated_at = now() where id = v_step.id returning * into v_step;
  if not exists (select 1 from workflow_steps where run_id = v_run.id and status <> 'completed') then
    update workflow_runs set status = 'awaiting_human_approval', blocker = null, updated_at = now()
    where id = v_run.id;
  end if;
  return v_step;
end;
$$;

create or replace function public.accept_ready_campaign_workflow_steps_v7(p_limit integer default 20)
returns table (steps_accepted integer, steps_blocked integer)
language plpgsql security definer set search_path = public as $$
declare
  v_step workflow_steps;
  v_run workflow_runs;
  v_job agent_jobs;
  v_output jsonb;
  v_source jsonb;
  v_candidate jsonb;
  v_kind text;
  v_reason text;
  v_count integer;
  v_missing integer;
  v_record_id uuid;
  v_version text;
  v_evidence jsonb;
  v_accepted integer := 0;
  v_blocked integer := 0;
begin
  if auth.role() <> 'service_role' then raise exception 'AUTH: service role required'; end if;
  if p_limit not between 1 and 50 then raise exception 'Limit must be 1..50'; end if;

  for v_step in
    select s.* from workflow_steps s
    join workflow_runs r on r.id = s.run_id
    where r.kind = 'campaign_sweep'
      and r.status = 'needs_internal_qa'
      and s.status = 'needs_internal_qa'
      and s.agent_key <> 'google_search_copy'
    order by r.deadline_at, s.created_at, s.id
    for update of s skip locked limit p_limit
  loop
    select * into v_run from workflow_runs where id = v_step.run_id;
    select * into v_job from agent_jobs where id = v_step.job_id;
    v_output := null;
    v_source := null;
    v_candidate := null;
    v_kind := null;
    v_reason := null;
    v_count := 0;
    v_missing := 0;
    if v_job.status is distinct from 'completed' then
      v_reason := 'The workflow job is not completed.';
    elsif v_step.agent_key = 'ideation' then
      select count(*), (array_agg(to_jsonb(i) order by i.created_at))[1]
        into v_count, v_output from client_ideas i where i.job_id = v_job.id;
      v_kind := 'idea';
      if v_count <> 1 then v_reason := 'Daily ideation must produce exactly one idea.';
      elsif nullif(btrim(v_output->>'title'), '') is null
         or length(btrim(coalesce(v_output->>'body', ''))) < 20
         or nullif(btrim(v_output->>'source_question'), '') is null
         or v_output->>'client_id' is distinct from v_run.client_id::text
         or v_output->>'campaign_id' is distinct from v_run.campaign_id::text
         or (v_step.input_params ? 'pillar_id'
           and v_output->>'pillar_id' is distinct from v_step.input_params->>'pillar_id')
         or v_output->>'target_platform' is distinct from v_step.input_params->>'target_platform'
         or v_output->>'content_format' is distinct from v_step.input_params->>'content_format'
         or v_output->>'media_type' is distinct from v_step.input_params->>'media_type'
      then v_reason := 'Generated idea failed client, campaign, pillar, format or source checks.';
      end if;
    elsif v_step.agent_key = 'brief' then
      select count(*), (array_agg(to_jsonb(b) order by b.created_at))[1]
        into v_count, v_output from client_briefs b where b.job_id = v_job.id;
      select to_jsonb(i) into v_source from client_ideas i
        where i.id = v_step.resolved_input_id;
      v_kind := 'brief';
      if v_count <> 1 then v_reason := 'Daily briefing must produce exactly one brief.';
      elsif v_source is null or v_output->>'client_id' is distinct from v_run.client_id::text
         or v_output->>'source_idea_id' is distinct from v_step.resolved_input_id::text
         or length(btrim(coalesce(v_output->>'body', ''))) < 80
         or v_output->>'content_format' is distinct from v_source->>'content_format'
         or v_output->>'media_type' is distinct from v_source->>'media_type'
         or v_output->>'target_platform' is distinct from v_source->>'target_platform'
      then v_reason := 'Generated brief failed idea lineage, format or substance checks.';
      end if;
    elsif v_step.agent_key = 'local_video_render' then
      select to_jsonb(a) into v_output
      from client_media_assets a
      join client_briefs b on b.id=a.brief_id and b.client_id=a.client_id
      join public.generated_creative_storage_attestations_v8 t on t.asset_id=a.id
      join storage.objects o on o.id=t.object_id and o.bucket_id='client-media'
        and o.name=t.storage_path and o.version is not distinct from t.object_version
        and o.updated_at=t.object_updated_at and o.metadata->>'size'=t.file_bytes::text
      where a.client_id=v_run.client_id and a.brief_id=v_step.resolved_input_id
        and a.media_type='video' and a.content_format=b.content_format
        and a.storage_path=v_run.client_id::text||'/video/approved-briefs/'
          ||b.id::text||'/'||(v_job.params->>'approval_digest')||'/social.mp4'
        and a.render_path=a.storage_path and t.storage_path=a.storage_path
        and a.delivery_bytes_sha256=t.sha256
        and a.edit_plan->>'renderer'='local-html-ffmpeg'
        and a.edit_plan->>'approval_digest'=v_job.params->>'approval_digest'
        and b.status='approved'
        and mcp_internal.local_video_brief_digest_v1(b)=v_job.params->>'approval_digest';
      v_kind := 'asset';
      if v_output is null then
        v_reason := 'Local video has no verified private MP4 for the exact approved brief.';
      end if;
    elsif v_step.agent_key = 'creative_build' then
      select count(*), (array_agg(to_jsonb(a) order by a.created_at))[1]
        into v_count, v_output from client_media_assets a
        where a.brief_id = v_step.resolved_input_id
          and a.client_id = v_run.client_id and a.created_at >= v_job.created_at;
      select to_jsonb(b) into v_source from client_briefs b
        where b.id = v_step.resolved_input_id;
      v_kind := 'asset';
      if v_count <> 1 then v_reason := 'Creative build must produce exactly one asset.';
      elsif v_source is null or nullif(btrim(v_output->>'storage_path'), '') is null
         or v_output->>'content_format' is distinct from v_source->>'content_format'
         or v_output->>'media_type' is distinct from v_source->>'media_type'
      then v_reason := 'Created asset failed brief, format or storage checks.';
      end if;
    elsif v_step.agent_key = 'video_build' then
      select to_jsonb(a) into v_output from client_media_assets a
      join workflow_artifacts prior on prior.record_id = a.id and prior.artifact_kind = 'asset'
      join workflow_steps prior_step on prior_step.id = prior.step_id
      where prior.run_id = v_run.id and prior_step.step_key = any(v_step.dependencies)
        and a.brief_id = v_step.resolved_input_id and a.client_id = v_run.client_id
      order by prior.accepted_at desc limit 1;
      v_kind := 'asset';
      if v_output is not null then
        select count(*), count(*) filter (where nullif(btrim(clip_path), '') is null)
          into v_count, v_missing from client_media_frames
          where asset_id = (v_output->>'id')::uuid;
      end if;
      if v_output is null then
        v_reason := 'Video build has no accepted opening asset.';
      elsif v_count < 2 or v_missing > 0 then
        -- video_build completes after scheduling a paid Higgsfield collection.
        -- A queued/running follow-up is not a finished motion step; leave QA
        -- pending until it persists every clip or fails with no continuation.
        if exists (select 1 from agent_jobs follow_up
          where follow_up.id <> v_job.id and follow_up.agent_key = 'video_build'
            and follow_up.input_table = 'client_briefs'
            and follow_up.input_id = v_step.resolved_input_id
            and follow_up.params->>'v5_workflow_run_id' = v_run.id::text
            and follow_up.params->>'v5_step_key' = v_step.step_key
            and follow_up.status in ('queued', 'claimed', 'running')) then
          continue;
        end if;
        v_reason := 'Video build has no complete clips and no active collection job.';
      end if;
    elsif v_step.agent_key = 'video_edit' then
      select to_jsonb(a) into v_output from client_media_assets a
        where a.id = v_step.resolved_input_id and a.client_id = v_run.client_id;
      select to_jsonb(c) into v_candidate from video_render_candidates c
        where c.job_id = v_job.id and c.asset_id = v_step.resolved_input_id
          and c.verdict = 'accepted'
        order by c.attempt desc limit 1;
      v_kind := 'asset';
      if v_output is null or v_candidate is null
         or v_output->>'render_path' is distinct from v_candidate->>'render_path'
         or v_candidate->'media_probe'->>'result' is distinct from 'pass'
         or v_candidate->'creative_review'->>'result' is distinct from 'pass'
      then v_reason := 'Final reel has no matching accepted media and creative review.';
      end if;
    else
      v_reason := 'No internal QA policy exists for this daily step.';
    end if;

    if v_reason is not null then
      update workflow_steps set status = 'blocked', blocker = v_reason,
        updated_at = now() where id = v_step.id;
      update workflow_runs set status = 'blocked', blocker = v_reason,
        updated_at = now() where id = v_run.id;
      v_blocked := v_blocked + 1;
      continue;
    end if;
    if v_kind='asset' and nullif(v_output->>'delivery_bytes_sha256','') is null then
      update workflow_steps set blocker='Waiting for exact stored-file SHA-256 attestation.',
        updated_at=now() where id=v_step.id;
      continue;
    end if;
    v_record_id := (v_output->>'id')::uuid;
    v_version := case when v_step.agent_key = 'video_edit'
      then md5(v_candidate->>'render_path') else md5(v_output::text) end;
    v_evidence := jsonb_build_object(
      'result', 'pass', 'checks', case v_step.agent_key
        when 'ideation' then jsonb_build_array('one_output', 'client_campaign_pillar', 'destination_format', 'source_question')
        when 'brief' then jsonb_build_array('one_output', 'accepted_idea_lineage', 'destination_format', 'body_substance')
        when 'local_video_render' then jsonb_build_array('exact_approved_brief', 'private_mp4_attestation')
        when 'creative_build' then jsonb_build_array('one_output', 'brief_lineage', 'destination_format', 'stored_asset')
        when 'video_build' then jsonb_build_array('accepted_opening_asset', 'all_shots_rendered')
        else jsonb_build_array('exact_render_path', 'media_probe_pass', 'creative_review_pass') end,
      'job_id', v_job.id, 'output_hash', md5(v_output::text),
      'candidate_id', v_candidate->>'id',
      'candidate_render_path', v_candidate->>'render_path',
      'media_probe', v_candidate->'media_probe',
      'creative_review', v_candidate->'creative_review',
      'source_fingerprint', case when v_kind='asset' then
        (select fingerprint from public.delivery_source_catalog_v6
          where entity_kind='content_asset' and source_key=v_record_id::text
            and client_id=v_run.client_id) else null end);
    perform accept_workflow_step(v_step.id, v_kind, v_record_id, v_version, v_evidence);
    v_accepted := v_accepted + 1;
  end loop;
  return query select v_accepted, v_blocked;
end;
$$;

commit;
