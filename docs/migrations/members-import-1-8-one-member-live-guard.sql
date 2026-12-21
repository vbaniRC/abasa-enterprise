-- =============================================================================
-- Members Import 1.8 — temporary one-member production live guard
-- DO NOT APPLY to production until the owner approves this exact file.
-- =============================================================================
-- File: docs/migrations/members-import-1-8-one-member-live-guard.sql
-- Not under supabase/migrations/. CI, merge, and Vercel do not execute it.
-- Apply only after docs/migrations/members-import-1-8-club-grant-expiry.sql.
--
-- This file is one transaction. A failure rolls the whole file back.
-- It does not update members or existing ledger rows. It does not enable a
-- club grant, change emergency_stop, or set writes_enabled.
--
-- The one-member row is inserted disabled, with no expiry and no consumption.
-- Applying this file does not authorize an import.
--
-- The identity CHECK locks the row to GK AURA
-- 8d68c250-ee1d-4f72-b2f1-474078e4a177, Maja Testaura, AURA-LIVE-001,
-- date of birth 2014-06-01. The row cannot be retargeted at another person.
--
-- While the row is disabled or missing, import_members_batch keeps the
-- installed per-club path. A future general club import does not need a
-- Maja-specific exception. While the row is enabled, every new import must
-- be that one member, for that club, inside the database expiry, and the
-- authorization is consumed only after the member insert commits.
--
-- Owner enable (separate later statement, not in this file):
--   update private.member_import_one_member_guard
--   set enabled = true,
--       expires_at = clock_timestamp() + interval '19 minutes'
--   where id and enabled = false and consumed_at is null;
-- The trigger rejects a null expiry and any expiry more than 20 minutes ahead.
--
-- Revoke without a deploy:
--   update private.member_import_one_member_guard
--   set enabled = false,
--       expires_at = clock_timestamp(),
--       updated_note = 'revoked'
--   where id;
-- Disabling restores the per-club grant path immediately. Expiry and
-- emergency_stop stay independent. Do not leave the row enabled.
--
-- Remove after the controlled test:
--   1. Disable the row and confirm enabled is false.
--   2. A later migration may drop the guard table, the status function, and
--      the guard branch inside import_members_batch. Until that drop, a
--      disabled row is a no-op.
-- Re-applying this file while the row is enabled aborts and rolls back.
--
-- Recovery: this transaction rolls back on any error. A failed import does
-- not set consumed_at. A completed import sets it in the same subtransaction
-- as the member insert. Do not delete members or ledger rows to recover.
-- =============================================================================

begin;

do $pre$
begin
  if to_regprocedure('public.import_members_batch(uuid,jsonb,text)') is null then
    raise exception 'STOP: public.import_members_batch(uuid, jsonb, text) is not installed';
  end if;
  if to_regprocedure('private.member_import_assert_club_import_open(uuid)') is null then
    raise exception 'STOP: club import open assertion is not installed';
  end if;
  if (select s.writes_enabled from private.member_import_settings as s where s.id) is distinct from false then
    raise exception 'STOP: writes_enabled is not false';
  end if;
  if (select s.emergency_stop from private.member_import_settings as s where s.id) is distinct from true then
    raise exception 'STOP: emergency_stop is not true';
  end if;
  if (select count(*) from private.member_import_club_grants as g where g.enabled) <> 0 then
    raise exception 'STOP: a club grant is enabled';
  end if;
end
$pre$;

create table if not exists private.member_import_one_member_guard (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  club_id uuid not null,
  first_name text not null,
  last_name text not null,
  external_code text not null,
  date_of_birth date not null,
  expires_at timestamptz,
  consumed_at timestamptz,
  consumed_run_id uuid,
  updated_at timestamptz not null default now(),
  updated_note text,
  constraint member_import_one_member_guard_identity check (
    club_id = '8d68c250-ee1d-4f72-b2f1-474078e4a177'::uuid
    and first_name = 'Maja'
    and last_name = 'Testaura'
    and external_code = 'AURA-LIVE-001'
    and date_of_birth = date '2014-06-01'
  ),
  constraint member_import_one_member_guard_consume_pair check (
    (consumed_at is null and consumed_run_id is null)
    or (consumed_at is not null and consumed_run_id is not null)
  )
);

comment on table private.member_import_one_member_guard is
  'Temporary single-use authorization for one GK AURA test member. Disabled by default. Not a general import switch.';

alter table private.member_import_one_member_guard enable row level security;
revoke all on table private.member_import_one_member_guard from public;
revoke all on table private.member_import_one_member_guard from anon;
revoke all on table private.member_import_one_member_guard from authenticated;
revoke all on table private.member_import_one_member_guard from service_role;

insert into private.member_import_one_member_guard (
  id,
  enabled,
  club_id,
  first_name,
  last_name,
  external_code,
  date_of_birth,
  expires_at,
  consumed_at,
  consumed_run_id,
  updated_note
) values (
  true,
  false,
  '8d68c250-ee1d-4f72-b2f1-474078e4a177'::uuid,
  'Maja',
  'Testaura',
  'AURA-LIVE-001',
  date '2014-06-01',
  null,
  null,
  null,
  'installed disabled; owner must enable explicitly'
)
on conflict (id) do nothing;

create or replace function private.member_import_one_member_guard_window()
returns trigger
language plpgsql
security definer
set search_path = ''
as $guard_window$
begin
  if new.enabled and (
    new.expires_at is null
    or new.expires_at > clock_timestamp() + interval '20 minutes'
  ) then
    raise exception 'one-member authorization window must be set and at most 20 minutes'
      using errcode = 'P0011';
  end if;
  return new;
end;
$guard_window$;

drop trigger if exists member_import_one_member_guard_window
  on private.member_import_one_member_guard;
create trigger member_import_one_member_guard_window
  before insert or update on private.member_import_one_member_guard
  for each row
  execute function private.member_import_one_member_guard_window();

revoke all on function private.member_import_one_member_guard_window() from public;
revoke all on function private.member_import_one_member_guard_window() from anon;
revoke all on function private.member_import_one_member_guard_window() from authenticated;
revoke all on function private.member_import_one_member_guard_window() from service_role;

drop function if exists private.member_import_assert_one_member_open();

create or replace function private.member_import_assert_one_member_open(p_identity_checked boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $guard_assert$
declare
  v_enabled boolean;
  v_expires timestamptz;
  v_consumed timestamptz;
begin
  select g.enabled, g.expires_at, g.consumed_at
  into v_enabled, v_expires, v_consumed
  from private.member_import_one_member_guard as g
  where g.id
  for update;
  if not found or not coalesce(v_enabled, false) then
    return;
  end if;
  -- Enabled after this call already decided the row was off. The payload
  -- was not checked, so the insert cannot continue.
  if not coalesce(p_identity_checked, false) then
    raise exception 'one_member_rejected' using errcode = 'P0010';
  end if;
  if v_consumed is not null then
    raise exception 'one_member_consumed' using errcode = 'P0010';
  end if;
  if v_expires is null or clock_timestamp() >= v_expires then
    raise exception 'one_member_expired' using errcode = 'P0010';
  end if;
end;
$guard_assert$;

revoke all on function private.member_import_assert_one_member_open(boolean) from public;
revoke all on function private.member_import_assert_one_member_open(boolean) from anon;
revoke all on function private.member_import_assert_one_member_open(boolean) from authenticated;
revoke all on function private.member_import_assert_one_member_open(boolean) from service_role;

create or replace function public.member_import_one_member_guard_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $guard_status$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_enabled boolean;
  v_guard_club uuid;
  v_expires timestamptz;
  v_consumed timestamptz;
  v_consumed_run uuid;
begin
  if v_uid is null
    or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    or coalesce(
      case
        when nullif(btrim(current_setting('request.jwt.claims', true)), '') is null then null
        else (btrim(current_setting('request.jwt.claims', true))::jsonb ->> 'role')
      end,
      ''
    ) = 'service_role'
  then
    return jsonb_build_object('state', 'unavailable');
  end if;

  v_club := private.current_profile_club_id();
  select g.enabled, g.club_id, g.expires_at, g.consumed_at, g.consumed_run_id
  into v_enabled, v_guard_club, v_expires, v_consumed, v_consumed_run
  from private.member_import_one_member_guard as g
  where g.id;

  if not found or not coalesce(v_enabled, false) then
    return jsonb_build_object('state', 'inactive');
  end if;
  if v_club is distinct from v_guard_club then
    return jsonb_build_object('state', 'wrong_club');
  end if;
  if v_consumed is not null then
    return jsonb_build_object(
      'state', 'consumed',
      'consumed_run_id', v_consumed_run
    );
  end if;
  if v_expires is null or clock_timestamp() >= v_expires then
    return jsonb_build_object('state', 'expired');
  end if;
  return jsonb_build_object('state', 'active');
end;
$guard_status$;

revoke all on function public.member_import_one_member_guard_status() from public;
revoke all on function public.member_import_one_member_guard_status() from anon;
revoke all on function public.member_import_one_member_guard_status() from service_role;
grant execute on function public.member_import_one_member_guard_status() to authenticated;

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
  v_guard_found boolean := false;
  v_guard_enabled boolean := false;
  v_guard_club_id uuid;
  v_guard_first_name text;
  v_guard_last_name text;
  v_guard_external_code text;
  v_guard_dob date;
  v_guard_expires_at timestamptz;
  v_guard_consumed_at timestamptz;
  v_guard_consumed_run_id uuid;
  v_guard_block text;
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


  -- Temporary one-member authorization. A missing or disabled row does not
  -- narrow imports, so a later general club import needs no Maja exception.
  -- The row is locked for the whole call, including when it is disabled, so
  -- an enable cannot land between this read and the insert.
  select
    g.enabled,
    g.club_id,
    g.first_name,
    g.last_name,
    g.external_code,
    g.date_of_birth,
    g.expires_at,
    g.consumed_at,
    g.consumed_run_id
  into
    v_guard_enabled,
    v_guard_club_id,
    v_guard_first_name,
    v_guard_last_name,
    v_guard_external_code,
    v_guard_dob,
    v_guard_expires_at,
    v_guard_consumed_at,
    v_guard_consumed_run_id
  from private.member_import_one_member_guard as g
  where g.id
  for update;
  v_guard_found := found;
  v_guard_enabled := coalesce(v_guard_enabled, false);

  if v_guard_found and v_guard_enabled then
    v_guard_block := null;
    if v_guard_consumed_at is not null
      and v_guard_consumed_run_id is distinct from p_run_id
    then
      v_guard_block := 'one_member_consumed';
    elsif v_guard_expires_at is null
      or clock_timestamp() >= v_guard_expires_at
    then
      v_guard_block := 'one_member_expired';
    elsif v_club_id is distinct from v_guard_club_id then
      v_guard_block := 'one_member_wrong_club';
    elsif jsonb_typeof(p_rows) is distinct from 'array'
      or jsonb_array_length(p_rows) is distinct from 1
    then
      v_guard_block := 'one_member_rejected';
    else
      v_elem := p_rows -> 0;
      if btrim(coalesce(v_elem ->> 'first_name', '')) is distinct from v_guard_first_name
        or btrim(coalesce(v_elem ->> 'last_name', '')) is distinct from v_guard_last_name
        or btrim(coalesce(v_elem ->> 'external_code', '')) is distinct from v_guard_external_code
        or btrim(coalesce(v_elem ->> 'date_of_birth', '')) is distinct from to_char(v_guard_dob, 'YYYY-MM-DD')
        or nullif(btrim(coalesce(v_elem ->> 'email', '')), '') is not null
        or nullif(btrim(coalesce(v_elem ->> 'phone', '')), '') is not null
        or nullif(btrim(coalesce(v_elem ->> 'oib', '')), '') is not null
        or nullif(btrim(coalesce(v_elem ->> 'gender', '')), '') is not null
        or nullif(btrim(coalesce(v_elem ->> 'address', '')), '') is not null
        or nullif(btrim(coalesce(v_elem ->> 'family_contact_email', '')), '') is not null
      then
        v_guard_block := 'one_member_rejected';
      end if;
    end if;

    -- Same consumed run, still inside the window: fall through to the ledger
    -- replay. Expired or consumed-for-another-run never creates a claim.
    -- A terminal row for this run still replays after expiry.
    if v_guard_block is not null then
      select *
      into v_prior
      from public.member_import_runs as prior
      where prior.club_id = v_club_id
        and prior.run_id = p_run_id;

      if found then
        if v_prior.payload_fingerprint is distinct from v_server_fp then
          return jsonb_build_object(
            'ok', false,
            'code', 'fingerprint_mismatch',
            'message', 'This run id was already used with a different payload.',
            'run_id', p_run_id,
            'imported_count', 0
          );
        end if;
        if v_prior.status in ('completed', 'failed') then
          return coalesce(v_prior.result, '{}'::jsonb)
            || jsonb_build_object('idempotent_replay', true);
        end if;
      end if;

      return jsonb_build_object(
        'ok', false,
        'code', v_guard_block,
        'message', case v_guard_block
          when 'one_member_expired' then 'Member import authorization has expired. No members were inserted.'
          when 'one_member_consumed' then 'This import authorization has already been used. No members were inserted.'
          else 'This import is not authorized. No members were inserted.'
        end,
        'run_id', p_run_id,
        'imported_count', 0
      );
    end if;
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
    perform private.member_import_assert_one_member_open(v_guard_enabled);
    for v_elem in
      select value from jsonb_array_elements(p_rows)
    loop
      perform private.member_import_assert_club_import_open(v_club_id);
      perform private.member_import_assert_one_member_open(v_guard_enabled);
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

    perform private.member_import_assert_club_import_open(v_club_id);
    perform private.member_import_assert_one_member_open(v_guard_enabled);
    if v_guard_found and v_guard_enabled then
      update private.member_import_one_member_guard as g
      set
        consumed_at = clock_timestamp(),
        consumed_run_id = p_run_id,
        updated_at = clock_timestamp(),
        updated_note = 'consumed by a completed one-member import'
      where g.id
        and g.enabled
        and g.consumed_at is null
        and g.expires_at is not null
        and clock_timestamp() < g.expires_at;
      if not found then
        raise exception '%',
          case
            when exists (
              select 1
              from private.member_import_one_member_guard as g
              where g.id and g.consumed_at is not null
            ) then 'one_member_consumed'
            else 'one_member_expired'
          end
          using errcode = 'P0010';
      end if;
    end if;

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
            when 'one_member_expired' then SQLERRM
            when 'one_member_consumed' then SQLERRM
            when 'one_member_rejected' then SQLERRM
            when 'one_member_wrong_club' then SQLERRM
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
            when 'one_member_expired' then 'Member import authorization has expired. No members were inserted.'
            when 'one_member_consumed' then 'This import authorization has already been used. No members were inserted.'
            when 'one_member_rejected' then 'This import is not authorized. No members were inserted.'
            when 'one_member_wrong_club' then 'This import is not authorized. No members were inserted.'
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
  'Import 1.8: per-club grant, emergency stop, and an optional disabled-by-default one-member guard. The guard is not a permanent exception.';

revoke all on function public.import_members_batch(uuid, jsonb, text) from public;
revoke execute on function public.import_members_batch(uuid, jsonb, text) from anon;
revoke execute on function public.import_members_batch(uuid, jsonb, text) from service_role;
grant execute on function public.import_members_batch(uuid, jsonb, text) to authenticated;

do $closed$
begin
  if (select s.writes_enabled from private.member_import_settings as s where s.id) is distinct from false then
    raise exception 'STOP: writes_enabled changed';
  end if;
  if (select s.emergency_stop from private.member_import_settings as s where s.id) is distinct from true then
    raise exception 'STOP: emergency_stop changed';
  end if;
  if (select count(*) from private.member_import_club_grants as g where g.enabled) <> 0 then
    raise exception 'STOP: a club grant is enabled';
  end if;
  if (select g.enabled from private.member_import_one_member_guard as g where g.id) is distinct from false then
    raise exception 'STOP: one-member authorization is enabled';
  end if;
end
$closed$;

commit;
