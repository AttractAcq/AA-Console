begin;

-- A VSL's storyboard brief may be filed.
--
-- The brief output guard (423) accepts a brief only from a `brief` job whose
-- idea a person or policy selected. A Motion Design VSL brief is written by a
-- `vsl_storyboard` job from a VSL request, so every VSL brief was refused with
-- "Brief output is held". The guard now also accepts a brief from a
-- vsl_storyboard job when it matches that job's open request exactly: same
-- request, same client, and the request's own holder idea. Every other path is
-- unchanged.

create or replace function public.guard_brief_output_selection_v6()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare j public.agent_jobs%rowtype;
begin
 if new.job_id is null or new.source_idea_id is null then return new; end if;
 select * into j from public.agent_jobs where id=new.job_id;
 if j.id is not null and j.agent_key='vsl_storyboard' and j.input_table='vsl_requests'
  and j.client_id is not distinct from new.client_id
  and exists(select 1 from public.vsl_requests r
   where r.id=j.input_id and r.client_id=new.client_id and r.job_id=j.id
    and r.idea_id=new.source_idea_id and r.status in ('queued','writing')) then
  return new;
 end if;
 if j.id is null or j.agent_key<>'brief' or j.input_table<>'client_ideas'
  or j.input_id is distinct from new.source_idea_id
  or j.client_id is distinct from new.client_id
  or not public.brief_job_selection_current_v6(j.id) then
  raise exception 'Brief output is held: the selected idea or client is stale.'
   using errcode='42501'; end if;
 return new;
end $$;
revoke all on function public.guard_brief_output_selection_v6() from public,anon,authenticated,service_role;

commit;
