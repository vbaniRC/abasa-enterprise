-- =============================================================================
-- Members Import 1.8 — per-club grant expiry
-- DO NOT APPLY to production until the owner approves this exact file.
-- =============================================================================
-- File: docs/migrations/members-import-1-8-club-grant-expiry.sql
-- Not under supabase/migrations/. CI, merge, and Vercel do not execute it.
-- Apply only after docs/migrations/members-import-1-8-club-authorization.sql.
--
-- This file is one transaction. A failure rolls the whole file back.
-- It adds expires_at. It does not update members, the import ledger, or the
-- settings row. It does not insert a grant and does not set a grant enabled.
--
-- Authorization for a new import requires every condition:
--   emergency_stop is false
--   the session can manage the club
--   the club comes from private.current_profile_club_id()
--   a grant row exists for that club
--   enabled is true
--   expires_at is not null
--   clock_timestamp() is strictly before expires_at
--   the legacy global flag is false
-- A null or expired grant does not authorize. There is no grace interval.
-- The database does not move expires_at forward. A longer window requires a
-- new owner UPDATE, and a value more than 30 minutes ahead is rejected.
-- Client JSON cannot set the expiry. service_role remains rejected.
--
-- In-flight policy: the gate is evaluated with clock_timestamp() before the
-- ledger claim, again after the claim, and again before every member insert.
-- now() is not used for expiry, because it stays at the transaction start.
-- A transaction that has already passed the wall clock cannot insert members.
-- If the grant expires after the claim and before an insert, that claim is
-- marked failed and every member insert in the batch rolls back.
-- Completed and failed ledger rows still replay without inserting members.
--
-- Preconditions, and this file stops when any is false:
--   the 1.8 grant table, emergency_stop column, and import function exist
--   the legacy global flag is false
--   emergency_stop is true
--   no grant row is enabled
-- =============================================================================

begin;

do $precondition$
begin
  if to_regclass('private.member_import_club_grants') is null then
    raise exception 'STOP: private.member_import_club_grants is not installed';
  end if;
  if to_regclass('private.member_import_auth_audit') is null then
    raise exception 'STOP: private.member_import_auth_audit is not installed';
  end if;
  if to_regprocedure('public.import_members_batch(uuid,jsonb,text)') is null then
    raise exception 'STOP: public.import_members_batch(uuid, jsonb, text) is not installed';
  end if;
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'private'
      and table_name = 'member_import_settings'
      and column_name = 'emergency_stop'
  ) then
    raise exception 'STOP: private.member_import_settings.emergency_stop is not installed';
  end if;
  if (select s.writes_enabled from private.member_import_settings as s where s.id) is distinct from false then
    raise exception 'STOP: legacy global flag is not false';
  end if;
  if (select s.emergency_stop from private.member_import_settings as s where s.id) is distinct from true then
    raise exception 'STOP: emergency_stop is not true';
  end if;
  if (select count(*) from private.member_import_club_grants as g where g.enabled) <> 0 then
    raise exception 'STOP: an enabled club grant already exists';
  end if;
end
$precondition$;

alter table private.member_import_club_grants
  add column if not exists expires_at timestamptz;

comment on column private.member_import_club_grants.expires_at is
  'Import 1.8: wall-clock end of one club grant. Null does not authorize. The import reads clock_timestamp().';

alter table private.member_import_auth_audit
  add column if not exists expires_at timestamptz;

comment on column private.member_import_auth_audit.expires_at is
  'Import 1.8: grant expiry recorded with a club-grant audit row. Older rows stay null.';

create or replace function private.member_import_club_grant_state(p_club_id uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1
      from private.member_import_club_grants as g
      where g.club_id = p_club_id
        and g.enabled
        and g.expires_at is not null
        and clock_timestamp() < g.expires_at
    ) then 'authorized'
    when exists (
      select 1
      from private.member_import_club_grants as g
      where g.club_id = p_club_id
        and g.enabled
        and g.expires_at is not null
        and clock_timestamp() >= g.expires_at
    ) then 'expired'
    else 'unauthorized'
  end;
$$;

create or replace function private.member_import_club_authorized(p_club_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select private.member_import_club_grant_state(p_club_id) = 'authorized';
$$;

create or replace function private.member_import_assert_club_import_open(p_club_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_emergency boolean := coalesce((select private.member_import_emergency_stop()), true);
  v_writes boolean := coalesce((select private.member_import_writes_enabled()), false);
  v_state text := private.member_import_club_grant_state(p_club_id);
  v_code text;
begin
  if v_emergency then
    v_code := 'database_emergency_stop';
  elsif v_writes then
    v_code := 'legacy_gate_blocked';
  elsif v_state = 'expired' then
    v_code := 'club_authorization_expired';
  elsif v_state is distinct from 'authorized' then
    v_code := 'club_not_authorized';
  else
    return;
  end if;
  raise exception using errcode = 'P0010', message = v_code;
end;
$$;

revoke all on function private.member_import_club_grant_state(uuid) from public;
revoke all on function private.member_import_club_grant_state(uuid) from anon;
revoke all on function private.member_import_club_grant_state(uuid) from authenticated;
revoke all on function private.member_import_club_grant_state(uuid) from service_role;
revoke all on function private.member_import_club_authorized(uuid) from public;
revoke all on function private.member_import_club_authorized(uuid) from anon;
revoke all on function private.member_import_club_authorized(uuid) from authenticated;
revoke all on function private.member_import_club_authorized(uuid) from service_role;
revoke all on function private.member_import_assert_club_import_open(uuid) from public;
revoke all on function private.member_import_assert_club_import_open(uuid) from anon;
revoke all on function private.member_import_assert_club_import_open(uuid) from authenticated;
revoke all on function private.member_import_assert_club_import_open(uuid) from service_role;

comment on function private.member_import_club_grant_state(uuid) is
  'Import 1.8: authorized only while enabled and clock_timestamp() is strictly before expires_at.';

comment on function private.member_import_club_authorized(uuid) is
  'Import 1.8: true only for a grant that has not reached expires_at. Null expiry is false.';

create or replace function private.member_import_grant_expiry_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.expires_at is not null
     and new.expires_at > clock_timestamp() + interval '30 minutes' then
    raise exception 'STOP: club import grant expiry cannot be more than 30 minutes ahead'
      using errcode = 'P0011';
  end if;
  return new;
end;
$$;

revoke all on function private.member_import_grant_expiry_guard() from public;
revoke all on function private.member_import_grant_expiry_guard() from anon;
revoke all on function private.member_import_grant_expiry_guard() from authenticated;
revoke all on function private.member_import_grant_expiry_guard() from service_role;

drop trigger if exists member_import_club_grants_expiry_guard on private.member_import_club_grants;
create trigger member_import_club_grants_expiry_guard
  before insert or update on private.member_import_club_grants
  for each row
  execute function private.member_import_grant_expiry_guard();

create or replace function private.member_import_audit_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.member_import_auth_audit (event_type, club_id, enabled, note, expires_at)
  values ('club_grant', new.club_id, new.enabled, new.updated_note, new.expires_at);
  return new;
end;
$$;

revoke all on function private.member_import_audit_grant() from public;
revoke all on function private.member_import_audit_grant() from anon;
revoke all on function private.member_import_audit_grant() from authenticated;
revoke all on function private.member_import_audit_grant() from service_role;

-- Installed 1.8 function, with the grant-expiry gate. Fingerprint, claim,
-- insert, email check, and the inner failed result stay as installed.
-- The legacy global flag no longer authorizes an import.

CREATE OR REPLACE FUNCTION public.import_members_batch(p_run_id uuid, p_rows jsonb, p_payload_fingerprint text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_grant_state text := 'unauthorized';
  v_import_allowed boolean := false;
  v_stale_updated integer;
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
  v_writes_enabled := coalesce((select private.member_import_writes_enabled()), false);
  v_grant_state := private.member_import_club_grant_state(v_club_id);
  -- Emergency stop overrides every grant. Expiry uses clock_timestamp().
  -- Null, missing, disabled, and expired grants stay closed.
  -- The legacy global flag is not an authorization path.
  v_import_allowed := (not v_emergency)
    and (not v_writes_enabled)
    and v_grant_state = 'authorized';

  -- -------------------------------------------------------------------------
  -- When import is not allowed: read-only idempotent replay of terminal
  -- runs only. Never claim a new pending row; never insert members.
  -- Direct PostgREST RPC uses the same checks.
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
            return coalesce(v_prior.result, '{}'::jsonb)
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
      return coalesce(v_prior.result, '{}'::jsonb)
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

    if v_writes_enabled then
      return jsonb_build_object(
        'ok', false,
        'code', 'legacy_gate_blocked',
        'message', 'The legacy global import flag cannot authorize a club import. No members were inserted.',
        'run_id', p_run_id,
        'imported_count', 0
      );
    end if;

    if v_grant_state = 'expired' then
      return jsonb_build_object(
        'ok', false,
        'code', 'club_authorization_expired',
        'message', 'Member import authorization has expired. No members were inserted.',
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
          return coalesce(v_prior.result, '{}'::jsonb)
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
    return coalesce(v_prior.result, '{}'::jsonb)
      || jsonb_build_object('idempotent_replay', true);
  end if;

  -- -------------------------------------------------------------------------
  -- Atomic inserts: ANY failure rolls back member rows (inner savepoint)
  -- and marks the ledger failed. No per-row keep-success EXCEPTION pattern.
  -- -------------------------------------------------------------------------
  begin
    -- Re-check wall-clock expiry after the claim and before every insert.
    -- clock_timestamp() moves during this transaction; now() does not.
    perform private.member_import_assert_club_import_open(v_club_id);
    for v_elem in
      select value from jsonb_array_elements(p_rows)
    loop
      perform private.member_import_assert_club_import_open(v_club_id);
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
        raise exception 'missing_name'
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
        raise exception 'email_case_collision'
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
      raise exception 'claim_lost'
        using errcode = 'P0001',
              message = 'Import run claim was lost before completion.';
    end if;

    return v_result;

  exception
    when others then
      -- Inner block rolls back all member inserts (savepoint). Ledger claim
      -- (outside this block) remains; mark failed with atomic error result.
      if SQLSTATE = 'P0010' then
        v_result := jsonb_build_object(
          'ok', false,
          'code', case SQLERRM
            when 'database_emergency_stop' then SQLERRM
            when 'club_authorization_expired' then SQLERRM
            when 'legacy_gate_blocked' then SQLERRM
            when 'club_not_authorized' then SQLERRM
            else 'club_not_authorized'
          end,
          'run_id', p_run_id,
          'idempotent_replay', false,
          'club_id_present', true,
          'imported_count', 0,
          'message', case SQLERRM
            when 'database_emergency_stop' then 'Member import is stopped. No members were inserted.'
            when 'club_authorization_expired' then 'Member import authorization has expired. No members were inserted.'
            when 'legacy_gate_blocked' then 'The legacy global import flag cannot authorize a club import. No members were inserted.'
            else 'This club is not authorized for member import. No members were inserted.'
          end,
          'rows', '[]'::jsonb
        );
      else
        v_result := jsonb_build_object(
          'ok', false,
          'code', 'failed',
          'run_id', p_run_id,
          'idempotent_replay', false,
          'club_id_present', true,
          'imported_count', 0,
          'error_code', SQLSTATE,
          'message', 'Atomic batch failed; no members inserted.',
          'detail', SQLERRM,
          'rows', '[]'::jsonb
        );
      end if;

      update public.member_import_runs as r
      set
        status = 'failed',
        result = v_result,
        completed_at = now()
      where r.id = v_claim_id
        and r.club_id = v_club_id;

      return v_result;
  end;
end;
$function$;

comment on function public.import_members_batch(uuid, jsonb, text) is
  'Import 1.8: a club grant authorizes only before expires_at. Emergency stop overrides grants. The legacy global flag does not authorize. Max 500 rows.';

revoke all on function public.import_members_batch(uuid, jsonb, text) from public;
revoke execute on function public.import_members_batch(uuid, jsonb, text) from anon;
revoke execute on function public.import_members_batch(uuid, jsonb, text) from service_role;
grant execute on function public.import_members_batch(uuid, jsonb, text) to authenticated;

do $closed$
begin
  if (select s.writes_enabled from private.member_import_settings as s where s.id) is distinct from false then
    raise exception 'STOP: legacy global flag changed';
  end if;
  if (select s.emergency_stop from private.member_import_settings as s where s.id) is distinct from true then
    raise exception 'STOP: emergency_stop changed';
  end if;
  if (select count(*) from private.member_import_club_grants as g where g.enabled) <> 0 then
    raise exception 'STOP: a club grant is enabled';
  end if;
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'private'
      and table_name = 'member_import_club_grants'
      and column_name = 'expires_at'
      and is_nullable <> 'YES'
  ) then
    raise exception 'STOP: expires_at must remain nullable';
  end if;
end
$closed$;

commit;
