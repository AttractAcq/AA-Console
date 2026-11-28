begin;

-- A magnet-only run uses the existing campaign workflow and byte QA, while
-- remaining separate from the route and conversion production runs.
create function public.request_campaign_magnet_build_v12(p_campaign_id uuid)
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
      and j.agent_key='campaign_sweep' and j.input_table='client_campaigns'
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
    'campaign_sweep',c.client_id,'client_campaigns',c.id,auth.uid(),
    jsonb_build_object('scope','lead_magnet','plan_fingerprint',c.plan_approved_fingerprint),
    'Queued: build lead magnet for ' || c.name
  );
end $$;
revoke all on function public.request_campaign_magnet_build_v12(uuid) from public,anon;
grant execute on function public.request_campaign_magnet_build_v12(uuid) to authenticated;

create or replace function public.campaign_package_readiness_v7(p_campaign_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public as $$
declare
  c public.client_campaigns%rowtype;
  r public.workflow_runs%rowtype;
  p jsonb;
  v_position integer := 0;
  v_expected integer := 0;
  v_ready integer := 0;
  v_blockers jsonb := '[]'::jsonb;
  v_work public.delivery_work_effective_v6%rowtype;
  v_route public.campaign_route_packages_v6%rowtype;
  v_draft public.campaign_conversion_drafts_v7%rowtype;
  v_magnet_draft public.campaign_magnet_drafts_v7%rowtype;
  v_offer_id uuid;
  v_offer_kind text;
  v_offer_value_equation jsonb;
  v_opportunity_id uuid;
  v_source_count integer;
  v_source_readiness record;
  v_claim jsonb;
  v_label text;
  v_id uuid;
begin
  select * into c from public.client_campaigns where id=p_campaign_id;
  if c.id is null then raise exception 'Campaign unavailable.' using errcode='P0001'; end if;
  if auth.role() not in ('authenticated','service_role')
     or (auth.role()='authenticated' and not public.can_access_client(c.client_id)) then
    raise exception 'Campaign access required.' using errcode='42501';
  end if;
  if c.acquisition_mode='legacy' then
    return jsonb_build_object('status','unsupported','blockers',
      jsonb_build_array('Legacy campaigns have no reviewed route package.'));
  end if;
  select count(*),min(l.opportunity_id::text)::uuid
    into v_source_count,v_opportunity_id from public.opportunity_links l
    where l.campaign_id=c.id and l.client_id=c.client_id and l.role='campaign';
  if c.campaign_kind in ('standalone_paid','standalone_organic') then
    if v_source_count<>0 then
      v_blockers:=v_blockers || jsonb_build_array(
        'A standalone campaign cannot carry an opportunity source.');
    end if;
  elsif v_source_count<>1 then
    v_blockers:=v_blockers || jsonb_build_array(
      'Link one approved market opportunity before reviewing this campaign package.');
  else
    select * into v_source_readiness from public.opportunity_readiness
      where opportunity_id=v_opportunity_id and client_id=c.client_id;
    if not found or v_source_readiness.blocker is not null
      or not coalesce(public.opportunity_approval_current_v6(v_opportunity_id),false) then
      v_blockers:=v_blockers || jsonb_build_array(
        'The campaign opportunity approval or evidence is no longer current.');
    end if;
  end if;
  if c.offer_version_id is null then
    if c.campaign_kind not in ('standalone_paid','standalone_organic')
      or c.campaign_kind is null then
    v_blockers:=v_blockers || jsonb_build_array(
      'Choose an exact signed secondary offer version for this opportunity.');
    end if;
  else
    select o.id,o.kind,v.value_equation into v_offer_id,v_offer_kind,v_offer_value_equation
      from public.service_offer_versions v
      join public.service_offers o on o.id=v.offer_id and o.client_id=v.client_id
        and o.archived_at is null
        and (c.campaign_kind in ('standalone_paid','standalone_organic')
          or o.kind='secondary')
      join public.service_offer_signoffs s on s.offer_version_id=v.id
        and s.client_id=v.client_id
      where v.id=c.offer_version_id and v.client_id=c.client_id
        and not exists(select 1 from public.service_offer_versions newer
          where newer.offer_id=o.id and newer.version>v.version);
    if v_offer_id is null then
      v_blockers:=v_blockers || jsonb_build_array(
        'The selected offer version needs current signoff.');
    elsif c.campaign_kind not in ('standalone_paid','standalone_organic') and
      (v_source_count<>1 or not exists(
      select 1 from public.secondary_offer_sources_v7 s
        join public.opportunity_links l on l.offer_id=s.offer_id
          and l.client_id=s.client_id and l.opportunity_id=s.opportunity_id
          and l.role='offer'
        where s.offer_id=v_offer_id and s.client_id=c.client_id
          and s.opportunity_id=v_opportunity_id)) then
      v_blockers:=v_blockers || jsonb_build_array(
        'The selected secondary offer belongs to another opportunity.');
    elsif v_offer_kind='secondary' and
      not coalesce(public.secondary_offer_source_current_v7(v_offer_id),false) then
      v_blockers:=v_blockers || jsonb_build_array(
        'The selected offer source changed; review a current offer before preparing this package.');
    elsif v_offer_kind='main' and exists(select 1 from public.main_offer_sources_v7 source
      where source.offer_id=v_offer_id) and
      not coalesce(public.main_offer_source_current_v7(v_offer_id),false) then
      v_blockers:=v_blockers || jsonb_build_array(
        'The selected offer source changed; review a current offer before preparing this package.');
    end if;
    if v_offer_id is not null and v_offer_value_equation is not null
      and not public.offer_claims_supported_v11(c.offer_version_id) then
      v_blockers:=v_blockers || jsonb_build_array(
        'An offer claim no longer matches current cleared proof.');
    end if;
    if v_offer_id is not null then
      for v_claim in select value from public.service_offer_versions v,
          jsonb_array_elements(v.claims)
          where v.id=c.offer_version_id and v.client_id=c.client_id loop
        if v_claim->>'kind'='quantified' and
          (coalesce(v_claim->>'proof_asset_id','') !~*
            '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or not exists(select 1 from public.client_proof_assets proof
             where proof.id::text=v_claim->>'proof_asset_id'
               and proof.client_id=c.client_id
               and proof.usage_rights='approved'
               and proof.approved_rights_request_id is not null
               and proof.approved_rights_content_hash is not null
               and not exists(select 1 from public.proof_rights_revocations_v6 revoked
                 where revoked.canonical_request_id=proof.approved_rights_request_id)
               and exists(select 1 from public.approval_inbox_v6 inbox
                 where inbox.id=proof.approved_rights_request_id
                   and inbox.status='approved')
               and (proof.expires_on is null or proof.expires_on>=current_date))) then
          v_blockers:=v_blockers || jsonb_build_array(
            'A quantified offer claim has lost current cleared proof.');
          exit;
        end if;
      end loop;
    end if;
  end if;
  if c.plan_approved_fingerprint is distinct from public.campaign_plan_fingerprint(c)
     or c.plan_approved_at is null then
    v_blockers:=v_blockers || jsonb_build_array('The current campaign plan needs approval.');
  end if;
  select * into r from public.workflow_runs
    where campaign_id=c.id and client_id=c.client_id and kind='campaign_sweep'
      and workflow_version like 'v7.%'
      and input_snapshot->>'scope' is distinct from 'lead_magnet'
    order by created_at desc,id desc limit 1;
  if r.id is null then
    v_blockers:=v_blockers || jsonb_build_array('No route-aware campaign sweep has been prepared.');
  elsif r.input_snapshot->>'plan_fingerprint' is distinct from public.campaign_plan_fingerprint(c)
      or r.input_snapshot->>'content_spec_hash' is distinct from c.content_spec_hash then
    v_blockers:=v_blockers || jsonb_build_array('The latest sweep belongs to an older plan.');
  elsif r.sealed_at is null then
    v_blockers:=v_blockers || jsonb_build_array('The latest sweep has not been sealed.');
  end if;
  if c.content_spec_id is null then
    v_blockers:=v_blockers || jsonb_build_array('The plan has no exact content specification.');
  else
    for p in select value from public.campaign_content_spec_versions_v7 s,
      jsonb_array_elements(s.pieces) where s.id=c.content_spec_id
        and s.client_id=c.client_id and s.campaign_id=c.id loop
      v_position:=v_position+1;
      v_expected:=v_expected+1;
      v_label:='Content piece ' || v_position;
      select * into v_route from public.campaign_route_packages_v6
        where campaign_id=c.id and route=p->>'route'
        order by version desc limit 1;
      if v_route.id is null or v_route.plan_fingerprint<>public.campaign_plan_fingerprint(c) then
        v_blockers:=v_blockers || jsonb_build_array(v_label || ': current route package missing.');
        continue;
      end if;
      select w.* into v_work from public.campaign_sweep_work_bindings_v7 b
        join public.delivery_work_effective_v6 w on w.id=b.work_item_id
        where b.run_id=r.id and b.piece_key='piece' || v_position
          and w.route_package_id=v_route.id and w.item_key='content_piece' || v_position
          and w.input_snapshot->>'workflow_run_id'=r.id::text
          and w.expected_output->>'platform'=p->>'platform'
          and w.expected_output->>'media_type'=p->>'media_type'
          and w.expected_output->>'content_format'=p->>'content_format';
      if v_work.id is null then
        v_blockers:=v_blockers || jsonb_build_array(v_label || ': current sweep work missing.');
      elsif v_work.effective_state not in ('ready_for_review','approved')
          or v_work.qa_state<>'passed' or v_work.output_fingerprint is null
          or v_work.output_fingerprint is distinct from public.delivery_work_output_hash_v6(v_work.id) then
        v_blockers:=v_blockers || jsonb_build_array(v_label || ': ' ||
          coalesce(v_work.effective_blocker,nullif(v_work.effective_state,''),'internal QA pending') || '.');
      else v_ready:=v_ready+1;
      end if;
    end loop;
  end if;
  select * into v_draft from public.campaign_conversion_drafts_v7
    where run_id=r.id and campaign_id=c.id and client_id=c.client_id
      and plan_fingerprint=public.campaign_plan_fingerprint(c);
  for v_label,v_id in select 'Campaign page',v_draft.page_work_item_id where c.needs_landing_page
    union all select 'Sales agent',v_draft.sales_work_item_id where c.needs_sales_agent loop
    v_expected:=v_expected+1;
    select * into v_work from public.delivery_work_effective_v6
      where id=v_id and client_id=c.client_id and campaign_id=c.id
        and input_snapshot->>'workflow_run_id'=r.id::text;
    if v_work.id is null then
      v_blockers:=v_blockers || jsonb_build_array(v_label || ': current sweep work missing.');
    elsif v_work.effective_state not in ('ready_for_review','approved')
        or v_work.qa_state<>'passed' or v_work.output_fingerprint is null
        or v_work.output_fingerprint is distinct from public.delivery_work_output_hash_v6(v_work.id) then
      v_blockers:=v_blockers || jsonb_build_array(v_label || ': ' ||
        coalesce(v_work.effective_blocker,nullif(v_work.effective_state,''),'internal QA pending') || '.');
    else v_ready:=v_ready+1;
    end if;
  end loop;
  if c.needs_lead_magnet then
    v_expected:=v_expected+1;
    select * into v_magnet_draft from public.campaign_magnet_drafts_v7
      where client_id=c.client_id and campaign_id=c.id
        and plan_fingerprint=public.campaign_plan_fingerprint(c)
      order by created_at desc, run_id desc limit 1;
    select * into v_work from public.delivery_work_effective_v6
      where id=v_magnet_draft.work_item_id and client_id=c.client_id
        and campaign_id=c.id and owner_module='lead_magnet_studio'
        and input_snapshot->>'workflow_run_id'=v_magnet_draft.run_id::text;
    if v_work.id is null then
      v_blockers:=v_blockers || jsonb_build_array('Lead magnet: plan-bound work missing.');
    elsif v_work.effective_state not in ('ready_for_review','approved')
        or v_work.qa_state<>'passed' or v_work.output_fingerprint is null
        or v_work.output_fingerprint is distinct from public.delivery_work_output_hash_v6(v_work.id) then
      v_blockers:=v_blockers || jsonb_build_array('Lead magnet: ' ||
        coalesce(v_work.effective_blocker,
          case when v_work.effective_state='draft' then 'awaiting production'
            else nullif(v_work.effective_state,'') end,
          'internal QA pending') || '.');
    else v_ready:=v_ready+1;
    end if;
  end if;
  return jsonb_build_object('status',case when jsonb_array_length(v_blockers)=0
      and v_expected>0 then 'ready_for_review' else 'preparing' end,
    'run_id',r.id,'expected',v_expected,'ready',v_ready,'blockers',v_blockers);
end $$;

select public.lock_down_definer_functions();
commit;
