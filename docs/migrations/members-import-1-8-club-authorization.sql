-- =============================================================================
-- Members Import 1.8 — per-club database authorization
-- DO NOT APPLY to production until the owner approves this exact file.
-- =============================================================================
-- File: docs/migrations/members-import-1-8-club-authorization.sql
-- Not under supabase/migrations/. CI, merge, and Vercel do not execute it.
--
-- Replaces the general-import use of private.member_import_settings.writes_enabled.
-- That global flag stays false. A row in private.member_import_club_grants
-- authorizes exactly one club. private.member_import_settings.emergency_stop
-- blocks every new import, including a club grant and the legacy flag.
--
-- The effective club is private.current_profile_club_id(). Client JSON cannot
-- choose it. service_role is rejected inside the function and its EXECUTE
-- grant is revoked.
--
-- Preconditions, read before apply:
--   public.import_members_batch(uuid, jsonb, text) exists
--   private.member_import_settings exists
--   public.club exists
--   private.can_manage_club() and private.current_profile_club_id() exist
-- This file raises and stops when the function or settings table is missing.
-- It does not UPDATE existing members and does not enable the legacy global flag.
--
-- Rollback limitation: committed member inserts are data and are not undone by
-- disabling a grant or enabling the emergency stop. See the rollback section
-- at the bottom of this file. Do not run that section as part of the apply.
-- =============================================================================

do $precondition$
begin
  if to_regprocedure('public.import_members_batch(uuid,jsonb,text)') is null then
    raise exception 'STOP: public.import_members_batch(uuid, jsonb, text) is not installed';
  end if;
  if to_regprocedure('private.member_import_writes_enabled()') is null then
    raise exception 'STOP: private.member_import_writes_enabled() is not installed';
  end if;
  if to_regclass('private.member_import_settings') is null then
    raise exception 'STOP: private.member_import_settings is not installed';
  end if;
  if to_regclass('public.club') is null then
    raise exception 'STOP: public.club is not installed';
  end if;
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'members'
      and column_name = 'family_contact_email'
  ) then
    raise exception 'STOP: public.members.family_contact_email is not installed';
  end if;
end
$precondition$;

-- Default true: applying this file leaves every new import stopped until an
-- owner clears the stop. A second run does not change an existing column.
do $emergency_column$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'private'
      and table_name = 'member_import_settings'
      and column_name = 'emergency_stop'
  ) then
    alter table private.member_import_settings
      add column emergency_stop boolean not null default true;
  end if;
end
$emergency_column$;

comment on column private.member_import_settings.emergency_stop is
  'Import 1.8: when true, import_members_batch refuses every new member insert.';

create table if not exists private.member_import_club_grants (
  club_id uuid primary key references public.club(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_note text
);

comment on table private.member_import_club_grants is
  'Import 1.8: one explicit authorization row per club. Missing row means not authorized.';

create table if not exists private.member_import_auth_audit (
  id bigint generated always as identity primary key,
  event_type text not null
    check (event_type in ('emergency_stop', 'legacy_gate', 'club_grant')),
  club_id uuid,
  enabled boolean not null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_member_import_auth_audit_created
  on private.member_import_auth_audit (created_at desc);

comment on table private.member_import_auth_audit is
  'Import 1.8: append-only record of emergency-stop, legacy-gate, and club-grant changes.';

revoke all on table private.member_import_club_grants from public;
revoke all on table private.member_import_club_grants from anon;
revoke all on table private.member_import_club_grants from authenticated;
revoke all on table private.member_import_club_grants from service_role;
revoke all on table private.member_import_auth_audit from public;
revoke all on table private.member_import_auth_audit from anon;
revoke all on table private.member_import_auth_audit from authenticated;
revoke all on table private.member_import_auth_audit from service_role;
revoke all on table private.member_import_settings from service_role;

create or replace function private.member_import_emergency_stop()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.emergency_stop
     from private.member_import_settings as s
     where s.id),
    true
  );
$$;

create or replace function private.member_import_club_authorized(p_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select g.enabled
     from private.member_import_club_grants as g
     where g.club_id = p_club_id),
    false
  );
$$;

revoke all on function private.member_import_emergency_stop() from public;
revoke all on function private.member_import_emergency_stop() from anon;
revoke all on function private.member_import_emergency_stop() from authenticated;
revoke all on function private.member_import_emergency_stop() from service_role;
revoke all on function private.member_import_club_authorized(uuid) from public;
revoke all on function private.member_import_club_authorized(uuid) from anon;
revoke all on function private.member_import_club_authorized(uuid) from authenticated;
revoke all on function private.member_import_club_authorized(uuid) from service_role;

comment on function private.member_import_emergency_stop() is
  'Import 1.8: missing settings row fails closed (stopped).';

comment on function private.member_import_club_authorized(uuid) is
  'Import 1.8: missing club grant fails closed.';

create or replace function private.member_import_audit_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.emergency_stop is distinct from old.emergency_stop then
    insert into private.member_import_auth_audit (event_type, club_id, enabled, note)
    values ('emergency_stop', null, new.emergency_stop, new.updated_note);
  end if;
  if new.writes_enabled is distinct from old.writes_enabled then
    insert into private.member_import_auth_audit (event_type, club_id, enabled, note)
    values ('legacy_gate', null, new.writes_enabled, new.updated_note);
  end if;
  return new;
end;
$$;

create or replace function private.member_import_audit_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.member_import_auth_audit (event_type, club_id, enabled, note)
  values ('club_grant', new.club_id, new.enabled, new.updated_note);
  return new;
end;
$$;

drop trigger if exists member_import_settings_audit on private.member_import_settings;
create trigger member_import_settings_audit
  after update on private.member_import_settings
  for each row
  execute function private.member_import_audit_settings();

drop trigger if exists member_import_club_grants_audit on private.member_import_club_grants;
create trigger member_import_club_grants_audit
  after insert or update on private.member_import_club_grants
  for each row
  execute function private.member_import_audit_grant();

revoke all on function private.member_import_audit_settings() from public;
revoke all on function private.member_import_audit_settings() from anon;
revoke all on function private.member_import_audit_settings() from authenticated;
revoke all on function private.member_import_audit_settings() from service_role;
revoke all on function private.member_import_audit_grant() from public;
revoke all on function private.member_import_audit_grant() from anon;
revoke all on function private.member_import_audit_grant() from authenticated;
revoke all on function private.member_import_audit_grant() from service_role;

alter table private.member_import_settings enable row level security;
alter table private.member_import_club_grants enable row level security;
alter table private.member_import_auth_audit enable row level security;

revoke all on function private.member_import_writes_enabled() from service_role;
revoke all on function private.member_import_client_result(jsonb) from service_role;

create or replace function private.member_import_client_result(p_result jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when coalesce(p_result->>'message', '') ~* '(duplicate key|invalid input syntax|violates[[:space:]]|sqlerrm|syntax error)'
      then (coalesce(p_result, '{}'::jsonb) - 'detail' - 'error_code')
           || jsonb_build_object(
                'message', 'Atomic batch failed; no members were inserted.'
              )
    else coalesce(p_result, '{}'::jsonb) - 'detail' - 'error_code'
  end;
$$;

revoke all on function private.member_import_client_result(jsonb) from public;
revoke all on function private.member_import_client_result(jsonb) from anon;
revoke all on function private.member_import_client_result(jsonb) from authenticated;

comment on function private.member_import_client_result(jsonb) is
  'Import 1.7: strip detail and error_code from an RPC result. Does not write the ledger.';

create or replace function public.import_members_batch(
  p_run_id uuid,
  p_rows jsonb,
  p_payload_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_profile_id uuid;
  v_prior public.member_import_runs%rowtype;
  v_claim_id uuid;
  v_now timestamptz := now();
  v_elem jsonb;
  v_row_number integer;
  v_first_name text;
  v_last_name text;
  v_email text;
  v_family_contact_email text;
  v_phone text;
  v_dob date;
  v_external_code text;
  v_oib text;
  v_gender text;
  v_address text;
  v_member_id bigint;
  v_results jsonb := '[]'::jsonb;
  v_result jsonb;
  v_row_count integer;
  v_normalized jsonb;
  v_canonical jsonb;
  v_server_fp text;
  v_max_rows constant integer := 500;
  -- Stuck pending older than this is marked failed (stale_pending); caller
  -- must mint a new run_id to retry. No automatic re-insert of the same claim.
  v_pending_stale_interval constant interval := interval '15 minutes';
  v_writes_enabled boolean := false;
  v_emergency boolean := true;
  v_club_authorized boolean := false;
  v_import_allowed boolean := false;
  v_stale_updated integer;
  v_caught_state text;
  v_caught_message text;
  v_public_code text;
  v_public_message text;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'Authentication required.'
    );
  end if;

  -- service_role can hold a user id in some tooling. It is never a club import.
  -- PostgREST exposes the role on request.jwt.claim.role and inside
  -- request.jwt.claims. Either path is rejected before a club grant is read.
  if coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
     or coalesce(
       case
         when nullif(btrim(current_setting('request.jwt.claims', true)), '') is null then null
         else (btrim(current_setting('request.jwt.claims', true))::jsonb ->> 'role')
       end,
       ''
     ) = 'service_role'
  then
    return jsonb_build_object(
      'ok', false,
      'code', 'service_role_forbidden',
      'message', 'The service role cannot import members. No members were inserted.',
      'run_id', p_run_id,
      'imported_count', 0
    );
  end if;

  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You do not have permission to import members for this club.'
    );
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if p_run_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_run_id',
      'message', 'Import run id is required.'
    );
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_rows',
      'message', 'p_rows must be a JSON array.'
    );
  end if;

  v_row_count := jsonb_array_length(p_rows);
  if v_row_count > v_max_rows then
    return jsonb_build_object(
      'ok', false,
      'code', 'row_cap_exceeded',
      'message', format('p_rows exceeds first-release cap of %s.', v_max_rows),
      'max_rows', v_max_rows,
      'row_count', v_row_count
    );
  end if;

  if p_payload_fingerprint is null
     or btrim(p_payload_fingerprint) = ''
     or length(p_payload_fingerprint) <> 64 then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_fingerprint',
      'message', 'p_payload_fingerprint must be a 64-char SHA-256 hex digest.'
    );
  end if;

  -- Reject non-integer row numbers before the fingerprint cast. A cast here
  -- sits outside the insert block and would otherwise escape as a raw error.
  if exists (
    select 1
    from jsonb_array_elements(p_rows) as e
    where nullif(btrim(coalesce(e->>'row_number', '')), '') is not null
      and btrim(e->>'row_number') !~ '^[0-9]+$'
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_input',
      'message', 'One or more rows contain an invalid value. No members were inserted.',
      'run_id', p_run_id,
      'idempotent_replay', false,
      'imported_count', 0,
      'rows', '[]'::jsonb
    );
  end if;

  -- -------------------------------------------------------------------------
  -- Server recompute fingerprint (must match idempotency.ts canonical rules).
  -- jsonb object keys are ordered by length then bytes; ::text is deterministic.
  -- -------------------------------------------------------------------------
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'address', nullif(btrim(coalesce(e->>'address', '')), ''),
        'date_of_birth', nullif(btrim(coalesce(e->>'date_of_birth', '')), ''),
        'email', lower(nullif(btrim(coalesce(e->>'email', '')), '')),
        'external_code', nullif(btrim(coalesce(e->>'external_code', '')), ''),
        'family_contact_email', lower(nullif(btrim(coalesce(e->>'family_contact_email', '')), '')),
        'first_name', nullif(btrim(coalesce(e->>'first_name', '')), ''),
        'gender', nullif(btrim(coalesce(e->>'gender', '')), ''),
        'last_name', nullif(btrim(coalesce(e->>'last_name', '')), ''),
        'oib', nullif(btrim(coalesce(e->>'oib', '')), ''),
        'phone', nullif(btrim(coalesce(e->>'phone', '')), ''),
        'row_number', nullif(e->>'row_number', '')::integer
      )
      order by nullif(e->>'row_number', '')::integer asc nulls last
    ),
    '[]'::jsonb
  )
  into v_normalized
  from jsonb_array_elements(p_rows) as e;

  v_canonical := jsonb_build_object(
    'clubId', v_club_id,
    'rows', v_normalized,
    'v', 1
  );

  v_server_fp := encode(
    extensions.digest(convert_to(v_canonical::text, 'UTF8'), 'sha256'),
    'hex'
  );

  if lower(p_payload_fingerprint) <> v_server_fp then
    return jsonb_build_object(
      'ok', false,
      'code', 'fingerprint_mismatch',
      'message', 'Client fingerprint does not match server recompute from p_rows.',
      'run_id', p_run_id
    );
  end if;

  v_emergency := coalesce((select private.member_import_emergency_stop()), true);
  v_club_authorized := coalesce((select private.member_import_club_authorized(v_club_id)), false);
  v_writes_enabled := coalesce((select private.member_import_writes_enabled()), false);
  -- Legacy global flag remains default false. A club grant is the normal path.
  -- Emergency stop blocks both paths.
  v_import_allowed := (not v_emergency) and (v_club_authorized or v_writes_enabled);

  -- -------------------------------------------------------------------------
  -- Refused calls may replay a terminal ledger row. They must not claim a new
  -- run and must not insert members. Direct RPC uses the same checks.
  -- -------------------------------------------------------------------------
  if not v_import_allowed then
    select *
    into v_prior
    from public.member_import_runs as prior
    where prior.club_id = v_club_id
      and prior.run_id = p_run_id;

    if found then
      if v_prior.payload_fingerprint <> v_server_fp then
        return jsonb_build_object(
          'ok', false,
          'code', 'fingerprint_mismatch',
          'message', 'Replay payload fingerprint does not match the original run.',
          'run_id', p_run_id,
          'idempotent_replay', false
        );
      end if;

      if v_prior.status = 'pending' then
        -- Stale pending recovery even while gated (ledger hygiene only).
        if v_prior.created_at < (v_now - v_pending_stale_interval) then
          v_result := jsonb_build_object(
            'ok', false,
            'code', 'stale_pending',
            'run_id', p_run_id,
            'idempotent_replay', false,
            'imported_count', 0,
            'message', 'Import run pending claim expired; mint a new run_id to retry after enablement.',
            'rows', '[]'::jsonb
          );
          update public.member_import_runs as r
          set
            status = 'failed',
            result = v_result,
            completed_at = v_now
          where r.id = v_prior.id
            and r.club_id = v_club_id
            and r.status = 'pending';
          get diagnostics v_stale_updated = row_count;
          if v_stale_updated > 0 then
            return v_result;
          end if;
          -- Race: another session finished the claim; reload.
          select * into v_prior
          from public.member_import_runs as prior
          where prior.club_id = v_club_id and prior.run_id = p_run_id;
          if found and v_prior.status in ('completed', 'failed') then
            return private.member_import_client_result(v_prior.result)
              || jsonb_build_object('idempotent_replay', true);
          end if;
        end if;

        return jsonb_build_object(
          'ok', false,
          'code', 'in_progress',
          'message', 'This import run is already in progress.',
          'run_id', p_run_id,
          'idempotent_replay', false
        );
      end if;

      -- completed | failed → original committed/failed result (no member writes).
      return private.member_import_client_result(v_prior.result)
        || jsonb_build_object('idempotent_replay', true);
    end if;

    if v_emergency then
      return jsonb_build_object(
        'ok', false,
        'code', 'database_emergency_stop',
        'message', 'Member import is stopped. No members were inserted.',
        'run_id', p_run_id,
        'imported_count', 0
      );
    end if;

    return jsonb_build_object(
      'ok', false,
      'code', 'club_not_authorized',
      'message', 'This club is not authorized for member import. No members were inserted.',
      'run_id', p_run_id,
      'imported_count', 0
    );
  end if;

  v_profile_id := (select private.current_profile_id());

  -- -------------------------------------------------------------------------
  -- Claim-first: insert pending under unique (club_id, run_id).
  -- No select-then-insert race — concurrent retries hit ON CONFLICT.
  -- -------------------------------------------------------------------------
  insert into public.member_import_runs as r (
    club_id,
    run_id,
    payload_fingerprint,
    status,
    result,
    created_by_profile_id,
    created_at
  )
  values (
    v_club_id,
    p_run_id,
    v_server_fp,
    'pending',
    '{}'::jsonb,
    v_profile_id,
    v_now
  )
  on conflict on constraint member_import_runs_club_run_unique do nothing
  returning r.id into v_claim_id;

  if v_claim_id is null then
    select *
    into v_prior
    from public.member_import_runs as prior
    where prior.club_id = v_club_id
      and prior.run_id = p_run_id;

    if not found then
      -- Extremely unlikely race; fail closed.
      return jsonb_build_object(
        'ok', false,
        'code', 'claim_race',
        'message', 'Could not claim or load import run; retry.'
      );
    end if;

    -- Reject replay when fingerprint does not match the claimed run.
    if v_prior.payload_fingerprint <> v_server_fp then
      return jsonb_build_object(
        'ok', false,
        'code', 'fingerprint_mismatch',
        'message', 'Replay payload fingerprint does not match the original run.',
        'run_id', p_run_id,
        'idempotent_replay', false
      );
    end if;

    if v_prior.status = 'pending' then
      if v_prior.created_at < (v_now - v_pending_stale_interval) then
        v_result := jsonb_build_object(
          'ok', false,
          'code', 'stale_pending',
          'run_id', p_run_id,
          'idempotent_replay', false,
          'imported_count', 0,
          'message', 'Import run pending claim expired; mint a new run_id to retry.',
          'rows', '[]'::jsonb
        );
        update public.member_import_runs as r
        set
          status = 'failed',
          result = v_result,
          completed_at = v_now
        where r.id = v_prior.id
          and r.club_id = v_club_id
          and r.status = 'pending';
        get diagnostics v_stale_updated = row_count;
        if v_stale_updated > 0 then
          return v_result;
        end if;
        select * into v_prior
        from public.member_import_runs as prior
        where prior.club_id = v_club_id and prior.run_id = p_run_id;
        if found and v_prior.status in ('completed', 'failed') then
          return private.member_import_client_result(v_prior.result)
            || jsonb_build_object('idempotent_replay', true);
        end if;
      end if;

      return jsonb_build_object(
        'ok', false,
        'code', 'in_progress',
        'message', 'This import run is already in progress.',
        'run_id', p_run_id,
        'idempotent_replay', false
      );
    end if;

    -- completed | failed → return stored outcome (idempotent).
    return private.member_import_client_result(v_prior.result)
      || jsonb_build_object('idempotent_replay', true);
  end if;

  -- -------------------------------------------------------------------------
  -- Atomic inserts: ANY failure rolls back member rows (inner savepoint)
  -- and marks the ledger failed. No per-row keep-success EXCEPTION pattern.
  -- -------------------------------------------------------------------------
  begin
    for v_elem in
      select value from jsonb_array_elements(p_rows)
    loop
      v_row_number := nullif(v_elem->>'row_number', '')::integer;
      v_first_name := nullif(btrim(coalesce(v_elem->>'first_name', '')), '');
      v_last_name := nullif(btrim(coalesce(v_elem->>'last_name', '')), '');
      -- Email: lower()+trim; insert only when non-null. Never strip to bypass
      -- members_email_key — disposition happens in app before RPC.
      -- lower() matches fingerprint recompute and case-sensitive unique index.
      v_email := lower(nullif(btrim(coalesce(v_elem->>'email', '')), ''));
      v_family_contact_email := lower(nullif(
        btrim(coalesce(v_elem->>'family_contact_email', '')),
        ''
      ));
      v_phone := nullif(btrim(coalesce(v_elem->>'phone', '')), '');
      v_external_code := nullif(btrim(coalesce(v_elem->>'external_code', '')), '');
      v_oib := nullif(btrim(coalesce(v_elem->>'oib', '')), '');
      v_gender := nullif(btrim(coalesce(v_elem->>'gender', '')), '');
      v_address := nullif(btrim(coalesce(v_elem->>'address', '')), '');

      if v_elem ? 'date_of_birth'
         and nullif(btrim(coalesce(v_elem->>'date_of_birth', '')), '') is not null then
        v_dob := (v_elem->>'date_of_birth')::date;
      else
        v_dob := null;
      end if;

      if v_first_name is null or v_last_name is null then
        raise exception
          using errcode = 'P0001',
                message = format(
                  'first_name and last_name are required (row_number=%s).',
                  v_row_number
                );
      end if;

      -- members_email_key is case-sensitive text. We store lower(email), so
      -- reject existing mixed-case addresses that would otherwise slip past
      -- the unique index (e.g. stored "Ana@x" vs insert "ana@x").
      if v_email is not null
         and exists (
           select 1
           from public.members as existing
           where existing.email is not null
             and lower(existing.email) = v_email
         ) then
        raise exception
          using errcode = '23505',
                message = format(
                  'members.email already exists ignoring case (row_number=%s).',
                  v_row_number
                );
      end if;

      -- INSERT only — never UPDATE existing members (no auto-merge).
      -- family_contact_email: requires Agent 1 column migration (prerequisite).
      -- Preserved as provided (lowercased); never silently dropped.
      insert into public.members (
        club_id,
        first_name,
        last_name,
        email,
        family_contact_email,
        phone,
        date_of_birth,
        external_code,
        oib,
        gender,
        address,
        active,
        created_at
      )
      values (
        v_club_id,
        v_first_name,
        v_last_name,
        v_email,
        v_family_contact_email,
        v_phone,
        v_dob,
        v_external_code,
        v_oib,
        v_gender,
        v_address,
        true,
        v_now
      )
      returning id into v_member_id;

      v_results := v_results || jsonb_build_array(
        jsonb_build_object(
          'row_number', v_row_number,
          'status', 'imported',
          'member_id', v_member_id,
          'error_code', null,
          'message', null
        )
      );
    end loop;

    v_result := jsonb_build_object(
      'ok', true,
      'code', 'completed',
      'run_id', p_run_id,
      'idempotent_replay', false,
      'club_id_present', true,
      'imported_count', jsonb_array_length(v_results),
      'rows', v_results
    );

    update public.member_import_runs as r
    set
      status = 'completed',
      result = v_result,
      completed_at = v_now
    where r.id = v_claim_id
      and r.club_id = v_club_id
      and r.status = 'pending';

    if not found then
      raise exception
        using errcode = 'P0001',
              message = 'Import run claim was lost before completion.';
    end if;

    return v_result;

  exception
    when others then
      -- Inner block rolls back all member inserts (savepoint). Ledger claim
      -- (outside this block) remains; mark failed with atomic error result.
      -- Classify internally. SQLSTATE / SQLERRM never enter the JSON or the ledger.
      v_caught_state := SQLSTATE;
      v_caught_message := SQLERRM;
      if v_caught_state = '23505' then
        v_public_code := 'unique_violation';
        v_public_message := 'A unique member identity constraint blocked this batch. No members were inserted.';
      elsif v_caught_state like '22%'
         or v_caught_state in ('23502', '23514')
         or (
           v_caught_state = 'P0001'
           and v_caught_message like 'first_name and last_name are required%'
         )
      then
        v_public_code := 'invalid_input';
        v_public_message := 'One or more rows contain an invalid value. No members were inserted.';
      else
        v_public_code := 'import_failed';
        v_public_message := 'Atomic batch failed; no members inserted.';
      end if;

      v_result := jsonb_build_object(
        'ok', false,
        'code', v_public_code,
        'run_id', p_run_id,
        'idempotent_replay', false,
        'club_id_present', true,
        'imported_count', 0,
        'message', v_public_message,
        'rows', '[]'::jsonb
      );

      update public.member_import_runs as r
      set
        status = 'failed',
        result = v_result,
        completed_at = now()
      where r.id = v_claim_id
        and r.club_id = v_club_id;

      return v_result;
  end;
exception
  when others then
    -- Safety net for failures outside the insert block (casts, claim insert).
    -- Rolls back any partial work in this function. Does not return SQLERRM.
    return jsonb_build_object(
      'ok', false,
      'code', case when SQLSTATE like '22%' then 'invalid_input' else 'import_failed' end,
      'message', case
        when SQLSTATE like '22%'
          then 'One or more rows contain an invalid value. No members were inserted.'
        else 'Atomic batch failed; no members inserted.'
      end,
      'run_id', p_run_id,
      'idempotent_replay', false,
      'imported_count', 0,
      'rows', '[]'::jsonb
    );
end;
$$;

comment on function public.import_members_batch(uuid, jsonb, text) is
  'Import 1.8: club-scoped authorization. Emergency stop overrides club grants and the legacy global flag. Max 500 rows.';

revoke all on function public.import_members_batch(uuid, jsonb, text) from public;
revoke execute on function public.import_members_batch(uuid, jsonb, text) from anon;
revoke execute on function public.import_members_batch(uuid, jsonb, text) from service_role;
grant execute on function public.import_members_batch(uuid, jsonb, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Read-only verification after COMMIT. Do not call the RPC with member rows.
-- -----------------------------------------------------------------------------
-- select emergency_stop, writes_enabled
-- from private.member_import_settings;
-- Expected after this file alone: emergency_stop true, writes_enabled false.
-- Clearing emergency_stop while writes_enabled is true restores the legacy
-- global path for every club whose profile can manage that club. Leave
-- writes_enabled false and authorize clubs through member_import_club_grants.
--
-- select count(*) from private.member_import_club_grants;
-- Expected: 0 until an owner inserts a club grant.
--
-- select p.prosecdef, p.proconfig
-- from pg_proc p
-- join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public' and p.proname = 'import_members_batch';
--
-- Rollback, run only as a separate owner action:
--   update private.member_import_club_grants
--   set enabled = false, updated_at = now(), updated_note = 'rollback'
--   where club_id = '<club uuid>';
--   update private.member_import_settings
--   set emergency_stop = true, updated_at = now(), updated_note = 'rollback stop'
--   where id;
-- Member rows already inserted are not deleted by those updates.
-- Restoring the previous function body requires the prior approved definition,
-- not this file.
