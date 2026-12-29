-- Coaches & Staff 2.0 / C5a: Coach Compensation Configuration
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- C5a stores compensation agreements. It does not calculate, approve, or pay
-- compensation. Membership payment tables and write gates are unchanged.
--
-- coaches.cijena_po_satu is left unchanged. That legacy numeric column has no
-- currency, model, effective dates, or history, so it is not the agreement store.
--
-- Amounts are bigint minor units. Currency is a separate ISO 4217 code.
-- Scale follows the currency: 0, 2, or 3 decimal places. Extra fractional
-- digits are rejected by the application before the RPC is called. The
-- database stores the already-exact minor-unit integer and rejects zero or
-- negative enabled amounts.
--
-- Effective dates are inclusive club-local dates. Status is derived from those
-- dates and the club timezone. It is not stored.
--
-- A rate change inserts a new agreement. The previous open agreement is closed
-- on the day before the new start. Historical rows are not rewritten.
-- A scheduled agreement that has not started may be voided and remains in history.
--
-- Overlap is rejected by an exclusion constraint. Writes lock the coach row so
-- concurrent changes cannot create two applicable agreements.
--
-- C5b must calculate each enabled component independently and must define how
-- combined components interact before any calculation. C5a does not define
-- payable training eligibility. Canceled sessions and unapproved work records
-- are not treated as payable here.
--
-- Rollback consideration: drop the C5a functions, audit table, and agreement
-- table. Do not drop btree_gist if another object depends on it. Existing coach
-- rows and cijena_po_satu values are not modified by this migration.

begin;

create extension if not exists btree_gist;
create schema if not exists private;

create table if not exists public.coach_compensation_agreements (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club (id) on delete restrict,
  coach_id uuid not null references public.coaches (id) on delete restrict,
  compensation_model text not null,
  currency text not null,
  monthly_amount_minor bigint null,
  hourly_rate_minor bigint null,
  per_training_rate_minor bigint null,
  effective_start date not null,
  effective_end date null,
  admin_note text null,
  voided_at timestamptz null,
  voided_by uuid null references public.profiles (id) on delete restrict,
  superseded_by_agreement_id uuid null,
  created_at timestamptz not null default now(),
  created_by uuid not null references public.profiles (id) on delete restrict,
  updated_at timestamptz not null default now(),
  updated_by uuid not null references public.profiles (id) on delete restrict,
  constraint coach_compensation_model_check
    check (compensation_model in ('fixed_monthly', 'hourly', 'per_training', 'combined')),
  constraint coach_compensation_currency_check
    check (currency ~ '^[A-Z]{3}$'),
  constraint coach_compensation_dates_check
    check (effective_end is null or effective_end >= effective_start),
  constraint coach_compensation_note_check
    check (admin_note is null or char_length(admin_note) <= 500),
  constraint coach_compensation_void_consistency
    check (
      (voided_at is null and voided_by is null)
      or (voided_at is not null and voided_by is not null)
    ),
  constraint coach_compensation_amounts_check
    check (
      (
        compensation_model = 'fixed_monthly'
        and monthly_amount_minor > 0
        and hourly_rate_minor is null
        and per_training_rate_minor is null
      )
      or (
        compensation_model = 'hourly'
        and hourly_rate_minor > 0
        and monthly_amount_minor is null
        and per_training_rate_minor is null
      )
      or (
        compensation_model = 'per_training'
        and per_training_rate_minor > 0
        and monthly_amount_minor is null
        and hourly_rate_minor is null
      )
      or (
        compensation_model = 'combined'
        and (
          (monthly_amount_minor is not null)::integer
          + (hourly_rate_minor is not null)::integer
          + (per_training_rate_minor is not null)::integer
        ) >= 2
        and (monthly_amount_minor is null or monthly_amount_minor > 0)
        and (hourly_rate_minor is null or hourly_rate_minor > 0)
        and (per_training_rate_minor is null or per_training_rate_minor > 0)
      )
    ),
  constraint coach_compensation_safe_amount_check
    check (
      (monthly_amount_minor is null or monthly_amount_minor <= 9007199254740991)
      and (hourly_rate_minor is null or hourly_rate_minor <= 9007199254740991)
      and (per_training_rate_minor is null or per_training_rate_minor <= 9007199254740991)
    )
);

alter table public.coach_compensation_agreements
  add column if not exists superseded_by_agreement_id uuid null;

alter table public.coach_compensation_agreements
  drop constraint if exists coach_compensation_safe_amount_check;

alter table public.coach_compensation_agreements
  add constraint coach_compensation_safe_amount_check
  check (
    (monthly_amount_minor is null or monthly_amount_minor <= 9007199254740991)
    and (hourly_rate_minor is null or hourly_rate_minor <= 9007199254740991)
    and (per_training_rate_minor is null or per_training_rate_minor <= 9007199254740991)
  );

create index if not exists coach_compensation_agreements_club_coach_idx
  on public.coach_compensation_agreements (club_id, coach_id, effective_start desc);

create index if not exists coach_compensation_agreements_club_start_idx
  on public.coach_compensation_agreements (club_id, effective_start desc, id);

alter table public.coach_compensation_agreements
  drop constraint if exists coach_compensation_agreements_no_overlap;

alter table public.coach_compensation_agreements
  add constraint coach_compensation_agreements_no_overlap
  exclude using gist (
    club_id with =,
    coach_id with =,
    daterange(
      effective_start,
      case
        when effective_end is null then null
        else effective_end + 1
      end,
      '[)'
    ) with &&
  )
  where (voided_at is null);

create table if not exists public.coach_compensation_audit (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club (id) on delete restrict,
  agreement_id uuid not null references public.coach_compensation_agreements (id) on delete restrict,
  coach_id uuid not null references public.coaches (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  action text not null,
  before_values jsonb null,
  after_values jsonb null,
  created_at timestamptz not null default now(),
  constraint coach_compensation_audit_action_check
    check (action in ('created', 'closed', 'voided', 'reopened'))
);

alter table public.coach_compensation_audit
  drop constraint if exists coach_compensation_audit_action_check;

alter table public.coach_compensation_audit
  add constraint coach_compensation_audit_action_check
  check (action in ('created', 'closed', 'voided', 'reopened'));

create index if not exists coach_compensation_audit_agreement_idx
  on public.coach_compensation_audit (agreement_id, created_at desc);

create index if not exists coach_compensation_audit_club_coach_idx
  on public.coach_compensation_audit (club_id, coach_id, created_at desc);

alter table public.coach_compensation_agreements enable row level security;
alter table public.coach_compensation_audit enable row level security;

revoke all on table public.coach_compensation_agreements from public, anon, authenticated;
revoke all on table public.coach_compensation_audit from public, anon, authenticated;
grant select on table public.coach_compensation_agreements to authenticated;
grant select on table public.coach_compensation_audit to authenticated;
grant select on table public.coach_compensation_agreements to service_role;
grant select on table public.coach_compensation_audit to service_role;

create or replace function private.coach_compensation_is_manager(p_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles as p
    where p.id = auth.uid()
      and p.club_id = p_club_id
      and (
        coalesce(p.is_owner, false)
        or p.role in ('owner', 'admin', 'superadmin')
      )
  );
$$;

create or replace function private.coach_compensation_club_timezone(p_club_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  if to_regclass('public.club_financial_settings') is not null then
    execute
      'select timezone from public.club_financial_settings where club_id = $1'
      into v_tz
      using p_club_id;
  end if;

  if v_tz is not null and exists (
    select 1 from pg_catalog.pg_timezone_names where name = v_tz
  ) then
    return v_tz;
  end if;

  return 'Europe/Zagreb';
end;
$$;

create or replace function private.coach_compensation_club_today(p_club_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (timezone(private.coach_compensation_club_timezone(p_club_id), now()))::date;
$$;

create or replace function private.coach_compensation_snapshot(
  p_row public.coach_compensation_agreements
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'compensation_model', p_row.compensation_model,
    'currency', p_row.currency,
    'monthly_amount_minor', p_row.monthly_amount_minor,
    'hourly_rate_minor', p_row.hourly_rate_minor,
    'per_training_rate_minor', p_row.per_training_rate_minor,
    'effective_start', p_row.effective_start,
    'effective_end', p_row.effective_end,
    'admin_note', p_row.admin_note,
    'voided_at', p_row.voided_at,
    'superseded_by_agreement_id', p_row.superseded_by_agreement_id
  );
$$;

drop policy if exists coach_compensation_agreements_select
  on public.coach_compensation_agreements;
create policy coach_compensation_agreements_select
  on public.coach_compensation_agreements
  for select
  to authenticated
  using (private.coach_compensation_is_manager(club_id));

drop policy if exists coach_compensation_audit_select
  on public.coach_compensation_audit;
create policy coach_compensation_audit_select
  on public.coach_compensation_audit
  for select
  to authenticated
  using (private.coach_compensation_is_manager(club_id));

create or replace function public.get_coach_compensation_club_defaults()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_currency text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'message', 'Compensation configuration is restricted to club managers.');
  end if;

  if to_regclass('public.club_financial_settings') is not null then
    execute
      'select default_currency from public.club_financial_settings where club_id = $1'
      into v_currency
      using v_club;
  end if;

  if v_currency is not null and v_currency !~ '^[A-Z]{3}$' then
    v_currency := null;
  end if;

  return jsonb_build_object(
    'ok', true,
    'timezone', private.coach_compensation_club_timezone(v_club),
    'default_currency', v_currency,
    'today', private.coach_compensation_club_today(v_club)
  );
end;
$$;

create or replace function public.create_coach_compensation_agreement(
  p_coach_id uuid,
  p_compensation_model text,
  p_currency text,
  p_monthly_amount_minor bigint,
  p_hourly_rate_minor bigint,
  p_per_training_rate_minor bigint,
  p_effective_start date,
  p_effective_end date,
  p_admin_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_coach public.coaches%rowtype;
  v_today date;
  v_note text;
  v_open public.coach_compensation_agreements%rowtype;
  v_created public.coach_compensation_agreements%rowtype;
  v_before jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'message', 'Compensation configuration is restricted to club managers.');
  end if;

  select * into v_coach
  from public.coaches as c
  where c.id = p_coach_id
    and c.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'Coach was not found in this club.');
  end if;

  if p_compensation_model is null
     or p_compensation_model not in ('fixed_monthly', 'hourly', 'per_training', 'combined') then
    return jsonb_build_object('ok', false, 'message', 'Select a compensation model.');
  end if;

  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    return jsonb_build_object('ok', false, 'message', 'Currency must be a 3-letter ISO code.');
  end if;

  if p_effective_start is null then
    return jsonb_build_object('ok', false, 'message', 'Effective start date is required.');
  end if;

  if p_effective_end is not null and p_effective_end < p_effective_start then
    return jsonb_build_object('ok', false, 'message', 'Effective end date cannot be before the start date.');
  end if;

  v_note := nullif(btrim(coalesce(p_admin_note, '')), '');
  if v_note is not null and char_length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'message', 'Administrative note is too long.');
  end if;

  if p_compensation_model = 'fixed_monthly' and (
    p_monthly_amount_minor is null or p_monthly_amount_minor <= 0
    or p_hourly_rate_minor is not null or p_per_training_rate_minor is not null
  ) then
    return jsonb_build_object('ok', false, 'message', 'Fixed monthly compensation requires a monthly amount greater than zero.');
  elsif p_compensation_model = 'hourly' and (
    p_hourly_rate_minor is null or p_hourly_rate_minor <= 0
    or p_monthly_amount_minor is not null or p_per_training_rate_minor is not null
  ) then
    return jsonb_build_object('ok', false, 'message', 'Hourly compensation requires an hourly rate greater than zero.');
  elsif p_compensation_model = 'per_training' and (
    p_per_training_rate_minor is null or p_per_training_rate_minor <= 0
    or p_monthly_amount_minor is not null or p_hourly_rate_minor is not null
  ) then
    return jsonb_build_object('ok', false, 'message', 'Per-training compensation requires an amount greater than zero.');
  elsif p_compensation_model = 'combined' and (
    (
      (p_monthly_amount_minor is not null)::integer
      + (p_hourly_rate_minor is not null)::integer
      + (p_per_training_rate_minor is not null)::integer
    ) < 2
    or (p_monthly_amount_minor is not null and p_monthly_amount_minor <= 0)
    or (p_hourly_rate_minor is not null and p_hourly_rate_minor <= 0)
    or (p_per_training_rate_minor is not null and p_per_training_rate_minor <= 0)
  ) then
    return jsonb_build_object('ok', false, 'message', 'Combined compensation requires at least two components, each greater than zero.');
  end if;

  if (p_monthly_amount_minor is not null and p_monthly_amount_minor > 9007199254740991)
     or (p_hourly_rate_minor is not null and p_hourly_rate_minor > 9007199254740991)
     or (p_per_training_rate_minor is not null and p_per_training_rate_minor > 9007199254740991) then
    return jsonb_build_object('ok', false, 'message', 'Amount is outside the safe integer range.');
  end if;

  v_today := private.coach_compensation_club_today(v_club);

  -- Close at most one open-ended agreement that starts before the new start.
  -- Closed historical ranges are never shortened.
  select * into v_open
  from public.coach_compensation_agreements as a
  where a.club_id = v_club
    and a.coach_id = p_coach_id
    and a.voided_at is null
    and a.effective_end is null
    and a.effective_start < p_effective_start
  order by a.effective_start desc
  limit 1
  for update;

  if found then
    if p_effective_start - 1 < v_open.effective_start then
      return jsonb_build_object('ok', false, 'message', 'The new agreement overlaps an existing agreement.');
    end if;

    v_before := private.coach_compensation_snapshot(v_open);

    update public.coach_compensation_agreements
    set effective_end = p_effective_start - 1,
        updated_at = now(),
        updated_by = v_uid
    where id = v_open.id;

    insert into public.coach_compensation_audit (
      club_id, agreement_id, coach_id, actor_id, action, before_values, after_values
    )
    select
      v_club,
      v_open.id,
      p_coach_id,
      v_uid,
      'closed',
      v_before,
      private.coach_compensation_snapshot(a)
    from public.coach_compensation_agreements as a
    where a.id = v_open.id;
  end if;

  begin
    insert into public.coach_compensation_agreements (
      club_id,
      coach_id,
      compensation_model,
      currency,
      monthly_amount_minor,
      hourly_rate_minor,
      per_training_rate_minor,
      effective_start,
      effective_end,
      admin_note,
      created_by,
      updated_by
    ) values (
      v_club,
      p_coach_id,
      p_compensation_model,
      p_currency,
      p_monthly_amount_minor,
      p_hourly_rate_minor,
      p_per_training_rate_minor,
      p_effective_start,
      p_effective_end,
      v_note,
      v_uid,
      v_uid
    )
    returning * into v_created;
  exception
    when exclusion_violation then
      raise exception 'The agreement overlaps an existing compensation period.';
  end;

  if v_open.id is not null then
    update public.coach_compensation_agreements
    set superseded_by_agreement_id = v_created.id
    where id = v_open.id;
  end if;

  insert into public.coach_compensation_audit (
    club_id, agreement_id, coach_id, actor_id, action, before_values, after_values
  ) values (
    v_club,
    v_created.id,
    p_coach_id,
    v_uid,
    'created',
    null,
    private.coach_compensation_snapshot(v_created)
  );

  return jsonb_build_object(
    'ok', true,
    'agreement_id', v_created.id,
    'today', v_today
  );
end;
$$;

create or replace function public.end_coach_compensation_agreement(
  p_agreement_id uuid,
  p_effective_end date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_row public.coach_compensation_agreements%rowtype;
  v_today date;
  v_before jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'message', 'Compensation configuration is restricted to club managers.');
  end if;

  select a.coach_id into v_row.coach_id
  from public.coach_compensation_agreements as a
  where a.id = p_agreement_id
    and a.club_id = v_club;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'Agreement was not found.');
  end if;

  perform 1
  from public.coaches as c
  where c.id = v_row.coach_id
    and c.club_id = v_club
  for update;

  select * into v_row
  from public.coach_compensation_agreements as a
  where a.id = p_agreement_id
    and a.club_id = v_club
  for update;

  if not found or v_row.voided_at is not null then
    return jsonb_build_object('ok', false, 'message', 'Agreement was not found.');
  end if;

  v_today := private.coach_compensation_club_today(v_club);

  if p_effective_end is null or p_effective_end < v_row.effective_start then
    return jsonb_build_object('ok', false, 'message', 'Effective end date cannot be before the start date.');
  end if;

  if p_effective_end < v_today then
    return jsonb_build_object('ok', false, 'message', 'An agreement cannot be ended on a past date.');
  end if;

  if v_row.effective_end is not null then
    return jsonb_build_object('ok', false, 'message', 'This agreement already has an end date.');
  end if;

  if v_row.effective_start > v_today then
    return jsonb_build_object('ok', false, 'message', 'A scheduled agreement that has not started must be voided instead of ended.');
  end if;

  v_before := private.coach_compensation_snapshot(v_row);

  begin
    update public.coach_compensation_agreements
    set effective_end = p_effective_end,
        updated_at = now(),
        updated_by = v_uid
    where id = v_row.id
    returning * into v_row;
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'message', 'The end date overlaps another compensation period.');
  end;

  insert into public.coach_compensation_audit (
    club_id, agreement_id, coach_id, actor_id, action, before_values, after_values
  ) values (
    v_club,
    v_row.id,
    v_row.coach_id,
    v_uid,
    'closed',
    v_before,
    private.coach_compensation_snapshot(v_row)
  );

  return jsonb_build_object('ok', true, 'agreement_id', v_row.id);
end;
$$;

create or replace function public.void_scheduled_coach_compensation_agreement(
  p_agreement_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_row public.coach_compensation_agreements%rowtype;
  v_previous public.coach_compensation_agreements%rowtype;
  v_next public.coach_compensation_agreements%rowtype;
  v_today date;
  v_before jsonb;
  v_previous_before jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'message', 'Compensation configuration is restricted to club managers.');
  end if;

  select a.coach_id into v_row.coach_id
  from public.coach_compensation_agreements as a
  where a.id = p_agreement_id
    and a.club_id = v_club;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'Agreement was not found.');
  end if;

  perform 1
  from public.coaches as c
  where c.id = v_row.coach_id
    and c.club_id = v_club
  for update;

  select * into v_row
  from public.coach_compensation_agreements as a
  where a.id = p_agreement_id
    and a.club_id = v_club
  for update;

  if not found or v_row.voided_at is not null then
    return jsonb_build_object('ok', false, 'message', 'Agreement was not found.');
  end if;

  v_today := private.coach_compensation_club_today(v_club);
  if v_row.effective_start <= v_today then
    return jsonb_build_object('ok', false, 'message', 'Only a scheduled agreement that has not started can be voided.');
  end if;

  v_before := private.coach_compensation_snapshot(v_row);

  update public.coach_compensation_agreements
  set voided_at = now(),
      voided_by = v_uid,
      updated_at = now(),
      updated_by = v_uid
  where id = v_row.id
  returning * into v_row;

  insert into public.coach_compensation_audit (
    club_id, agreement_id, coach_id, actor_id, action, before_values, after_values
  ) values (
    v_club,
    v_row.id,
    v_row.coach_id,
    v_uid,
    'voided',
    v_before,
    private.coach_compensation_snapshot(v_row)
  );

  select * into v_previous
  from public.coach_compensation_agreements as a
  where a.club_id = v_club
    and a.coach_id = v_row.coach_id
    and a.superseded_by_agreement_id = v_row.id
    and a.voided_at is null
  for update;

  if found and v_previous.effective_end = v_row.effective_start - 1 then
    v_previous_before := private.coach_compensation_snapshot(v_previous);

    select * into v_next
    from public.coach_compensation_agreements as a
    where a.club_id = v_club
      and a.coach_id = v_row.coach_id
      and a.voided_at is null
      and a.id <> v_row.id
      and a.effective_start > v_row.effective_start
    order by a.effective_start asc, a.id asc
    limit 1
    for update;

    begin
      if v_next.id is not null then
        update public.coach_compensation_agreements
        set effective_end = v_next.effective_start - 1,
            superseded_by_agreement_id = v_next.id,
            updated_at = now(),
            updated_by = v_uid
        where id = v_previous.id
        returning * into v_previous;
      else
        update public.coach_compensation_agreements
        set effective_end = null,
            superseded_by_agreement_id = null,
            updated_at = now(),
            updated_by = v_uid
        where id = v_previous.id
        returning * into v_previous;
      end if;
    exception
      when exclusion_violation then
        raise exception 'Voiding this agreement would overlap another compensation period.';
    end;

    insert into public.coach_compensation_audit (
      club_id, agreement_id, coach_id, actor_id, action, before_values, after_values
    ) values (
      v_club,
      v_previous.id,
      v_previous.coach_id,
      v_uid,
      'reopened',
      v_previous_before,
      private.coach_compensation_snapshot(v_previous)
    );
  end if;

  return jsonb_build_object('ok', true, 'agreement_id', v_row.id);
end;
$$;

revoke all on function private.coach_compensation_is_manager(uuid) from public, anon;
revoke all on function private.coach_compensation_club_timezone(uuid) from public, anon, authenticated;
revoke all on function private.coach_compensation_club_today(uuid) from public, anon, authenticated;
revoke all on function private.coach_compensation_snapshot(public.coach_compensation_agreements) from public, anon, authenticated;
grant execute on function private.coach_compensation_is_manager(uuid) to authenticated;
grant usage on schema private to authenticated;

revoke all on function public.get_coach_compensation_club_defaults() from public, anon;
revoke all on function public.create_coach_compensation_agreement(uuid, text, text, bigint, bigint, bigint, date, date, text) from public, anon;
revoke all on function public.end_coach_compensation_agreement(uuid, date) from public, anon;
revoke all on function public.void_scheduled_coach_compensation_agreement(uuid) from public, anon;

grant execute on function public.get_coach_compensation_club_defaults() to authenticated;
grant execute on function public.create_coach_compensation_agreement(uuid, text, text, bigint, bigint, bigint, date, date, text) to authenticated;
grant execute on function public.end_coach_compensation_agreement(uuid, date) to authenticated;
grant execute on function public.void_scheduled_coach_compensation_agreement(uuid) to authenticated;

commit;
