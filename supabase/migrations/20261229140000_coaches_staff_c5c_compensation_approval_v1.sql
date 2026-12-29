-- Coaches & Staff 2.0 / C5c: Compensation Approval, Locking, Corrections & Audit
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- C5c persists monthly compensation snapshots produced by the C5b calculation
-- engine. It does not calculate a second set of amounts, execute payments,
-- or change Membership Payments tables or write gates.
--
-- Lifecycle:
--   draft -> approved
--   draft -> rejected
--   approved -> superseded, only when a replacement draft is approved
-- Rejected and superseded rows stay in history and do not block a later draft.
-- At most one draft and one approved row may exist for the same club, coach,
-- reporting month, and currency. A correction keeps the approved row in place
-- and adds a replacement draft. Approving that replacement supersedes the
-- original without rewriting its snapshot or approval metadata.
--
-- Self-approval is rejected when coaches.profile_id equals auth.uid().
-- There is no override when the club has only one manager.
--
-- Amounts remain bigint minor units. The browser never supplies the payable
-- total. Approval recomputes a source token from live agreements, work
-- records, and sessions and refuses a stale draft.
--
-- Rollback consideration: drop the C5c functions, audit table, and record
-- table. C4a work records, C5a agreements, and C5b preview behavior are not
-- modified by this migration.

begin;

create schema if not exists private;
create extension if not exists pgcrypto;

create table if not exists public.coach_compensation_records (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club (id) on delete restrict,
  coach_id uuid not null references public.coaches (id) on delete restrict,
  reporting_year integer not null,
  reporting_month integer not null,
  currency text not null,
  compensation_model text not null,
  status text not null,
  version integer not null,
  snapshot jsonb not null,
  calculation_fingerprint text not null,
  source_token text not null,
  fixed_minor bigint null,
  hourly_minor bigint null,
  per_training_minor bigint null,
  total_minor bigint not null,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  approved_by uuid null references public.profiles (id) on delete restrict,
  approved_at timestamptz null,
  rejected_by uuid null references public.profiles (id) on delete restrict,
  rejected_at timestamptz null,
  rejection_reason text null,
  supersedes_record_id uuid null references public.coach_compensation_records (id) on delete restrict,
  superseded_by_record_id uuid null references public.coach_compensation_records (id) on delete restrict,
  superseded_at timestamptz null,
  superseded_by uuid null references public.profiles (id) on delete restrict,
  correction_reason text null,
  constraint coach_compensation_records_period_check
    check (reporting_year between 2000 and 2100 and reporting_month between 1 and 12),
  constraint coach_compensation_records_currency_check
    check (currency ~ '^[A-Z]{3}$'),
  constraint coach_compensation_records_model_check
    check (compensation_model in ('fixed_monthly', 'hourly', 'per_training', 'combined')),
  constraint coach_compensation_records_status_check
    check (status in ('draft', 'approved', 'rejected', 'superseded')),
  constraint coach_compensation_records_version_check
    check (version >= 1),
  constraint coach_compensation_records_total_check
    check (total_minor >= 0 and total_minor <= 9007199254740991),
  constraint coach_compensation_records_component_check
    check (
      (fixed_minor is null or (fixed_minor >= 0 and fixed_minor <= 9007199254740991))
      and (hourly_minor is null or (hourly_minor >= 0 and hourly_minor <= 9007199254740991))
      and (per_training_minor is null or (per_training_minor >= 0 and per_training_minor <= 9007199254740991))
    ),
  constraint coach_compensation_records_fingerprint_check
    check (char_length(calculation_fingerprint) between 16 and 128),
  constraint coach_compensation_records_token_check
    check (char_length(source_token) between 16 and 128),
  constraint coach_compensation_records_rejection_check
    check (
      (status <> 'rejected' and rejected_at is null and rejected_by is null and rejection_reason is null)
      or (
        status = 'rejected'
        and rejected_at is not null
        and rejected_by is not null
        and rejection_reason is not null
        and char_length(rejection_reason) between 3 and 500
      )
    ),
  constraint coach_compensation_records_approval_check
    check (
      (status not in ('approved', 'superseded') and approved_at is null and approved_by is null)
      or (
        status in ('approved', 'superseded')
        and approved_at is not null
        and approved_by is not null
      )
    ),
  constraint coach_compensation_records_supersede_check
    check (
      (
        status <> 'superseded'
        and superseded_at is null
        and superseded_by is null
        and superseded_by_record_id is null
      )
      or (
        status = 'superseded'
        and superseded_at is not null
        and superseded_by is not null
        and superseded_by_record_id is not null
      )
    )
);

create unique index if not exists coach_compensation_records_one_draft_idx
  on public.coach_compensation_records (club_id, coach_id, reporting_year, reporting_month, currency)
  where status = 'draft';

create unique index if not exists coach_compensation_records_one_approved_idx
  on public.coach_compensation_records (club_id, coach_id, reporting_year, reporting_month, currency)
  where status = 'approved';

create index if not exists coach_compensation_records_club_period_idx
  on public.coach_compensation_records (club_id, reporting_year, reporting_month, status, coach_id);

create index if not exists coach_compensation_records_coach_period_idx
  on public.coach_compensation_records (club_id, coach_id, reporting_year, reporting_month, version desc);

create table if not exists public.coach_compensation_record_audit (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club (id) on delete restrict,
  record_id uuid not null references public.coach_compensation_records (id) on delete restrict,
  coach_id uuid not null references public.coaches (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  action text not null,
  previous_status text null,
  new_status text null,
  reason text null,
  related_record_id uuid null references public.coach_compensation_records (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint coach_compensation_record_audit_action_check
    check (action in (
      'draft_created',
      'draft_rejected',
      'draft_approved',
      'stale_approval_rejected',
      'correction_initiated',
      'superseded',
      'replacement_approved'
    )),
  constraint coach_compensation_record_audit_reason_check
    check (reason is null or char_length(reason) <= 500)
);

create index if not exists coach_compensation_record_audit_record_idx
  on public.coach_compensation_record_audit (record_id, created_at desc, id desc);

create index if not exists coach_compensation_record_audit_club_idx
  on public.coach_compensation_record_audit (club_id, created_at desc, id desc);

alter table public.coach_compensation_records enable row level security;
alter table public.coach_compensation_record_audit enable row level security;

revoke all on table public.coach_compensation_records from public, anon, authenticated;
revoke all on table public.coach_compensation_record_audit from public, anon, authenticated;
grant select on table public.coach_compensation_records to authenticated;
grant select on table public.coach_compensation_record_audit to authenticated;
grant select on table public.coach_compensation_records to service_role;
grant select on table public.coach_compensation_record_audit to service_role;

create or replace function private.coach_compensation_record_is_manager(p_club_id uuid)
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

create or replace function private.coach_compensation_record_month_bounds(
  p_year integer,
  p_month integer,
  out start_date date,
  out end_exclusive date
)
language sql
immutable
set search_path = ''
as $$
  select
    make_date(p_year, p_month, 1),
    (make_date(p_year, p_month, 1) + interval '1 month')::date;
$$;

create or replace function private.coach_compensation_record_lock_sources(
  p_club_id uuid,
  p_coach_id uuid,
  p_year integer,
  p_month integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start date;
  v_end date;
begin
  select b.start_date, b.end_exclusive
    into v_start, v_end
  from private.coach_compensation_record_month_bounds(p_year, p_month) as b;

  perform 1
  from public.coach_compensation_agreements as a
  where a.club_id = p_club_id
    and a.coach_id = p_coach_id
    and a.effective_start < v_end
    and (a.effective_end is null or a.effective_end >= v_start)
  for update;

  perform 1
  from public.coach_work_records as r
  where r.club_id = p_club_id
    and r.coach_id = p_coach_id
  for update;

  perform 1
  from public.training_sessions as s
  where s.club_id = p_club_id
    and s.session_date >= v_start
    and s.session_date < v_end
  for update;
end;
$$;

create or replace function private.coach_compensation_record_source_token(
  p_club_id uuid,
  p_coach_id uuid,
  p_year integer,
  p_month integer
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start date;
  v_end date;
  v_payload text;
begin
  select b.start_date, b.end_exclusive
    into v_start, v_end
  from private.coach_compensation_record_month_bounds(p_year, p_month) as b;

  select concat_ws(
    '|',
    coalesce(private.coach_compensation_club_timezone(p_club_id), ''),
    coalesce((
      select string_agg(
        concat_ws(
          ':',
          a.id::text,
          a.compensation_model,
          a.currency,
          coalesce(a.monthly_amount_minor::text, ''),
          coalesce(a.hourly_rate_minor::text, ''),
          coalesce(a.per_training_rate_minor::text, ''),
          a.effective_start::text,
          coalesce(a.effective_end::text, ''),
          coalesce(a.voided_at::text, ''),
          a.updated_at::text
        ),
        ',' order by a.id
      )
      from public.coach_compensation_agreements as a
      where a.club_id = p_club_id
        and a.coach_id = p_coach_id
        and a.effective_start < v_end
        and (a.effective_end is null or a.effective_end >= v_start)
    ), ''),
    coalesce((
      select string_agg(
        concat_ws(
          ':',
          r.id::text,
          r.status,
          coalesce(r.duration_minutes::text, ''),
          r.work_date::text,
          coalesce(r.training_session_id::text, ''),
          r.work_type,
          r.updated_at::text
        ),
        ',' order by r.id
      )
      from public.coach_work_records as r
      left join public.training_sessions as s
        on s.id = r.training_session_id
      where r.club_id = p_club_id
        and r.coach_id = p_coach_id
        and (
          (
            r.training_session_id is not null
            and s.session_date >= v_start
            and s.session_date < v_end
          )
          or (
            r.training_session_id is null
            and r.work_date >= v_start
            and r.work_date < v_end
          )
        )
    ), ''),
    coalesce((
      select string_agg(
        concat_ws(
          ':',
          s.id::text,
          s.session_date::text,
          coalesce(s.status, ''),
          coalesce(s.cancelled_at::text, '')
        ),
        ',' order by s.id
      )
      from public.training_sessions as s
      where s.club_id = p_club_id
        and s.session_date >= v_start
        and s.session_date < v_end
    ), '')
  )
  into v_payload;

  return encode(public.digest(convert_to(coalesce(v_payload, ''), 'UTF8'), 'sha256'), 'hex');
end;
$$;

create or replace function private.coach_compensation_record_snapshot_valid(
  p_snapshot jsonb,
  p_coach_id uuid,
  p_year integer,
  p_month integer,
  p_currency text,
  p_model text,
  p_total bigint
)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_fixed bigint;
  v_hourly bigint;
  v_training bigint;
  v_sum bigint := 0;
begin
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    return false;
  end if;
  if coalesce(p_snapshot->>'coachId', '') <> p_coach_id::text then
    return false;
  end if;
  if coalesce((p_snapshot->>'reportingYear')::integer, 0) <> p_year then
    return false;
  end if;
  if coalesce((p_snapshot->>'reportingMonth')::integer, 0) <> p_month then
    return false;
  end if;
  if coalesce(p_snapshot->>'currency', '') <> p_currency then
    return false;
  end if;
  if coalesce(p_snapshot->>'model', '') <> p_model then
    return false;
  end if;
  if coalesce(p_snapshot->>'engine', '') <> 'c5b-monthly-compensation-preview' then
    return false;
  end if;
  if coalesce(p_snapshot->>'roundingPolicy', '') <> 'half-away-from-zero' then
    return false;
  end if;
  if coalesce((p_snapshot->>'totalMinor')::bigint, -1) <> p_total then
    return false;
  end if;
  if jsonb_typeof(p_snapshot->'agreements') <> 'array'
     or jsonb_typeof(p_snapshot->'approvedWorkRecordIds') <> 'array'
     or jsonb_typeof(p_snapshot->'eligibleSessionIds') <> 'array' then
    return false;
  end if;

  if p_snapshot ? 'fixedMinor' and jsonb_typeof(p_snapshot->'fixedMinor') <> 'null' then
    v_fixed := (p_snapshot->>'fixedMinor')::bigint;
    if v_fixed < 0 then
      return false;
    end if;
    v_sum := v_sum + v_fixed;
  end if;
  if p_snapshot ? 'hourlyMinor' and jsonb_typeof(p_snapshot->'hourlyMinor') <> 'null' then
    v_hourly := (p_snapshot->>'hourlyMinor')::bigint;
    if v_hourly < 0 then
      return false;
    end if;
    v_sum := v_sum + v_hourly;
  end if;
  if p_snapshot ? 'perTrainingMinor' and jsonb_typeof(p_snapshot->'perTrainingMinor') <> 'null' then
    v_training := (p_snapshot->>'perTrainingMinor')::bigint;
    if v_training < 0 then
      return false;
    end if;
    v_sum := v_sum + v_training;
  end if;

  return v_sum = p_total;
exception
  when others then
    return false;
end;
$$;

create or replace function private.coach_compensation_record_sources_eligible(
  p_club_id uuid,
  p_coach_id uuid,
  p_snapshot jsonb
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id text;
begin
  for v_id in
    select jsonb_array_elements_text(p_snapshot->'approvedWorkRecordIds')
  loop
    if not exists (
      select 1
      from public.coach_work_records as r
      where r.id = v_id::uuid
        and r.club_id = p_club_id
        and r.coach_id = p_coach_id
        and r.status = 'approved'
    ) then
      return false;
    end if;
  end loop;

  for v_id in
    select jsonb_array_elements_text(p_snapshot->'eligibleSessionIds')
  loop
    if not exists (
      select 1
      from public.training_sessions as s
      where s.id = v_id::uuid
        and s.club_id = p_club_id
        and s.status is distinct from 'cancelled'
        and s.cancelled_at is null
    ) then
      return false;
    end if;
  end loop;

  return true;
exception
  when others then
    return false;
end;
$$;

create or replace function private.coach_compensation_record_beneficiary_profile(p_coach_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.profile_id
  from public.coaches as c
  where c.id = p_coach_id;
$$;

create or replace function private.coach_compensation_record_write_audit(
  p_club_id uuid,
  p_record_id uuid,
  p_coach_id uuid,
  p_actor uuid,
  p_action text,
  p_previous text,
  p_new text,
  p_reason text,
  p_related uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.coach_compensation_record_audit (
    club_id, record_id, coach_id, actor_id, action,
    previous_status, new_status, reason, related_record_id
  ) values (
    p_club_id, p_record_id, p_coach_id, p_actor, p_action,
    p_previous, p_new, p_reason, p_related
  );
end;
$$;

create or replace function private.coach_compensation_records_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Compensation records cannot be deleted.';
  end if;

  if old.club_id is distinct from new.club_id
     or old.coach_id is distinct from new.coach_id
     or old.reporting_year is distinct from new.reporting_year
     or old.reporting_month is distinct from new.reporting_month
     or old.currency is distinct from new.currency
     or old.compensation_model is distinct from new.compensation_model
     or old.version is distinct from new.version
     or old.snapshot is distinct from new.snapshot
     or old.calculation_fingerprint is distinct from new.calculation_fingerprint
     or old.source_token is distinct from new.source_token
     or old.fixed_minor is distinct from new.fixed_minor
     or old.hourly_minor is distinct from new.hourly_minor
     or old.per_training_minor is distinct from new.per_training_minor
     or old.total_minor is distinct from new.total_minor
     or old.created_by is distinct from new.created_by
     or old.created_at is distinct from new.created_at
     or old.supersedes_record_id is distinct from new.supersedes_record_id
     or old.correction_reason is distinct from new.correction_reason then
    raise exception 'Compensation snapshot values are immutable.';
  end if;

  if old.status = 'draft' and new.status = 'approved' then
    if new.approved_by is null or new.approved_at is null then
      raise exception 'Approval metadata is required.';
    end if;
    return new;
  end if;

  if old.status = 'draft' and new.status = 'rejected' then
    if new.rejected_by is null or new.rejected_at is null or new.rejection_reason is null then
      raise exception 'Rejection metadata is required.';
    end if;
    return new;
  end if;

  if old.status = 'approved' and new.status = 'superseded' then
    if new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at then
      raise exception 'Approval metadata is immutable.';
    end if;
    if new.superseded_by_record_id is null or new.superseded_by is null or new.superseded_at is null then
      raise exception 'Supersession metadata is required.';
    end if;
    return new;
  end if;

  raise exception 'Compensation status transition is not allowed.';
end;
$$;

create or replace function private.coach_compensation_record_audit_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Compensation audit history is append-only.';
end;
$$;

drop trigger if exists coach_compensation_records_guard on public.coach_compensation_records;
create trigger coach_compensation_records_guard
  before update or delete on public.coach_compensation_records
  for each row
  execute function private.coach_compensation_records_guard();

drop trigger if exists coach_compensation_record_audit_guard on public.coach_compensation_record_audit;
create trigger coach_compensation_record_audit_guard
  before update or delete on public.coach_compensation_record_audit
  for each row
  execute function private.coach_compensation_record_audit_guard();

drop policy if exists coach_compensation_records_select on public.coach_compensation_records;
create policy coach_compensation_records_select
  on public.coach_compensation_records
  for select
  to authenticated
  using (private.coach_compensation_record_is_manager(club_id));

drop policy if exists coach_compensation_record_audit_select on public.coach_compensation_record_audit;
create policy coach_compensation_record_audit_select
  on public.coach_compensation_record_audit
  for select
  to authenticated
  using (private.coach_compensation_record_is_manager(club_id));

create or replace function public.generate_coach_compensation_draft(
  p_coach_id uuid,
  p_reporting_year integer,
  p_reporting_month integer,
  p_currency text,
  p_compensation_model text,
  p_snapshot jsonb,
  p_calculation_fingerprint text,
  p_fixed_minor bigint,
  p_hourly_minor bigint,
  p_per_training_minor bigint,
  p_total_minor bigint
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
  v_existing public.coach_compensation_records%rowtype;
  v_approved public.coach_compensation_records%rowtype;
  v_created public.coach_compensation_records%rowtype;
  v_token text;
  v_version integer := 1;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_record_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Compensation approval is restricted to club managers.');
  end if;

  if p_reporting_year is null or p_reporting_month is null
     or p_reporting_year < 2000 or p_reporting_year > 2100
     or p_reporting_month < 1 or p_reporting_month > 12 then
    return jsonb_build_object('ok', false, 'code', 'invalid_period', 'message', 'Reporting month is invalid.');
  end if;

  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_currency', 'message', 'Currency must be a 3-letter ISO code.');
  end if;

  if p_compensation_model is null
     or p_compensation_model not in ('fixed_monthly', 'hourly', 'per_training', 'combined') then
    return jsonb_build_object('ok', false, 'code', 'invalid_model', 'message', 'Compensation model is invalid.');
  end if;

  if p_total_minor is null or p_total_minor < 0 or p_total_minor > 9007199254740991 then
    return jsonb_build_object('ok', false, 'code', 'invalid_amount', 'message', 'Compensation total is invalid.');
  end if;

  if p_calculation_fingerprint is null or char_length(p_calculation_fingerprint) < 16 then
    return jsonb_build_object('ok', false, 'code', 'invalid_fingerprint', 'message', 'Calculation fingerprint is required.');
  end if;

  if not private.coach_compensation_record_snapshot_valid(
    p_snapshot, p_coach_id, p_reporting_year, p_reporting_month,
    p_currency, p_compensation_model, p_total_minor
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid_snapshot', 'message', 'Calculation snapshot is invalid.');
  end if;

  select * into v_coach
  from public.coaches as c
  where c.id = p_coach_id
    and c.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Coach was not found in this club.');
  end if;

  perform pg_advisory_xact_lock(
    hashtext(v_club::text),
    hashtext(p_coach_id::text || ':' || p_reporting_year::text || ':' || p_reporting_month::text || ':' || p_currency)
  );

  perform private.coach_compensation_record_lock_sources(
    v_club, p_coach_id, p_reporting_year, p_reporting_month
  );

  if not private.coach_compensation_record_sources_eligible(v_club, p_coach_id, p_snapshot) then
    return jsonb_build_object('ok', false, 'code', 'ineligible_sources', 'message', 'Draft sources are not eligible approved compensation inputs.');
  end if;

  select * into v_approved
  from public.coach_compensation_records as r
  where r.club_id = v_club
    and r.coach_id = p_coach_id
    and r.reporting_year = p_reporting_year
    and r.reporting_month = p_reporting_month
    and r.currency = p_currency
    and r.status = 'approved'
  for update;

  if found then
    return jsonb_build_object(
      'ok', false,
      'code', 'approved_exists',
      'message', 'Approved compensation already exists for this coach and month. Request a correction to replace it.',
      'record_id', v_approved.id
    );
  end if;

  select * into v_existing
  from public.coach_compensation_records as r
  where r.club_id = v_club
    and r.coach_id = p_coach_id
    and r.reporting_year = p_reporting_year
    and r.reporting_month = p_reporting_month
    and r.currency = p_currency
    and r.status = 'draft'
  for update;

  if found then
    if v_existing.calculation_fingerprint = p_calculation_fingerprint
       and v_existing.total_minor = p_total_minor then
      return jsonb_build_object(
        'ok', true,
        'code', 'existing_draft',
        'record_id', v_existing.id,
        'status', v_existing.status
      );
    end if;
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate',
      'message', 'A draft already exists for this coach and month. Review or reject it before generating another.',
      'record_id', v_existing.id
    );
  end if;

  select coalesce(max(r.version), 0) + 1 into v_version
  from public.coach_compensation_records as r
  where r.club_id = v_club
    and r.coach_id = p_coach_id
    and r.reporting_year = p_reporting_year
    and r.reporting_month = p_reporting_month
    and r.currency = p_currency;

  v_token := private.coach_compensation_record_source_token(
    v_club, p_coach_id, p_reporting_year, p_reporting_month
  );

  begin
    insert into public.coach_compensation_records (
      club_id, coach_id, reporting_year, reporting_month, currency, compensation_model,
      status, version, snapshot, calculation_fingerprint, source_token,
      fixed_minor, hourly_minor, per_training_minor, total_minor, created_by
    ) values (
      v_club, p_coach_id, p_reporting_year, p_reporting_month, p_currency, p_compensation_model,
      'draft', v_version, p_snapshot, p_calculation_fingerprint, v_token,
      p_fixed_minor, p_hourly_minor, p_per_training_minor, p_total_minor, v_uid
    )
    returning * into v_created;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'duplicate', 'message', 'A draft already exists for this coach and month.');
  end;

  perform private.coach_compensation_record_write_audit(
    v_club, v_created.id, p_coach_id, v_uid, 'draft_created', null, 'draft', null, null
  );

  return jsonb_build_object('ok', true, 'record_id', v_created.id, 'status', 'draft');
end;
$$;

create or replace function public.reject_coach_compensation_draft(
  p_record_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_row public.coach_compensation_records%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_record_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Compensation approval is restricted to club managers.');
  end if;

  if v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'reason_required', 'message', 'A rejection reason is required.');
  end if;

  select * into v_row
  from public.coach_compensation_records as r
  where r.id = p_record_id
    and r.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Compensation record was not found.');
  end if;

  if v_row.status = 'rejected' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'This draft is already rejected.');
  end if;

  if v_row.status <> 'draft' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only a draft can be rejected.');
  end if;

  update public.coach_compensation_records
  set status = 'rejected',
      rejected_by = v_uid,
      rejected_at = now(),
      rejection_reason = v_reason
  where id = v_row.id
  returning * into v_row;

  perform private.coach_compensation_record_write_audit(
    v_club, v_row.id, v_row.coach_id, v_uid, 'draft_rejected', 'draft', 'rejected', v_reason, v_row.supersedes_record_id
  );

  return jsonb_build_object('ok', true, 'record_id', v_row.id, 'status', 'rejected');
end;
$$;

create or replace function public.approve_coach_compensation_draft(
  p_record_id uuid,
  p_expected_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_row public.coach_compensation_records%rowtype;
  v_original public.coach_compensation_records%rowtype;
  v_beneficiary uuid;
  v_token text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_record_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Compensation approval is restricted to club managers.');
  end if;

  select * into v_row
  from public.coach_compensation_records as r
  where r.id = p_record_id
    and r.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Compensation record was not found.');
  end if;

  perform 1
  from public.coaches as c
  where c.id = v_row.coach_id
    and c.club_id = v_club
  for update;

  perform pg_advisory_xact_lock(
    hashtext(v_club::text),
    hashtext(v_row.coach_id::text || ':' || v_row.reporting_year::text || ':' || v_row.reporting_month::text || ':' || v_row.currency)
  );

  select * into v_row
  from public.coach_compensation_records as r
  where r.id = p_record_id
  for update;

  if v_row.status <> 'draft' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only a draft can be approved.');
  end if;

  v_beneficiary := private.coach_compensation_record_beneficiary_profile(v_row.coach_id);
  if v_beneficiary is not null and v_beneficiary = v_uid then
    return jsonb_build_object(
      'ok', false,
      'code', 'self_approval',
      'message', 'Independent approval is required. A manager cannot approve their own compensation.'
    );
  end if;

  perform private.coach_compensation_record_lock_sources(
    v_club, v_row.coach_id, v_row.reporting_year, v_row.reporting_month
  );

  v_token := private.coach_compensation_record_source_token(
    v_club, v_row.coach_id, v_row.reporting_year, v_row.reporting_month
  );

  if p_expected_fingerprint is distinct from v_row.calculation_fingerprint
     or v_token is distinct from v_row.source_token
     or not private.coach_compensation_record_sources_eligible(v_club, v_row.coach_id, v_row.snapshot) then
    perform private.coach_compensation_record_write_audit(
      v_club, v_row.id, v_row.coach_id, v_uid, 'stale_approval_rejected', 'draft', 'draft',
      'Calculation sources changed. Generate a new draft.', v_row.supersedes_record_id
    );
    return jsonb_build_object(
      'ok', false,
      'code', 'stale',
      'message', 'This draft is stale because the calculation sources changed. Generate a new draft.'
    );
  end if;

  if v_row.supersedes_record_id is not null then
    select * into v_original
    from public.coach_compensation_records as r
    where r.id = v_row.supersedes_record_id
      and r.club_id = v_club
    for update;

    if not found or v_original.status <> 'approved' then
      return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'The original approved compensation is no longer available for correction.');
    end if;
  end if;

  if v_original.id is not null then
    update public.coach_compensation_records
    set status = 'superseded',
        superseded_by_record_id = v_row.id,
        superseded_at = now(),
        superseded_by = v_uid
    where id = v_original.id;
  end if;

  update public.coach_compensation_records
  set status = 'approved',
      approved_by = v_uid,
      approved_at = now()
  where id = v_row.id
  returning * into v_row;

  if v_original.id is not null then

    perform private.coach_compensation_record_write_audit(
      v_club, v_original.id, v_original.coach_id, v_uid, 'superseded', 'approved', 'superseded',
      v_row.correction_reason, v_row.id
    );
    perform private.coach_compensation_record_write_audit(
      v_club, v_row.id, v_row.coach_id, v_uid, 'replacement_approved', 'draft', 'approved',
      v_row.correction_reason, v_original.id
    );
  else
    perform private.coach_compensation_record_write_audit(
      v_club, v_row.id, v_row.coach_id, v_uid, 'draft_approved', 'draft', 'approved', null, null
    );
  end if;

  return jsonb_build_object('ok', true, 'record_id', v_row.id, 'status', 'approved');
end;
$$;

create or replace function public.request_coach_compensation_correction(
  p_record_id uuid,
  p_reason text,
  p_confirmed boolean,
  p_snapshot jsonb,
  p_calculation_fingerprint text,
  p_currency text,
  p_compensation_model text,
  p_fixed_minor bigint,
  p_hourly_minor bigint,
  p_per_training_minor bigint,
  p_total_minor bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_original public.coach_compensation_records%rowtype;
  v_existing public.coach_compensation_records%rowtype;
  v_created public.coach_compensation_records%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_token text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication is required.');
  end if;

  select p.club_id into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not private.coach_compensation_record_is_manager(v_club) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Compensation approval is restricted to club managers.');
  end if;

  if p_confirmed is not true then
    return jsonb_build_object('ok', false, 'code', 'confirmation_required', 'message', 'Confirm that this correction replaces the approved amount.');
  end if;

  if v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'reason_required', 'message', 'A correction reason is required.');
  end if;

  select * into v_original
  from public.coach_compensation_records as r
  where r.id = p_record_id
    and r.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Compensation record was not found.');
  end if;

  if v_original.status <> 'approved' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition', 'message', 'Only approved compensation can be corrected.');
  end if;

  perform 1
  from public.coaches as c
  where c.id = v_original.coach_id
    and c.club_id = v_club
  for update;

  perform pg_advisory_xact_lock(
    hashtext(v_club::text),
    hashtext(v_original.coach_id::text || ':' || v_original.reporting_year::text || ':' || v_original.reporting_month::text || ':' || v_original.currency)
  );

  if p_currency is distinct from v_original.currency then
    return jsonb_build_object('ok', false, 'code', 'invalid_currency', 'message', 'A correction cannot change the approved currency.');
  end if;

  if not private.coach_compensation_record_snapshot_valid(
    p_snapshot, v_original.coach_id, v_original.reporting_year, v_original.reporting_month,
    p_currency, p_compensation_model, p_total_minor
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid_snapshot', 'message', 'Calculation snapshot is invalid.');
  end if;

  perform private.coach_compensation_record_lock_sources(
    v_club, v_original.coach_id, v_original.reporting_year, v_original.reporting_month
  );

  if not private.coach_compensation_record_sources_eligible(v_club, v_original.coach_id, p_snapshot) then
    return jsonb_build_object('ok', false, 'code', 'ineligible_sources', 'message', 'Correction sources are not eligible approved compensation inputs.');
  end if;

  select * into v_existing
  from public.coach_compensation_records as r
  where r.club_id = v_club
    and r.coach_id = v_original.coach_id
    and r.reporting_year = v_original.reporting_year
    and r.reporting_month = v_original.reporting_month
    and r.currency = v_original.currency
    and r.status = 'draft'
  for update;

  if found then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate',
      'message', 'A replacement draft already exists for this approved compensation.',
      'record_id', v_existing.id
    );
  end if;

  v_token := private.coach_compensation_record_source_token(
    v_club, v_original.coach_id, v_original.reporting_year, v_original.reporting_month
  );

  begin
    insert into public.coach_compensation_records (
      club_id, coach_id, reporting_year, reporting_month, currency, compensation_model,
      status, version, snapshot, calculation_fingerprint, source_token,
      fixed_minor, hourly_minor, per_training_minor, total_minor, created_by,
      supersedes_record_id, correction_reason
    ) values (
      v_club, v_original.coach_id, v_original.reporting_year, v_original.reporting_month,
      v_original.currency, p_compensation_model, 'draft', v_original.version + 1,
      p_snapshot, p_calculation_fingerprint, v_token,
      p_fixed_minor, p_hourly_minor, p_per_training_minor, p_total_minor, v_uid,
      v_original.id, v_reason
    )
    returning * into v_created;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'duplicate', 'message', 'A replacement draft already exists for this approved compensation.');
  end;

  perform private.coach_compensation_record_write_audit(
    v_club, v_created.id, v_created.coach_id, v_uid, 'correction_initiated', 'approved', 'draft', v_reason, v_original.id
  );

  return jsonb_build_object(
    'ok', true,
    'record_id', v_created.id,
    'status', 'draft',
    'supersedes_record_id', v_original.id
  );
end;
$$;

revoke all on function private.coach_compensation_record_is_manager(uuid) from public, anon;
revoke all on function private.coach_compensation_record_month_bounds(integer, integer) from public, anon, authenticated;
revoke all on function private.coach_compensation_record_lock_sources(uuid, uuid, integer, integer) from public, anon, authenticated;
revoke all on function private.coach_compensation_record_source_token(uuid, uuid, integer, integer) from public, anon, authenticated;
revoke all on function private.coach_compensation_record_snapshot_valid(jsonb, uuid, integer, integer, text, text, bigint) from public, anon, authenticated;
revoke all on function private.coach_compensation_record_sources_eligible(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.coach_compensation_record_beneficiary_profile(uuid) from public, anon, authenticated;
revoke all on function private.coach_compensation_record_write_audit(uuid, uuid, uuid, uuid, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function private.coach_compensation_records_guard() from public, anon, authenticated;
revoke all on function private.coach_compensation_record_audit_guard() from public, anon, authenticated;
grant execute on function private.coach_compensation_record_is_manager(uuid) to authenticated;
grant usage on schema private to authenticated;

revoke all on function public.generate_coach_compensation_draft(uuid, integer, integer, text, text, jsonb, text, bigint, bigint, bigint, bigint) from public, anon;
revoke all on function public.reject_coach_compensation_draft(uuid, text) from public, anon;
revoke all on function public.approve_coach_compensation_draft(uuid, text) from public, anon;
revoke all on function public.request_coach_compensation_correction(uuid, text, boolean, jsonb, text, text, text, bigint, bigint, bigint, bigint) from public, anon;

grant execute on function public.generate_coach_compensation_draft(uuid, integer, integer, text, text, jsonb, text, bigint, bigint, bigint, bigint) to authenticated;
grant execute on function public.reject_coach_compensation_draft(uuid, text) to authenticated;
grant execute on function public.approve_coach_compensation_draft(uuid, text) to authenticated;
grant execute on function public.request_coach_compensation_correction(uuid, text, boolean, jsonb, text, text, text, bigint, bigint, bigint, bigint) to authenticated;

commit;
