begin;

alter table agent_budget_private.reservations
  drop constraint reservations_reserved_usd_check,
  add constraint reservations_reserved_usd_check
    check (reserved_usd>0 or (turn=0 and reserved_usd=0));

create or replace function public.reserve_agent_budget_turn(p_job_id uuid,p_attempt integer,p_owner text,
  p_turn integer,p_usd numeric) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare
  j public.agent_jobs;
  m date := date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
  cap numeric; booked numeric;
  zero_cost_worker boolean;
begin
  if auth.role() is distinct from 'service_role' then raise insufficient_privilege; end if;
  select * into strict j from public.agent_jobs where id=p_job_id for update;
  zero_cost_worker := j.agent_key in ('campaign_sweep','local_video_render');
  if not j.hard_budget_required or j.attempts is distinct from p_attempt
    or p_owner is null or j.lease_owner is distinct from p_owner or j.lease_until is null
    or j.lease_until<=clock_timestamp() or p_turn is null or p_turn<0
    or j.status::text <> (case when p_turn=0 then 'claimed' else 'running' end)
    or p_usd is null or (zero_cost_worker and (p_turn<>0 or p_usd<>0))
    or (not zero_cost_worker and not (p_usd>0 and p_usd<=100000)) or p_usd<>round(p_usd,6) then
    raise exception 'Invalid hard-budget reservation or stale job lease';
  end if;
  select least(c.ceiling_usd,b.cap_usd) into strict cap
    from agent_budget_private.caps c join public.client_engine_budgets b using(client_id,month)
    where c.client_id=j.client_id and c.month=m for update of c,b;
  -- A write conflict also serializes callers using repeatable-read snapshots.
  update agent_budget_private.caps set reservation_revision=reservation_revision+1
    where client_id=j.client_id and month=m;
  if p_turn=1 then
    update agent_budget_private.reservations set actual_usd=0
      where job_id=j.id and attempt=p_attempt and turn=0 and lease_owner=p_owner
        and actual_usd is null and month=m;
    if not found then raise exception 'First call has no current dispatch reservation'; end if;
  end if;
  select coalesce(sum(coalesce(actual_usd,reserved_usd)),0) into booked
    from agent_budget_private.reservations where client_id=j.client_id and month=m;
  if p_usd>0 and booked+p_usd>cap then
    raise exception 'Hard cap: call requires USD %, available USD %',p_usd,greatest(0,cap-booked);
  end if;
  insert into agent_budget_private.reservations(job_id,attempt,turn,client_id,month,lease_owner,reserved_usd)
    values(j.id,p_attempt,p_turn,j.client_id,m,p_owner,p_usd);
end $$;

commit;
