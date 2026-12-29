-- Coaches & Staff 2.0 / C7b: Coach Licenses Management
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution and Storage bucket creation require separate explicit approval.
--
-- Administrative license records only. License status does not decide whether a
-- coach may be assigned, substituted, record attendance, or close training.
--
-- Storage: member-photos is a private image bucket with member/coach photo path
-- rules. club-logos is public. License documents use a new private bucket,
-- coach-license-documents, with the same club-scoped Storage policy pattern.
-- Signed URLs are created at read time and are never stored.
--
-- Consistency:
--   1. Validate the file on the server, then upload to a unique private path.
--   2. Save document metadata only after the upload succeeds.
--   3. If metadata save fails, delete the newly uploaded object.
--   4. Replacement uploads a new object and archives the previous reference.
--      The previous object is kept so history remains downloadable.
--   5. Archiving a license keeps its document references and files.
--
-- Warning threshold: 30 club-local calendar days. No club setting is added.
-- Expiration date is inclusive. A license expiring today stays valid through
-- that club-local day and is Expiring Soon. It becomes Expired the next day.
--
-- Rollback considerations:
--   1. Drop C7b RPCs, helpers, audit trigger, document table, license table,
--      and audit table.
--   2. Drop coach-license-documents Storage policies. Leave the private bucket
--      in place if objects exist; do not make it public.
--   3. Existing coaches, assignments, attendance, substitutions, work records,
--      compensation, and membership payments are left intact.

begin;

create schema if not exists private;
create extension if not exists pgcrypto;

create table if not exists public.coach_licenses (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  coach_id uuid not null,
  name text not null,
  license_type text not null,
  issuing_organization text not null,
  license_number text null,
  issue_date date not null,
  expiration_date date null,
  notes text null,
  predecessor_license_id uuid null,
  archived_at timestamptz null,
  archived_by uuid null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  constraint coach_licenses_name_check
    check (length(btrim(name)) between 2 and 160),
  constraint coach_licenses_type_check
    check (length(btrim(license_type)) between 2 and 80),
  constraint coach_licenses_issuer_check
    check (length(btrim(issuing_organization)) between 2 and 160),
  constraint coach_licenses_number_check
    check (
      license_number is null
      or length(btrim(license_number)) between 1 and 80
    ),
  constraint coach_licenses_notes_check
    check (notes is null or length(notes) <= 2000),
  constraint coach_licenses_date_range_check
    check (expiration_date is null or expiration_date >= issue_date),
  constraint coach_licenses_archive_consistency
    check (
      (archived_at is null and archived_by is null)
      or (archived_at is not null and archived_by is not null)
    )
);

create table if not exists public.coach_license_documents (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null,
  club_id uuid not null,
  coach_id uuid not null,
  storage_path text not null,
  original_filename text not null,
  mime_type text not null,
  file_size integer not null,
  uploaded_by uuid not null,
  uploaded_at timestamptz not null default now(),
  archived_at timestamptz null,
  archived_by uuid null,
  replaced_by_document_id uuid null,
  constraint coach_license_documents_path_check
    check (
      length(storage_path) between 10 and 400
      and storage_path !~ '\.\.'
      and storage_path !~ '^/'
    ),
  constraint coach_license_documents_filename_check
    check (length(btrim(original_filename)) between 1 and 180),
  constraint coach_license_documents_mime_check
    check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  constraint coach_license_documents_size_check
    check (file_size > 0 and file_size <= 10485760),
  constraint coach_license_documents_archive_consistency
    check (
      (archived_at is null and archived_by is null)
      or (archived_at is not null and archived_by is not null)
    )
);

create table if not exists public.coach_license_audit (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null,
  club_id uuid not null,
  coach_id uuid not null,
  actor_id uuid not null,
  action text not null,
  before_values jsonb null,
  after_values jsonb null,
  reason text null,
  created_at timestamptz not null default now(),
  constraint coach_license_audit_action_check
    check (
      action in (
        'created',
        'updated',
        'renewed',
        'archived',
        'document_uploaded',
        'document_replaced',
        'document_archived'
      )
    )
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'coach_licenses_club_id_fkey'
  ) then
    alter table public.coach_licenses
      add constraint coach_licenses_club_id_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_licenses_coach_id_fkey'
  ) then
    alter table public.coach_licenses
      add constraint coach_licenses_coach_id_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_licenses_predecessor_fkey'
  ) then
    alter table public.coach_licenses
      add constraint coach_licenses_predecessor_fkey
      foreign key (predecessor_license_id) references public.coach_licenses (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_licenses_created_by_fkey'
  ) then
    alter table public.coach_licenses
      add constraint coach_licenses_created_by_fkey
      foreign key (created_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_licenses_updated_by_fkey'
  ) then
    alter table public.coach_licenses
      add constraint coach_licenses_updated_by_fkey
      foreign key (updated_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_licenses_archived_by_fkey'
  ) then
    alter table public.coach_licenses
      add constraint coach_licenses_archived_by_fkey
      foreign key (archived_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_documents_license_fkey'
  ) then
    alter table public.coach_license_documents
      add constraint coach_license_documents_license_fkey
      foreign key (license_id) references public.coach_licenses (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_documents_club_fkey'
  ) then
    alter table public.coach_license_documents
      add constraint coach_license_documents_club_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_documents_coach_fkey'
  ) then
    alter table public.coach_license_documents
      add constraint coach_license_documents_coach_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_documents_uploaded_by_fkey'
  ) then
    alter table public.coach_license_documents
      add constraint coach_license_documents_uploaded_by_fkey
      foreign key (uploaded_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_documents_archived_by_fkey'
  ) then
    alter table public.coach_license_documents
      add constraint coach_license_documents_archived_by_fkey
      foreign key (archived_by) references public.profiles (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_documents_replaced_by_fkey'
  ) then
    alter table public.coach_license_documents
      add constraint coach_license_documents_replaced_by_fkey
      foreign key (replaced_by_document_id) references public.coach_license_documents (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_audit_license_fkey'
  ) then
    alter table public.coach_license_audit
      add constraint coach_license_audit_license_fkey
      foreign key (license_id) references public.coach_licenses (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_audit_club_fkey'
  ) then
    alter table public.coach_license_audit
      add constraint coach_license_audit_club_fkey
      foreign key (club_id) references public.club (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_audit_coach_fkey'
  ) then
    alter table public.coach_license_audit
      add constraint coach_license_audit_coach_fkey
      foreign key (coach_id) references public.coaches (id) on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'coach_license_audit_actor_fkey'
  ) then
    alter table public.coach_license_audit
      add constraint coach_license_audit_actor_fkey
      foreign key (actor_id) references public.profiles (id) on delete restrict;
  end if;
end $$;

create unique index if not exists coach_license_documents_storage_path_uidx
  on public.coach_license_documents (storage_path);

create index if not exists coach_licenses_club_coach_idx
  on public.coach_licenses (club_id, coach_id, archived_at, expiration_date);

create index if not exists coach_licenses_club_expiration_idx
  on public.coach_licenses (club_id, expiration_date)
  where archived_at is null;

create index if not exists coach_licenses_club_type_idx
  on public.coach_licenses (club_id, license_type);

create index if not exists coach_licenses_predecessor_idx
  on public.coach_licenses (predecessor_license_id)
  where predecessor_license_id is not null;

create index if not exists coach_license_documents_license_idx
  on public.coach_license_documents (license_id, archived_at, uploaded_at desc);

create index if not exists coach_license_audit_license_idx
  on public.coach_license_audit (license_id, created_at desc);

create or replace function private.coach_license_warning_days()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 30;
$$;

create or replace function private.coach_license_club_today(p_club_id uuid)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text := 'Europe/Zagreb';
begin
  if to_regprocedure('private.coach_work_club_timezone(uuid)') is not null then
    v_tz := private.coach_work_club_timezone(p_club_id);
  end if;
  return (now() at time zone v_tz)::date;
end;
$$;

create or replace function private.coach_license_status(
  p_expiration_date date,
  p_today date,
  p_warning_days integer
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_expiration_date is null then 'no_expiration'
    when p_expiration_date < p_today then 'expired'
    when p_expiration_date <= (p_today + p_warning_days) then 'expiring_soon'
    else 'active'
  end;
$$;

create or replace function private.coach_license_snapshot(p_row public.coach_licenses)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'coach_id', p_row.coach_id,
    'name', p_row.name,
    'license_type', p_row.license_type,
    'issuing_organization', p_row.issuing_organization,
    'license_number', p_row.license_number,
    'issue_date', p_row.issue_date,
    'expiration_date', p_row.expiration_date,
    'notes', p_row.notes,
    'predecessor_license_id', p_row.predecessor_license_id,
    'archived_at', p_row.archived_at
  );
$$;

create or replace function private.coach_license_document_snapshot(
  p_row public.coach_license_documents
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'license_id', p_row.license_id,
    'original_filename', p_row.original_filename,
    'mime_type', p_row.mime_type,
    'file_size', p_row.file_size,
    'archived_at', p_row.archived_at,
    'replaced_by_document_id', p_row.replaced_by_document_id
  );
$$;

create or replace function private.coach_license_audit_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'License audit history is append-only.';
end;
$$;

drop trigger if exists coach_license_audit_guard on public.coach_license_audit;
create trigger coach_license_audit_guard
  before update or delete on public.coach_license_audit
  for each row
  execute function private.coach_license_audit_guard();

create or replace function private.coach_license_require_manager()
returns table (actor_id uuid, club_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
begin
  if v_uid is null then
    raise exception 'unauthenticated';
  end if;

  select p.club_id
    into v_club
  from public.profiles as p
  where p.id = v_uid;

  if v_club is null or not coalesce((select private.can_manage_club()), false) then
    raise exception 'forbidden';
  end if;

  actor_id := v_uid;
  club_id := v_club;
  return next;
end;
$$;

create or replace function private.coach_license_duplicate_id(
  p_club_id uuid,
  p_coach_id uuid,
  p_name text,
  p_issuer text,
  p_number text,
  p_issue_date date,
  p_exclude_id uuid
)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id
  from public.coach_licenses as l
  where l.club_id = p_club_id
    and l.coach_id = p_coach_id
    and l.archived_at is null
    and (p_exclude_id is null or l.id <> p_exclude_id)
    and (
      (
        p_number is not null
        and l.license_number is not null
        and lower(l.license_number) = lower(p_number)
      )
      or (
        lower(l.name) = lower(p_name)
        and lower(l.issuing_organization) = lower(p_issuer)
        and l.issue_date = p_issue_date
      )
    )
  order by l.created_at desc
  limit 1;
$$;

create or replace function public.create_coach_license(
  p_coach_id uuid,
  p_name text,
  p_license_type text,
  p_issuing_organization text,
  p_license_number text,
  p_issue_date date,
  p_expiration_date date,
  p_notes text,
  p_confirm_duplicate boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_type text := btrim(coalesce(p_license_type, ''));
  v_issuer text := btrim(coalesce(p_issuing_organization, ''));
  v_number text := nullif(btrim(coalesce(p_license_number, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_coach_club uuid;
  v_duplicate uuid;
  v_row public.coach_licenses%rowtype;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can manage licenses');
  end;

  if p_coach_id is null or p_issue_date is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Coach and issue date are required');
  end if;

  if length(v_name) < 2 or length(v_type) < 2 or length(v_issuer) < 2 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Enter a license name, type, and issuing organization');
  end if;

  if p_expiration_date is not null and p_expiration_date < p_issue_date then
    return jsonb_build_object('ok', false, 'code', 'invalid_dates', 'message', 'Expiration date cannot be before the issue date');
  end if;

  select c.club_id into v_coach_club
  from public.coaches as c
  where c.id = p_coach_id;

  if v_coach_club is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Coach not found');
  end if;

  if v_coach_club is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'cross_club', 'message', 'Coach is outside this club');
  end if;

  v_duplicate := private.coach_license_duplicate_id(
    v_club, p_coach_id, v_name, v_issuer, v_number, p_issue_date, null
  );

  if v_duplicate is not null and not coalesce(p_confirm_duplicate, false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate',
      'duplicate_license_id', v_duplicate,
      'message', 'A similar current license already exists. Confirm to save another record.'
    );
  end if;

  insert into public.coach_licenses (
    club_id, coach_id, name, license_type, issuing_organization, license_number,
    issue_date, expiration_date, notes, created_by, updated_by
  ) values (
    v_club, p_coach_id, v_name, v_type, v_issuer, v_number,
    p_issue_date, p_expiration_date, v_notes, v_actor, v_actor
  )
  returning * into v_row;

  insert into public.coach_license_audit (
    license_id, club_id, coach_id, actor_id, action, before_values, after_values, reason
  ) values (
    v_row.id, v_club, v_row.coach_id, v_actor, 'created', null,
    private.coach_license_snapshot(v_row), null
  );

  return jsonb_build_object('ok', true, 'license_id', v_row.id, 'message', 'License saved');
end;
$$;

create or replace function public.update_coach_license(
  p_license_id uuid,
  p_name text,
  p_license_type text,
  p_issuing_organization text,
  p_license_number text,
  p_issue_date date,
  p_expiration_date date,
  p_notes text,
  p_confirm_duplicate boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_name text := btrim(coalesce(p_name, ''));
  v_type text := btrim(coalesce(p_license_type, ''));
  v_issuer text := btrim(coalesce(p_issuing_organization, ''));
  v_number text := nullif(btrim(coalesce(p_license_number, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_row public.coach_licenses%rowtype;
  v_before jsonb;
  v_duplicate uuid;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can manage licenses');
  end;

  select * into v_row
  from public.coach_licenses as l
  where l.id = p_license_id
    and l.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'License not found');
  end if;

  if v_row.archived_at is not null then
    return jsonb_build_object('ok', false, 'code', 'archived', 'message', 'Archived licenses cannot be edited');
  end if;

  if p_issue_date is null or length(v_name) < 2 or length(v_type) < 2 or length(v_issuer) < 2 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Enter a license name, type, issuing organization, and issue date');
  end if;

  if p_expiration_date is not null and p_expiration_date < p_issue_date then
    return jsonb_build_object('ok', false, 'code', 'invalid_dates', 'message', 'Expiration date cannot be before the issue date');
  end if;

  v_duplicate := private.coach_license_duplicate_id(
    v_club, v_row.coach_id, v_name, v_issuer, v_number, p_issue_date, v_row.id
  );

  if v_duplicate is not null and not coalesce(p_confirm_duplicate, false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate',
      'duplicate_license_id', v_duplicate,
      'message', 'A similar current license already exists. Confirm to save this change.'
    );
  end if;

  v_before := private.coach_license_snapshot(v_row);

  update public.coach_licenses
  set
    name = v_name,
    license_type = v_type,
    issuing_organization = v_issuer,
    license_number = v_number,
    issue_date = p_issue_date,
    expiration_date = p_expiration_date,
    notes = v_notes,
    updated_by = v_actor,
    updated_at = now()
  where id = v_row.id
  returning * into v_row;

  insert into public.coach_license_audit (
    license_id, club_id, coach_id, actor_id, action, before_values, after_values, reason
  ) values (
    v_row.id, v_club, v_row.coach_id, v_actor, 'updated', v_before,
    private.coach_license_snapshot(v_row), null
  );

  return jsonb_build_object('ok', true, 'license_id', v_row.id, 'message', 'License updated');
end;
$$;

create or replace function public.renew_coach_license(
  p_license_id uuid,
  p_issue_date date,
  p_expiration_date date,
  p_license_number text,
  p_notes text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_number text := nullif(btrim(coalesce(p_license_number, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_previous public.coach_licenses%rowtype;
  v_row public.coach_licenses%rowtype;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can manage licenses');
  end;

  if length(v_reason) < 3 or length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_reason', 'message', 'Enter a renewal reason of at least 3 characters');
  end if;

  select * into v_previous
  from public.coach_licenses as l
  where l.id = p_license_id
    and l.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'License not found');
  end if;

  if p_issue_date is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input', 'message', 'Renewal issue date is required');
  end if;

  if p_expiration_date is not null and p_expiration_date < p_issue_date then
    return jsonb_build_object('ok', false, 'code', 'invalid_dates', 'message', 'Expiration date cannot be before the issue date');
  end if;

  if exists (
    select 1
    from public.coach_licenses as successor
    where successor.predecessor_license_id = v_previous.id
      and successor.club_id = v_club
      and successor.archived_at is null
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'duplicate',
      'message', 'This license already has a current renewal'
    );
  end if;

  insert into public.coach_licenses (
    club_id, coach_id, name, license_type, issuing_organization, license_number,
    issue_date, expiration_date, notes, predecessor_license_id, created_by, updated_by
  ) values (
    v_club,
    v_previous.coach_id,
    v_previous.name,
    v_previous.license_type,
    v_previous.issuing_organization,
    v_number,
    p_issue_date,
    p_expiration_date,
    v_notes,
    v_previous.id,
    v_actor,
    v_actor
  )
  returning * into v_row;

  insert into public.coach_license_audit (
    license_id, club_id, coach_id, actor_id, action, before_values, after_values, reason
  ) values (
    v_row.id, v_club, v_row.coach_id, v_actor, 'renewed',
    private.coach_license_snapshot(v_previous),
    private.coach_license_snapshot(v_row),
    v_reason
  );

  return jsonb_build_object(
    'ok', true,
    'license_id', v_row.id,
    'predecessor_license_id', v_previous.id,
    'message', 'License renewed'
  );
end;
$$;

create or replace function public.archive_coach_license(
  p_license_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.coach_licenses%rowtype;
  v_before jsonb;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can manage licenses');
  end;

  if length(v_reason) < 3 or length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'code', 'invalid_reason', 'message', 'Enter an archive reason of at least 3 characters');
  end if;

  select * into v_row
  from public.coach_licenses as l
  where l.id = p_license_id
    and l.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'License not found');
  end if;

  if v_row.archived_at is not null then
    return jsonb_build_object('ok', true, 'license_id', v_row.id, 'message', 'License is already archived');
  end if;

  v_before := private.coach_license_snapshot(v_row);

  update public.coach_licenses
  set
    archived_at = now(),
    archived_by = v_actor,
    updated_by = v_actor,
    updated_at = now()
  where id = v_row.id
  returning * into v_row;

  insert into public.coach_license_audit (
    license_id, club_id, coach_id, actor_id, action, before_values, after_values, reason
  ) values (
    v_row.id, v_club, v_row.coach_id, v_actor, 'archived', v_before,
    private.coach_license_snapshot(v_row), v_reason
  );

  return jsonb_build_object('ok', true, 'license_id', v_row.id, 'message', 'License archived');
end;
$$;

create or replace function public.register_coach_license_document(
  p_license_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_mime_type text,
  p_file_size integer,
  p_replace_document_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_license public.coach_licenses%rowtype;
  v_previous public.coach_license_documents%rowtype;
  v_row public.coach_license_documents%rowtype;
  v_path text := btrim(coalesce(p_storage_path, ''));
  v_name text := btrim(coalesce(p_original_filename, ''));
  v_expected_prefix text;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can manage licenses');
  end;

  select * into v_license
  from public.coach_licenses as l
  where l.id = p_license_id
    and l.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'License not found');
  end if;

  if v_license.archived_at is not null then
    return jsonb_build_object('ok', false, 'code', 'archived', 'message', 'Documents cannot be added to an archived license');
  end if;

  v_expected_prefix := v_club::text || '/' || v_license.coach_id::text || '/' || v_license.id::text || '/';
  if v_path is null
     or position('..' in v_path) > 0
     or left(v_path, 1) = '/'
     or v_path not like v_expected_prefix || '%'
     or length(v_path) > 400 then
    return jsonb_build_object('ok', false, 'code', 'invalid_path', 'message', 'Document path is not valid for this license');
  end if;

  if p_mime_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
     or p_file_size is null
     or p_file_size <= 0
     or p_file_size > 10485760
     or length(v_name) < 1 then
    return jsonb_build_object('ok', false, 'code', 'invalid_file', 'message', 'Document type or size is not allowed');
  end if;

  if p_replace_document_id is not null then
    select * into v_previous
    from public.coach_license_documents as d
    where d.id = p_replace_document_id
      and d.license_id = v_license.id
      and d.club_id = v_club
    for update;

    if not found or v_previous.archived_at is not null then
      return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Document to replace was not found');
    end if;
  end if;

  insert into public.coach_license_documents (
    license_id, club_id, coach_id, storage_path, original_filename,
    mime_type, file_size, uploaded_by
  ) values (
    v_license.id, v_club, v_license.coach_id, v_path, v_name,
    p_mime_type, p_file_size, v_actor
  )
  returning * into v_row;

  if v_previous.id is not null then
    update public.coach_license_documents
    set
      archived_at = now(),
      archived_by = v_actor,
      replaced_by_document_id = v_row.id
    where id = v_previous.id;
  end if;

  insert into public.coach_license_audit (
    license_id, club_id, coach_id, actor_id, action, before_values, after_values, reason
  ) values (
    v_license.id,
    v_club,
    v_license.coach_id,
    v_actor,
    case when v_previous.id is null then 'document_uploaded' else 'document_replaced' end,
    case when v_previous.id is null then null else private.coach_license_document_snapshot(v_previous) end,
    private.coach_license_document_snapshot(v_row),
    null
  );

  return jsonb_build_object('ok', true, 'document_id', v_row.id, 'message', 'Document saved');
end;
$$;

create or replace function public.archive_coach_license_document(
  p_document_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row public.coach_license_documents%rowtype;
  v_before jsonb;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can manage licenses');
  end;

  if length(v_reason) < 3 then
    return jsonb_build_object('ok', false, 'code', 'invalid_reason', 'message', 'Enter an archive reason of at least 3 characters');
  end if;

  select * into v_row
  from public.coach_license_documents as d
  where d.id = p_document_id
    and d.club_id = v_club
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Document not found');
  end if;

  if v_row.archived_at is not null then
    return jsonb_build_object('ok', true, 'document_id', v_row.id, 'message', 'Document is already archived');
  end if;

  v_before := private.coach_license_document_snapshot(v_row);

  update public.coach_license_documents
  set archived_at = now(), archived_by = v_actor
  where id = v_row.id
  returning * into v_row;

  insert into public.coach_license_audit (
    license_id, club_id, coach_id, actor_id, action, before_values, after_values, reason
  ) values (
    v_row.license_id, v_club, v_row.coach_id, v_actor, 'document_archived',
    v_before, private.coach_license_document_snapshot(v_row), v_reason
  );

  return jsonb_build_object('ok', true, 'document_id', v_row.id, 'message', 'Document archived');
end;
$$;

create or replace function public.list_coach_licenses(
  p_coach_id uuid default null,
  p_status text default null,
  p_license_type text default null,
  p_expires_within_days integer default null,
  p_archived text default 'current',
  p_page integer default 1,
  p_page_size integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_today date;
  v_warning integer := private.coach_license_warning_days();
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_size integer := least(greatest(coalesce(p_page_size, 50), 1), 100);
  v_archived text := coalesce(nullif(btrim(p_archived), ''), 'current');
  v_total integer;
  v_summary jsonb;
  v_rows jsonb;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can view licenses');
  end;

  if p_coach_id is not null and not exists (
    select 1 from public.coaches as c
    where c.id = p_coach_id and c.club_id = v_club
  ) then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Coach not found');
  end if;

  v_today := private.coach_license_club_today(v_club);

  with filtered as (
    select
      l.id,
      l.coach_id,
      btrim(concat_ws(' ', c.first_name, c.last_name)) as coach_name,
      l.name,
      l.license_type,
      l.issuing_organization,
      l.license_number,
      l.issue_date,
      l.expiration_date,
      l.archived_at,
      l.predecessor_license_id,
      private.coach_license_status(l.expiration_date, v_today, v_warning) as status,
      case
        when l.expiration_date is null then null
        else (l.expiration_date - v_today)
      end as days_until_expiration
    from public.coach_licenses as l
    join public.coaches as c
      on c.id = l.coach_id
     and c.club_id = l.club_id
    where l.club_id = v_club
      and (p_coach_id is null or l.coach_id = p_coach_id)
      and (p_license_type is null or btrim(p_license_type) = '' or l.license_type = btrim(p_license_type))
      and (
        v_archived = 'all'
        or (v_archived = 'archived' and l.archived_at is not null)
        or (v_archived = 'current' and l.archived_at is null)
      )
      and (
        p_status is null
        or btrim(p_status) = ''
        or p_status = 'all'
        or private.coach_license_status(l.expiration_date, v_today, v_warning) = p_status
      )
      and (
        p_expires_within_days is null
        or (
          l.expiration_date is not null
          and l.expiration_date >= v_today
          and l.expiration_date <= (v_today + p_expires_within_days)
        )
      )
  )
  select
    count(*)::integer,
    jsonb_build_object(
      'total', count(*) filter (where archived_at is null),
      'active', count(*) filter (where archived_at is null and status = 'active'),
      'expiring_soon', count(*) filter (where archived_at is null and status = 'expiring_soon'),
      'expired', count(*) filter (where archived_at is null and status = 'expired'),
      'no_expiration', count(*) filter (where archived_at is null and status = 'no_expiration')
    ),
    coalesce(
      jsonb_agg(to_jsonb(page_rows) order by page_rows.expiration_date nulls last, page_rows.coach_name, page_rows.id),
      '[]'::jsonb
    )
  into v_total, v_summary, v_rows
  from (
    select *
    from filtered
    order by expiration_date nulls last, coach_name, id
    offset (v_page - 1) * v_size
    limit v_size
  ) as page_rows
  right join (select 1) as anchor on true;

  -- The aggregate above pages before counting. Recompute totals from the full filter.
  with filtered as (
    select
      l.id,
      l.archived_at,
      private.coach_license_status(l.expiration_date, v_today, v_warning) as status
    from public.coach_licenses as l
    where l.club_id = v_club
      and (p_coach_id is null or l.coach_id = p_coach_id)
      and (p_license_type is null or btrim(p_license_type) = '' or l.license_type = btrim(p_license_type))
      and (
        v_archived = 'all'
        or (v_archived = 'archived' and l.archived_at is not null)
        or (v_archived = 'current' and l.archived_at is null)
      )
      and (
        p_status is null
        or btrim(p_status) = ''
        or p_status = 'all'
        or private.coach_license_status(l.expiration_date, v_today, v_warning) = p_status
      )
      and (
        p_expires_within_days is null
        or (
          l.expiration_date is not null
          and l.expiration_date >= v_today
          and l.expiration_date <= (v_today + p_expires_within_days)
        )
      )
  )
  select
    count(*)::integer,
    jsonb_build_object(
      'total', count(*) filter (where archived_at is null),
      'active', count(*) filter (where archived_at is null and status = 'active'),
      'expiring_soon', count(*) filter (where archived_at is null and status = 'expiring_soon'),
      'expired', count(*) filter (where archived_at is null and status = 'expired'),
      'no_expiration', count(*) filter (where archived_at is null and status = 'no_expiration')
    )
  into v_total, v_summary
  from filtered;

  with filtered as (
    select
      l.id,
      l.coach_id,
      btrim(concat_ws(' ', c.first_name, c.last_name)) as coach_name,
      l.name,
      l.license_type,
      l.issuing_organization,
      l.license_number,
      l.issue_date,
      l.expiration_date,
      l.archived_at,
      l.predecessor_license_id,
      private.coach_license_status(l.expiration_date, v_today, v_warning) as status,
      case
        when l.expiration_date is null then null
        else (l.expiration_date - v_today)
      end as days_until_expiration,
      coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', d.id,
            'original_filename', d.original_filename
          )
          order by d.uploaded_at, d.id
        )
        from public.coach_license_documents as d
        where d.license_id = l.id
          and d.club_id = l.club_id
          and d.archived_at is null
      ), '[]'::jsonb) as documents
    from public.coach_licenses as l
    join public.coaches as c
      on c.id = l.coach_id
     and c.club_id = l.club_id
    where l.club_id = v_club
      and (p_coach_id is null or l.coach_id = p_coach_id)
      and (p_license_type is null or btrim(p_license_type) = '' or l.license_type = btrim(p_license_type))
      and (
        v_archived = 'all'
        or (v_archived = 'archived' and l.archived_at is not null)
        or (v_archived = 'current' and l.archived_at is null)
      )
      and (
        p_status is null
        or btrim(p_status) = ''
        or p_status = 'all'
        or private.coach_license_status(l.expiration_date, v_today, v_warning) = p_status
      )
      and (
        p_expires_within_days is null
        or (
          l.expiration_date is not null
          and l.expiration_date >= v_today
          and l.expiration_date <= (v_today + p_expires_within_days)
        )
      )
    order by l.expiration_date nulls last, coach_name, l.id
    offset (v_page - 1) * v_size
    limit v_size
  )
  select coalesce(jsonb_agg(to_jsonb(filtered) order by filtered.expiration_date nulls last, filtered.coach_name, filtered.id), '[]'::jsonb)
    into v_rows
  from filtered;

  return jsonb_build_object(
    'ok', true,
    'today', v_today,
    'warning_days', v_warning,
    'page', v_page,
    'page_size', v_size,
    'total', coalesce(v_total, 0),
    'summary', coalesce(v_summary, jsonb_build_object(
      'total', 0, 'active', 0, 'expiring_soon', 0, 'expired', 0, 'no_expiration', 0
    )),
    'licenses', coalesce(v_rows, '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_coach_license(p_license_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_today date;
  v_warning integer := private.coach_license_warning_days();
  v_license jsonb;
  v_documents jsonb;
  v_audit jsonb;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can view licenses');
  end;

  v_today := private.coach_license_club_today(v_club);

  select jsonb_build_object(
    'id', l.id,
    'coach_id', l.coach_id,
    'coach_name', btrim(concat_ws(' ', c.first_name, c.last_name)),
    'name', l.name,
    'license_type', l.license_type,
    'issuing_organization', l.issuing_organization,
    'license_number', l.license_number,
    'issue_date', l.issue_date,
    'expiration_date', l.expiration_date,
    'notes', l.notes,
    'predecessor_license_id', l.predecessor_license_id,
    'archived_at', l.archived_at,
    'created_at', l.created_at,
    'updated_at', l.updated_at,
    'status', private.coach_license_status(l.expiration_date, v_today, v_warning),
    'days_until_expiration', case
      when l.expiration_date is null then null
      else (l.expiration_date - v_today)
    end
  )
    into v_license
  from public.coach_licenses as l
  join public.coaches as c on c.id = l.coach_id and c.club_id = l.club_id
  where l.id = p_license_id
    and l.club_id = v_club;

  if v_license is null then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'License not found');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'original_filename', d.original_filename,
    'mime_type', d.mime_type,
    'file_size', d.file_size,
    'uploaded_at', d.uploaded_at,
    'archived_at', d.archived_at,
    'replaced_by_document_id', d.replaced_by_document_id
  ) order by d.uploaded_at desc), '[]'::jsonb)
    into v_documents
  from public.coach_license_documents as d
  where d.license_id = p_license_id
    and d.club_id = v_club;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'action', a.action,
    'actor_id', a.actor_id,
    'reason', a.reason,
    'created_at', a.created_at,
    'before_values', a.before_values,
    'after_values', a.after_values
  ) order by a.created_at desc), '[]'::jsonb)
    into v_audit
  from public.coach_license_audit as a
  where a.license_id = p_license_id
    and a.club_id = v_club;

  return jsonb_build_object(
    'ok', true,
    'today', v_today,
    'warning_days', v_warning,
    'license', v_license,
    'documents', v_documents,
    'audit', v_audit
  );
end;
$$;

create or replace function public.get_coach_license_document_access(p_document_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_club uuid;
  v_row public.coach_license_documents%rowtype;
begin
  begin
    select actor_id, club_id into v_actor, v_club
    from private.coach_license_require_manager();
  exception
    when others then
      if sqlerrm = 'unauthenticated' then
        return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'Authentication required');
      end if;
      return jsonb_build_object('ok', false, 'code', 'forbidden', 'message', 'Only an authorized manager can open license documents');
  end;

  select * into v_row
  from public.coach_license_documents as d
  where d.id = p_document_id
    and d.club_id = v_club;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'Document not found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'document_id', v_row.id,
    'license_id', v_row.license_id,
    'storage_path', v_row.storage_path,
    'original_filename', v_row.original_filename,
    'mime_type', v_row.mime_type
  );
end;
$$;

alter table public.coach_licenses enable row level security;
alter table public.coach_license_documents enable row level security;
alter table public.coach_license_audit enable row level security;

drop policy if exists coach_licenses_select_managers on public.coach_licenses;
create policy coach_licenses_select_managers
on public.coach_licenses
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists coach_license_documents_select_managers on public.coach_license_documents;
create policy coach_license_documents_select_managers
on public.coach_license_documents
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

drop policy if exists coach_license_audit_select_managers on public.coach_license_audit;
create policy coach_license_audit_select_managers
on public.coach_license_audit
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
  and (select private.can_manage_club())
);

revoke all on table public.coach_licenses from public, anon, authenticated;
revoke all on table public.coach_license_documents from public, anon, authenticated;
revoke all on table public.coach_license_audit from public, anon, authenticated;
grant select on table public.coach_licenses to authenticated;
grant select on table public.coach_license_documents to authenticated;
grant select on table public.coach_license_audit to authenticated;
grant all on table public.coach_licenses to service_role;
grant all on table public.coach_license_documents to service_role;
grant select, insert on table public.coach_license_audit to service_role;

revoke all on function private.coach_license_warning_days() from public, anon, authenticated;
revoke all on function private.coach_license_club_today(uuid) from public, anon, authenticated;
revoke all on function private.coach_license_status(date, date, integer) from public, anon, authenticated;
revoke all on function private.coach_license_snapshot(public.coach_licenses) from public, anon, authenticated;
revoke all on function private.coach_license_document_snapshot(public.coach_license_documents) from public, anon, authenticated;
revoke all on function private.coach_license_audit_guard() from public, anon, authenticated;
revoke all on function private.coach_license_require_manager() from public, anon, authenticated;
revoke all on function private.coach_license_duplicate_id(uuid, uuid, text, text, text, date, uuid) from public, anon, authenticated;

revoke all on function public.create_coach_license(uuid, text, text, text, text, date, date, text, boolean) from public, anon;
revoke all on function public.update_coach_license(uuid, text, text, text, text, date, date, text, boolean) from public, anon;
revoke all on function public.renew_coach_license(uuid, date, date, text, text, text) from public, anon;
revoke all on function public.archive_coach_license(uuid, text) from public, anon;
revoke all on function public.register_coach_license_document(uuid, text, text, text, integer, uuid) from public, anon;
revoke all on function public.archive_coach_license_document(uuid, text) from public, anon;
revoke all on function public.list_coach_licenses(uuid, text, text, integer, text, integer, integer) from public, anon;
revoke all on function public.get_coach_license(uuid) from public, anon;
revoke all on function public.get_coach_license_document_access(uuid) from public, anon;

grant execute on function public.create_coach_license(uuid, text, text, text, text, date, date, text, boolean) to authenticated, service_role;
grant execute on function public.update_coach_license(uuid, text, text, text, text, date, date, text, boolean) to authenticated, service_role;
grant execute on function public.renew_coach_license(uuid, date, date, text, text, text) to authenticated, service_role;
grant execute on function public.archive_coach_license(uuid, text) to authenticated, service_role;
grant execute on function public.register_coach_license_document(uuid, text, text, text, integer, uuid) to authenticated, service_role;
grant execute on function public.archive_coach_license_document(uuid, text) to authenticated, service_role;
grant execute on function public.list_coach_licenses(uuid, text, text, integer, text, integer, integer) to authenticated, service_role;
grant execute on function public.get_coach_license(uuid) to authenticated, service_role;
grant execute on function public.get_coach_license_document_access(uuid) to authenticated, service_role;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'coach-license-documents',
      'coach-license-documents',
      false,
      10485760,
      array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
  end if;

  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists coach_license_documents_select_managers on storage.objects';
    execute 'drop policy if exists coach_license_documents_insert_managers on storage.objects';
    execute 'drop policy if exists coach_license_documents_delete_managers on storage.objects';

    execute $policy$
      create policy coach_license_documents_select_managers
      on storage.objects
      for select
      to authenticated
      using (
        bucket_id = 'coach-license-documents'
        and (storage.foldername(name))[1] = (
          select club_id::text from public.profiles where id = auth.uid()
        )
        and exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and (
              coalesce(p.is_owner, false) = true
              or p.role in ('owner', 'admin', 'superadmin')
            )
        )
      )
    $policy$;

    execute $policy$
      create policy coach_license_documents_insert_managers
      on storage.objects
      for insert
      to authenticated
      with check (
        bucket_id = 'coach-license-documents'
        and (storage.foldername(name))[1] = (
          select club_id::text from public.profiles where id = auth.uid()
        )
        and exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and (
              coalesce(p.is_owner, false) = true
              or p.role in ('owner', 'admin', 'superadmin')
            )
        )
        and exists (
          select 1
          from public.coaches c
          join public.profiles p on p.id = auth.uid()
          where c.id::text = (storage.foldername(name))[2]
            and c.club_id = p.club_id
        )
        and exists (
          select 1
          from public.coach_licenses l
          join public.profiles p on p.id = auth.uid()
          where l.id::text = (storage.foldername(name))[3]
            and l.club_id = p.club_id
            and l.coach_id::text = (storage.foldername(name))[2]
            and l.archived_at is null
        )
      )
    $policy$;

    execute $policy$
      create policy coach_license_documents_delete_managers
      on storage.objects
      for delete
      to authenticated
      using (
        bucket_id = 'coach-license-documents'
        and (storage.foldername(name))[1] = (
          select club_id::text from public.profiles where id = auth.uid()
        )
        and exists (
          select 1 from public.profiles p
          where p.id = auth.uid()
            and (
              coalesce(p.is_owner, false) = true
              or p.role in ('owner', 'admin', 'superadmin')
            )
        )
      )
    $policy$;
  end if;
end $$;

commit;
