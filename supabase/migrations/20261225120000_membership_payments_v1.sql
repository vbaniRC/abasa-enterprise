-- ABASA Membership Payments 1.0
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Leaves public.payments and Members Safe Reset unchanged.
-- New financial tables do not reference public.members, so Safe Reset's
-- member foreign-key whitelist remains valid and financial history is not
-- cascaded when a member is removed.
--
-- Amounts are bigint minor units. RLS is enabled with zero policies.
-- Writes stay closed until private.membership_payments_settings.writes_enabled
-- is true and the application env gate is exactly "true".

begin;

create schema if not exists private;

create table if not exists private.membership_payments_settings (
  id boolean primary key default true check (id),
  writes_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_note text
);

insert into private.membership_payments_settings (id, writes_enabled, updated_note)
values (true, false, 'Membership Payments 1.0 default closed')
on conflict (id) do nothing;

revoke all on table private.membership_payments_settings from public, anon, authenticated;

create table if not exists public.club_financial_settings (
  club_id uuid primary key references public.club(id) on delete restrict,
  classification text not null default 'amateur'
    check (classification in ('amateur', 'professional')),
  default_currency text not null default 'EUR'
    check (default_currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'UTC',
  locale text not null default 'en',
  confirmed boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.vat_reference_catalog (
  id uuid primary key default gen_random_uuid(),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  vat_category text not null,
  suggested_rate_bps integer not null check (suggested_rate_bps between 0 and 10000),
  effective_from date not null,
  effective_to date,
  source_reference text not null,
  last_verified_on date not null,
  validity_status text not null
    check (validity_status in ('verified', 'expired', 'unverified')),
  created_at timestamptz not null default now(),
  constraint vat_reference_catalog_dates check (
    effective_to is null or effective_to >= effective_from
  )
);

create table if not exists public.club_vat_configurations (
  club_id uuid primary key references public.club(id) on delete restrict,
  treatment text not null
    check (treatment in ('VAT_APPLICABLE', 'VAT_EXEMPT', 'VAT_NOT_APPLICABLE', 'ZERO_RATED')),
  category text,
  rate_bps integer not null default 0 check (rate_bps between 0 and 10000),
  exemption_reason text,
  price_includes_vat boolean not null default false,
  confirmed boolean not null default false,
  effective_from date not null,
  version integer not null default 1,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.club_vat_configuration_history (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  previous_value jsonb,
  new_value jsonb not null,
  actor_id uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now(),
  effective_from date not null,
  change_reason text
);

create table if not exists public.group_membership_fees (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  group_id uuid not null references public.groups(id) on delete restrict,
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  frequency text not null
    check (frequency in ('monthly', 'quarterly', 'annually', 'one_time')),
  effective_from date not null,
  effective_to date,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint group_membership_fees_dates check (
    effective_to is null or effective_to >= effective_from
  )
);

create index if not exists idx_group_membership_fees_club_group
  on public.group_membership_fees (club_id, group_id, effective_from);

create table if not exists public.member_fee_overrides (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  member_id bigint not null,
  member_name text not null,
  kind text not null
    check (kind in ('exemption', 'custom_fee', 'explicit_fee', 'percent_discount', 'fixed_discount')),
  amount_minor bigint,
  percent_bps integer check (percent_bps is null or percent_bps between 0 and 10000),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  frequency text check (frequency is null or frequency in ('monthly', 'quarterly', 'annually', 'one_time')),
  selected_group_id uuid references public.groups(id) on delete set null,
  effective_from date not null,
  effective_to date,
  reason text not null,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_member_fee_overrides_one_active
  on public.member_fee_overrides (club_id, member_id)
  where active;

create table if not exists public.family_fee_discounts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  parent_id bigint not null,
  parent_name text not null,
  kind text not null check (kind in ('percent_discount', 'fixed_discount')),
  amount_minor bigint,
  percent_bps integer check (percent_bps is null or percent_bps between 0 and 10000),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  effective_from date not null,
  effective_to date,
  reason text not null,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_family_fee_discounts_one_active
  on public.family_fee_discounts (club_id, parent_id)
  where active;

create table if not exists public.membership_billing_periods (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  frequency text not null
    check (frequency in ('monthly', 'quarterly', 'annually', 'one_time')),
  period_key text not null,
  period_start date not null,
  period_end date not null,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  unique (club_id, frequency, period_key)
);

create table if not exists public.membership_charges (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  billing_period_id uuid not null references public.membership_billing_periods(id) on delete restrict,
  member_id bigint,
  member_name text not null,
  group_id uuid,
  group_name text,
  pricing_source text not null,
  override_kind text,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  base_fee_minor bigint not null,
  discount_minor bigint not null default 0,
  net_amount_minor bigint not null,
  vat_treatment text not null,
  vat_category text,
  vat_rate_bps integer not null,
  vat_amount_minor bigint not null,
  gross_amount_minor bigint not null,
  allocated_minor bigint not null default 0,
  tax_configuration_version integer not null,
  status text not null
    check (status in ('DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED')),
  due_on date not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_membership_charges_period_member
  on public.membership_charges (club_id, billing_period_id, member_id)
  where status <> 'CANCELLED' and member_id is not null;

create index if not exists idx_membership_charges_club_status
  on public.membership_charges (club_id, status);

create table if not exists public.membership_payments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  member_id bigint,
  member_name text,
  payer_parent_id bigint,
  payer_name text,
  amount_minor bigint not null check (amount_minor > 0),
  allocated_minor bigint not null default 0,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  paid_on date not null,
  method text not null check (method in ('bank_transfer', 'cash', 'card_manual', 'other')),
  external_reference text,
  notes text,
  provider text not null default 'manual' check (provider in ('manual', 'stripe')),
  stripe_payment_intent_id text,
  recorded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  reversed boolean not null default false
);

create table if not exists public.membership_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  payment_id uuid not null references public.membership_payments(id) on delete restrict,
  charge_id uuid not null references public.membership_charges(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  reversed boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.membership_financial_corrections (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  payment_id uuid references public.membership_payments(id) on delete restrict,
  charge_id uuid references public.membership_charges(id) on delete restrict,
  kind text not null check (kind in ('reversal', 'refund', 'correction')),
  amount_minor bigint not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reason text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.membership_financial_audit (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.club_payment_provider_accounts (
  club_id uuid primary key references public.club(id) on delete restrict,
  provider text not null default 'stripe',
  stripe_connected_account_id text,
  merchant_of_record text not null default 'unspecified'
    check (merchant_of_record in ('club', 'unspecified')),
  charges_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_provider_events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references public.club(id) on delete restrict,
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

do $rls$
declare
  tbl text;
begin
  foreach tbl in array array[
    'club_financial_settings',
    'vat_reference_catalog',
    'club_vat_configurations',
    'club_vat_configuration_history',
    'group_membership_fees',
    'member_fee_overrides',
    'family_fee_discounts',
    'membership_billing_periods',
    'membership_charges',
    'membership_payments',
    'membership_payment_allocations',
    'membership_financial_corrections',
    'membership_financial_audit',
    'club_payment_provider_accounts',
    'payment_provider_events'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on table public.%I from public, anon, authenticated', tbl);
  end loop;
end
$rls$;

create or replace function private.membership_payments_writes_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select s.writes_enabled
      from private.membership_payments_settings as s
      where s.id
    ),
    false
  );
$$;

revoke all on function private.membership_payments_writes_enabled() from public, anon, authenticated;

create or replace function public.membership_payments_schema_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select to_regclass('public.membership_charges') is not null
    and to_regclass('public.membership_payments') is not null
    and to_regclass('private.membership_payments_settings') is not null;
$$;

revoke all on function public.membership_payments_schema_ready() from public, anon, authenticated;
grant execute on function public.membership_payments_schema_ready() to service_role;

create or replace function public.membership_payments_writes_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.membership_payments_writes_enabled();
$$;

revoke all on function public.membership_payments_writes_enabled() from public, anon, authenticated;
grant execute on function public.membership_payments_writes_enabled() to service_role;

create or replace function private.membership_charge_status(
  p_gross bigint,
  p_allocated bigint,
  p_due_on date,
  p_today date
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_allocated < 0 or p_allocated > p_gross then
    raise exception 'Allocated amount is outside the charge balance.';
  end if;
  if p_allocated = p_gross then
    return 'PAID';
  end if;
  if p_today > p_due_on then
    return 'OVERDUE';
  end if;
  if p_allocated = 0 then
    return 'OPEN';
  end if;
  return 'PARTIALLY_PAID';
end;
$$;

revoke all on function private.membership_charge_status(bigint, bigint, date, date) from public, anon, authenticated;

create or replace function public.record_membership_payment(
  p_club_id uuid,
  p_member_id bigint,
  p_member_name text,
  p_amount_minor bigint,
  p_currency text,
  p_paid_on date,
  p_method text,
  p_external_reference text,
  p_notes text,
  p_charge_id uuid,
  p_actor_id uuid,
  p_today date
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_charge public.membership_charges%rowtype;
  v_payment_id uuid;
  v_apply bigint := 0;
  v_outstanding bigint;
begin
  if not private.membership_payments_writes_enabled() then
    raise exception 'Membership payment writes are disabled.';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  if p_charge_id is not null then
    select *
      into v_charge
      from public.membership_charges
      where id = p_charge_id
        and club_id = p_club_id
      for update;
    if not found then
      raise exception 'Charge not found in this club.';
    end if;
    if v_charge.member_id is distinct from p_member_id then
      raise exception 'Charge does not belong to the selected member.';
    end if;
    if v_charge.currency <> p_currency then
      raise exception 'Payment and charge currencies must match.';
    end if;
    if v_charge.status in ('CANCELLED', 'DRAFT', 'PAID') then
      raise exception 'Payments can be allocated only to open charges.';
    end if;
    v_outstanding := v_charge.gross_amount_minor - v_charge.allocated_minor;
    if v_outstanding <= 0 then
      raise exception 'Charge has no outstanding balance.';
    end if;
    v_apply := least(p_amount_minor, v_outstanding);
  end if;

  insert into public.membership_payments (
    club_id, member_id, member_name, amount_minor, allocated_minor, currency,
    paid_on, method, external_reference, notes, provider, recorded_by
  ) values (
    p_club_id, p_member_id, p_member_name, p_amount_minor, v_apply, p_currency,
    p_paid_on, p_method, p_external_reference, p_notes, 'manual', p_actor_id
  )
  returning id into v_payment_id;

  if v_apply > 0 then
    insert into public.membership_payment_allocations (
      club_id, payment_id, charge_id, amount_minor, created_by
    ) values (
      p_club_id, v_payment_id, p_charge_id, v_apply, p_actor_id
    );

    update public.membership_charges
      set allocated_minor = allocated_minor + v_apply,
          status = private.membership_charge_status(
            gross_amount_minor,
            allocated_minor + v_apply,
            due_on,
            p_today
          )
      where id = p_charge_id
        and club_id = p_club_id;
  end if;

  return v_payment_id;
end;
$$;

revoke all on function public.record_membership_payment(uuid, bigint, text, bigint, text, date, text, text, text, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.record_membership_payment(uuid, bigint, text, bigint, text, date, text, text, text, uuid, uuid, date) to service_role;

create or replace function public.reverse_membership_payment(
  p_club_id uuid,
  p_payment_id uuid,
  p_reason text,
  p_actor_id uuid,
  p_today date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.membership_payments%rowtype;
  v_allocation public.membership_payment_allocations%rowtype;
  v_charge public.membership_charges%rowtype;
begin
  if not private.membership_payments_writes_enabled() then
    raise exception 'Membership payment writes are disabled.';
  end if;
  if p_reason is null or length(trim(p_reason)) = 0 then
    raise exception 'A correction reason is required.';
  end if;

  select *
    into v_payment
    from public.membership_payments
    where id = p_payment_id
      and club_id = p_club_id
    for update;
  if not found then
    raise exception 'Payment not found in this club.';
  end if;
  if v_payment.reversed then
    raise exception 'Payment is already reversed.';
  end if;

  for v_allocation in
    select *
      from public.membership_payment_allocations
      where payment_id = p_payment_id
        and club_id = p_club_id
        and reversed = false
      for update
  loop
    select *
      into v_charge
      from public.membership_charges
      where id = v_allocation.charge_id
        and club_id = p_club_id
      for update;
    if not found then
      raise exception 'Allocated charge was not found.';
    end if;
    if v_charge.allocated_minor < v_allocation.amount_minor then
      raise exception 'Charge allocation cannot be reversed safely.';
    end if;

    update public.membership_charges
      set allocated_minor = allocated_minor - v_allocation.amount_minor,
          status = case
            when status = 'CANCELLED' then status
            else private.membership_charge_status(
              gross_amount_minor,
              allocated_minor - v_allocation.amount_minor,
              due_on,
              p_today
            )
          end
      where id = v_charge.id
        and club_id = p_club_id;

    update public.membership_payment_allocations
      set reversed = true
      where id = v_allocation.id;
  end loop;

  insert into public.membership_financial_corrections (
    club_id, payment_id, kind, amount_minor, currency, reason, actor_id
  ) values (
    p_club_id, p_payment_id, 'reversal', v_payment.amount_minor, v_payment.currency, p_reason, p_actor_id
  );

  update public.membership_payments
    set reversed = true,
        allocated_minor = 0
    where id = p_payment_id
      and club_id = p_club_id;
end;
$$;

revoke all on function public.reverse_membership_payment(uuid, uuid, text, uuid, date) from public, anon, authenticated;
grant execute on function public.reverse_membership_payment(uuid, uuid, text, uuid, date) to service_role;

create or replace function public.replace_group_membership_fee(
  p_club_id uuid,
  p_group_id uuid,
  p_amount_minor bigint,
  p_currency text,
  p_frequency text,
  p_effective_from date,
  p_effective_to date,
  p_active boolean,
  p_actor_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee public.group_membership_fees%rowtype;
  v_new_id uuid;
  v_new_end date;
  v_fee_end date;
begin
  if not private.membership_payments_writes_enabled() then
    raise exception 'Membership payment writes are disabled.';
  end if;
  if p_amount_minor is null or p_amount_minor < 0 then
    raise exception 'Group membership fee cannot be negative.';
  end if;
  if p_effective_to is not null and p_effective_to < p_effective_from then
    raise exception 'Group fee end date cannot be before the effective date.';
  end if;
  perform 1
    from public.groups
    where id = p_group_id
      and club_id = p_club_id
    for update;
  if not found then
    raise exception 'Group not found in this club.';
  end if;

  v_new_end := coalesce(p_effective_to, 'infinity'::date);

  for v_fee in
    select *
      from public.group_membership_fees
      where club_id = p_club_id
        and group_id = p_group_id
        and active = true
      for update
  loop
    v_fee_end := coalesce(v_fee.effective_to, 'infinity'::date);
    if v_fee.effective_from > v_new_end or v_fee_end < p_effective_from then
      continue;
    end if;

    if v_fee.effective_from < p_effective_from then
      update public.group_membership_fees
        set effective_to = p_effective_from - 1
        where id = v_fee.id
          and club_id = p_club_id;
      if p_effective_to is not null and v_fee_end > p_effective_to then
        insert into public.group_membership_fees (
          club_id, group_id, amount_minor, currency, frequency,
          effective_from, effective_to, active, created_by
        ) values (
          v_fee.club_id, v_fee.group_id, v_fee.amount_minor, v_fee.currency, v_fee.frequency,
          p_effective_to + 1, v_fee.effective_to, true, v_fee.created_by
        );
      end if;
    elsif p_effective_to is not null and v_fee_end > p_effective_to then
      update public.group_membership_fees
        set effective_from = p_effective_to + 1
        where id = v_fee.id
          and club_id = p_club_id;
    else
      update public.group_membership_fees
        set active = false
        where id = v_fee.id
          and club_id = p_club_id;
    end if;
  end loop;

  insert into public.group_membership_fees (
    club_id, group_id, amount_minor, currency, frequency,
    effective_from, effective_to, active, created_by
  ) values (
    p_club_id, p_group_id, p_amount_minor, p_currency, p_frequency,
    p_effective_from, p_effective_to, coalesce(p_active, true), p_actor_id
  )
  returning id into v_new_id;

  return v_new_id;
end;
$$;

revoke all on function public.replace_group_membership_fee(uuid, uuid, bigint, text, text, date, date, boolean, uuid) from public, anon, authenticated;
grant execute on function public.replace_group_membership_fee(uuid, uuid, bigint, text, text, date, date, boolean, uuid) to service_role;

commit;
