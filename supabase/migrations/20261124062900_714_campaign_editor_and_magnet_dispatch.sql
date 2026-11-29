begin;

create or replace function public.request_campaign_magnet_build_v12(p_campaign_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.client_campaigns%rowtype; v_blocker text;
begin
  select * into c from public.client_campaigns where id=p_campaign_id for update;
  if c.id is null or auth.role() is distinct from 'authenticated'
     or public.current_role_of() is null or not public.can_access_client(c.client_id) then
    raise exception 'Not permitted for this campaign.' using errcode='42501';
  end if;
  if c.archived_at is not null or c.acquisition_mode='legacy' or not c.needs_lead_magnet then
    raise exception 'This campaign needs a current plan that includes a lead magnet.' using errcode='23514';
  end if;
  v_blocker:=public.campaign_sweep_blocker_v6(c.id);
  if v_blocker is not null then raise exception '%', v_blocker using errcode='23514'; end if;
  if exists (
    select 1 from public.agent_jobs j where j.client_id=c.client_id
      and j.agent_key in ('campaign_sweep','lead_magnet_build') and j.input_table='client_campaigns'
      and j.input_id=c.id and j.status in ('queued','claimed','running')
  ) then
    raise exception 'Campaign production is already queued.' using errcode='23514';
  end if;
  if exists (
    select 1 from public.campaign_magnet_drafts_v7 d
    where d.campaign_id=c.id and d.client_id=c.client_id
      and d.plan_fingerprint=c.plan_approved_fingerprint
  ) then
    raise exception 'This plan already has magnet work. Refresh the Lead Magnet tab to review or retry it.'
      using errcode='23514';
  end if;
  return public.enqueue_agent_job_internal(
    'lead_magnet_build',c.client_id,'client_campaigns',c.id,auth.uid(),
    jsonb_build_object('scope','lead_magnet','plan_fingerprint',c.plan_approved_fingerprint),
    'Queued: build lead magnet for ' || c.name
  );
end $$;

commit;
