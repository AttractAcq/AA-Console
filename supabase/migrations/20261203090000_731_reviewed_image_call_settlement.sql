begin;

-- Enrolled creative image, carousel and story builds reserve each GPT-Image-2
-- call as its own turn, sized by agent-runtime/src/orchestration/hard-budget.ts.
-- The Images API publishes no per-image output-token ceiling, so a charge
-- above the reservation is recorded in full, as the reviewed single-image
-- permit (707) already does, and reduces the shared balance. The runtime
-- holds the job's further image calls once that happens.
create function public.settle_image_agent_budget_turn(p_job_id uuid,p_attempt integer,p_owner text,
  p_turn integer,p_usd numeric) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare j public.agent_jobs; r agent_budget_private.reservations;
begin
  if auth.role() is distinct from 'service_role' then raise insufficient_privilege; end if;
  if p_turn is null or p_turn<1 or p_usd is null or p_usd<=0 or p_usd>100000 or p_usd<>round(p_usd,6) then
    raise exception 'Invalid hard-budget settlement';
  end if;
  select * into strict j from public.agent_jobs where id=p_job_id;
  if j.agent_key<>'creative_build' then raise exception 'Invalid hard-budget settlement'; end if;
  select * into r from agent_budget_private.reservations
    where job_id=p_job_id and attempt=p_attempt and lease_owner=p_owner and turn=p_turn;
  if not found then raise exception 'Unknown reservation or conflicting settlement'; end if;
  perform 1 from agent_budget_private.caps where client_id=r.client_id and month=r.month for update;
  update agent_budget_private.caps set reservation_revision=reservation_revision+1
    where client_id=r.client_id and month=r.month;
  update agent_budget_private.reservations set reserved_usd=greatest(reserved_usd,p_usd),actual_usd=p_usd
    where job_id=p_job_id and attempt=p_attempt and lease_owner=p_owner and turn=p_turn
      and (actual_usd is null or actual_usd=p_usd);
  if not found then raise exception 'Unknown reservation or conflicting settlement'; end if;
end $$;
revoke all on function public.settle_image_agent_budget_turn(uuid,integer,text,integer,numeric) from public,anon,authenticated;
grant execute on function public.settle_image_agent_budget_turn(uuid,integer,text,integer,numeric) to service_role;

commit;
