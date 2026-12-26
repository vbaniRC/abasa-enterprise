-- ABASA Membership Payments 1.1 selective billing
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Adds a transactional charge-generation function. It does not change pricing,
-- existing charge rows, or the unique non-cancelled charge constraint.
-- Rollback: drop public.generate_membership_charges. Existing 1.0 tables remain.

begin;

create or replace function public.generate_membership_charges(
  p_club_id uuid,
  p_actor_id uuid,
  p_frequency text,
  p_period_key text,
  p_period_start date,
  p_period_end date,
  p_timezone text,
  p_charges jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period_id uuid;
  v_period_start date;
  v_period_end date;
  v_period_timezone text;
  v_requested_timezone text;
  v_constraint_name text;
  v_charge jsonb;
  v_member_id bigint;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_gross bigint;
  v_net bigint;
  v_vat bigint;
begin
  if not private.membership_payments_writes_enabled() then
    raise exception 'Membership payment writes are disabled.';
  end if;
  if p_club_id is null or p_actor_id is null then
    raise exception 'Club and actor are required.';
  end if;
  if p_frequency not in ('monthly', 'quarterly', 'annually', 'one_time') then
    raise exception 'Select a billing frequency.';
  end if;
  if p_period_key is null or p_period_start is null or p_period_end is null or p_period_end < p_period_start then
    raise exception 'Billing period is invalid.';
  end if;
  if p_charges is null or jsonb_typeof(p_charges) <> 'array' or jsonb_array_length(p_charges) = 0 then
    raise exception 'No billable members are available for this period.';
  end if;

  v_requested_timezone := coalesce(nullif(p_timezone, ''), 'UTC');

  insert into public.membership_billing_periods (
    club_id, frequency, period_key, period_start, period_end, timezone
  ) values (
    p_club_id, p_frequency, p_period_key, p_period_start, p_period_end, v_requested_timezone
  )
  on conflict (club_id, frequency, period_key) do nothing;

  select id, period_start, period_end, timezone
    into v_period_id, v_period_start, v_period_end, v_period_timezone
    from public.membership_billing_periods
    where club_id = p_club_id
      and frequency = p_frequency
      and period_key = p_period_key
    for update;

  if v_period_id is null then
    raise exception 'Unable to create the billing period.';
  end if;
  if v_period_start is distinct from p_period_start then
    raise exception 'Existing billing period start date does not match the requested start date.';
  end if;
  if v_period_end is distinct from p_period_end then
    raise exception 'Existing billing period end date does not match the requested end date.';
  end if;
  if v_period_timezone is distinct from v_requested_timezone then
    raise exception 'Existing billing period timezone does not match the requested timezone.';
  end if;

  for v_charge in
    select value from jsonb_array_elements(p_charges)
  loop
    v_member_id := nullif(v_charge->>'member_id', '')::bigint;
    v_gross := nullif(v_charge->>'gross_amount_minor', '')::bigint;
    v_net := coalesce(nullif(v_charge->>'net_amount_minor', '')::bigint, v_gross);
    v_vat := coalesce(nullif(v_charge->>'vat_amount_minor', '')::bigint, 0);
    if v_member_id is null then
      raise exception 'Each charge must identify a club member.';
    end if;
    if v_gross is null or v_gross <= 0 then
      raise exception 'Zero-value membership charges are not created.';
    end if;
    if v_net is null or v_vat is null or v_net < 0 or v_vat < 0 or v_gross <> v_net + v_vat then
      raise exception 'Charge amounts are inconsistent.';
    end if;
    if coalesce(v_charge->>'currency', '') !~ '^[A-Z]{3}$' then
      raise exception 'Charge currency is invalid.';
    end if;
    if not exists (
      select 1
      from public.members
      where id = v_member_id
        and club_id = p_club_id
        and coalesce(active, true)
    ) then
      raise exception 'Member not found in this club.';
    end if;

    begin
      insert into public.membership_charges (
        club_id,
        billing_period_id,
        member_id,
        member_name,
        group_id,
        group_name,
        pricing_source,
        override_kind,
        currency,
        base_fee_minor,
        discount_minor,
        net_amount_minor,
        vat_treatment,
        vat_category,
        vat_rate_bps,
        vat_amount_minor,
        gross_amount_minor,
        allocated_minor,
        tax_configuration_version,
        status,
        due_on,
        created_by
      ) values (
        p_club_id,
        v_period_id,
        v_member_id,
        coalesce(v_charge->>'member_name', 'Member'),
        nullif(v_charge->>'group_id', '')::uuid,
        nullif(v_charge->>'group_name', ''),
        coalesce(v_charge->>'pricing_source', 'highest_group_fee'),
        nullif(v_charge->>'override_kind', ''),
        v_charge->>'currency',
        coalesce((v_charge->>'base_fee_minor')::bigint, v_gross),
        coalesce((v_charge->>'discount_minor')::bigint, 0),
        coalesce((v_charge->>'net_amount_minor')::bigint, v_gross),
        coalesce(v_charge->>'vat_treatment', 'VAT_NOT_APPLICABLE'),
        nullif(v_charge->>'vat_category', ''),
        coalesce((v_charge->>'vat_rate_bps')::integer, 0),
        coalesce((v_charge->>'vat_amount_minor')::bigint, 0),
        v_gross,
        0,
        coalesce((v_charge->>'tax_configuration_version')::integer, 1),
        'OPEN',
        p_period_end,
        p_actor_id
      );
      v_inserted := v_inserted + 1;
    exception
      when unique_violation then
        get stacked diagnostics v_constraint_name = constraint_name;
        if v_constraint_name is distinct from 'idx_membership_charges_period_member' then
          raise;
        end if;
        v_skipped := v_skipped + 1;
    end;
  end loop;

  insert into public.membership_financial_audit (
    club_id, actor_id, action, entity_type, entity_id
  ) values (
    p_club_id,
    p_actor_id,
    'generate_charges',
    'membership_billing_periods',
    v_period_id::text
  );

  return jsonb_build_object(
    'period_id', v_period_id,
    'inserted', v_inserted,
    'skipped', v_skipped
  );
end;
$$;

revoke all on function public.generate_membership_charges(uuid, uuid, text, text, date, date, text, jsonb) from public, anon, authenticated;
grant execute on function public.generate_membership_charges(uuid, uuid, text, text, date, date, text, jsonb) to service_role;

commit;
