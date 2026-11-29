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

-- Save against the revision the editor loaded, so newer work cannot be overwritten.
create function public.save_page_html_draft_v1(p_page_id uuid, p_expected_revision integer, p_html text)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.client_pages%rowtype;
begin
  select * into p from public.client_pages where id=p_page_id for update;
  if p.id is null or auth.role() is distinct from 'authenticated'
     or public.current_role_of() is null or not public.can_access_client(p.client_id) then
    raise exception 'Not permitted for this page.' using errcode='42501';
  end if;
  if p.current_revision is distinct from p_expected_revision then
    raise exception 'The page has a newer revision. Reopen the editor before saving.' using errcode='23514';
  end if;
  if p_html is null or length(p_html)<800
     or p_html ~* '<(script|iframe)\M|[[:space:]]on[a-z]+[[:space:]]*=' then
    raise exception 'Enter a full HTML page without scripts, inline event handlers or iframes.' using errcode='23514';
  end if;
  return public.record_page_revision(p.id, p_html, 'manual_edit',
    'Edited HTML in the page builder', null, p.meta_title, p.meta_description, p.body);
end $$;
revoke all on function public.save_page_html_draft_v1(uuid,integer,text) from public,anon;
grant execute on function public.save_page_html_draft_v1(uuid,integer,text) to authenticated;

commit;
