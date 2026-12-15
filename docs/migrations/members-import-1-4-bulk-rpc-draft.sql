-- =============================================================================
-- Members Import 1.4 — DRAFT ONLY — DO NOT APPLY
-- =============================================================================
-- SUPERSEDED BY: docs/migrations/members-import-1-6-bulk-rpc-draft.sql
-- Import 1.6 replaces partial-success EXCEPTION handling with atomic
-- all-or-nothing batches, claim-first ledger, fingerprint verify, and
-- fail-closed ledger RLS. Keep this file for history only — do not apply.
-- =============================================================================
-- File: docs/migrations/members-import-1-4-bulk-rpc-draft.sql
-- Status: Owner review draft. Not a checked-in supabase/migrations apply path.
-- Gate: IMPORT_PRODUCTION_WRITES_ENABLED remains false until a future milestone.
--
-- Purpose
-- -------
-- Propose an atomic, club-manager-only bulk insert for eligible import rows,
-- modeled on public.prepare_training_session_roster (security definer,
-- private.can_manage_club / private.current_profile_club_id, jsonb result,
-- search_path = '').
--
-- Also proposes public.member_import_runs for idempotent retries keyed by
-- (club_id, run_id). Application helpers live in
-- app/dashboard/members/import/_lib/idempotency.ts (pure; no DB writes yet).
--
-- Prerequisites (already in schema / prior migrations — verify before any apply)
-- -----------------------------------------------------------------------------
-- - public.members has external_code, oib, gender, address (text, nullable)
-- - Partial unique indexes:
--     idx_members_club_external_code_unique (club_id, external_code)
--     idx_members_club_oib_unique (club_id, oib)
-- - private.can_manage_club() / private.current_profile_club_id()
-- - NO global unique on members.email (members_email_key must remain absent;
--   if production still has it, surface constraint errors — never strip email)
--
-- Hard rules encoded below
-- ------------------------
-- - club_id always from private.current_profile_club_id() — ignore client club
-- - Empty external_code / oib → NULL (partial unique indexes)
-- - Inserts only (no UPDATE / merge of existing members)
-- - On unique_violation: return per-row failure; do not strip email
-- - Idempotent: same (club_id, run_id) returns prior outcome without re-insert
--
-- DO NOT APPLY TO PRODUCTION. Owner reviews and applies manually if approved.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Idempotency ledger (DRAFT)
-- -----------------------------------------------------------------------------
create table if not exists public.member_import_runs (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete cascade,
  -- Opaque ImportRunId from app (UUID v4); unique per club for retry safety.
  run_id uuid not null,
  -- Optional SHA-256 hex of eligible payload (see idempotency.ts).
  payload_fingerprint text,
  status text not null default 'completed'
    check (status in ('completed', 'failed')),
  -- Full jsonb outcome returned to the client (per-row results + counts).
  result jsonb not null default '{}'::jsonb,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint member_import_runs_club_run_unique unique (club_id, run_id)
);

create index if not exists idx_member_import_runs_club_created
  on public.member_import_runs (club_id, created_at desc);

comment on table public.member_import_runs is
  'DRAFT Import 1.4: idempotent ledger for import_members_batch. DO NOT APPLY yet.';

-- RLS posture (draft notes only — align with members when applying):
-- Prefer service_role + security definer RPC; or club-scoped policies using
-- private.current_profile_club_id() + private.can_manage_club(). Do not open
-- anon inserts.

-- -----------------------------------------------------------------------------
-- 2) Atomic batch insert RPC (DRAFT)
-- -----------------------------------------------------------------------------
-- p_run_id: opaque UUID from createImportRunId()
-- p_rows: jsonb array of objects matching ImportMemberPersistPayload fields
--         EXCEPT club_id (server-derived). Each object should include
--         row_number (int) for per-row reporting.
--
-- Example element:
-- {
--   "row_number": 2,
--   "first_name": "Ana",
--   "last_name": "Horvat",
--   "email": "ana@example.test",
--   "phone": null,
--   "date_of_birth": "2012-03-15",
--   "external_code": "M-1001",
--   "oib": "12345678903",
--   "gender": "F",
--   "address": null
-- }
--
-- Returns jsonb:
-- {
--   "ok": true|false,
--   "code": "...",
--   "run_id": "...",
--   "idempotent_replay": false,
--   "rows": [
--     { "row_number": 2, "status": "imported"|"failed"|"skipped",
--       "member_id": 123, "error_code": null, "message": null }
--   ]
-- }

create or replace function public.import_members_batch(
  p_run_id uuid,
  p_rows jsonb,
  p_payload_fingerprint text default null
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
  v_now timestamptz := now();
  v_elem jsonb;
  v_row_number integer;
  v_first_name text;
  v_last_name text;
  v_email text;
  v_phone text;
  v_dob date;
  v_external_code text;
  v_oib text;
  v_gender text;
  v_address text;
  v_member_id bigint;
  v_results jsonb := '[]'::jsonb;
  v_ok boolean := true;
  v_result jsonb;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'Authentication required.'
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

  -- Idempotent replay: same club + run_id returns the stored outcome.
  select *
  into v_prior
  from public.member_import_runs as r
  where r.club_id = v_club_id
    and r.run_id = p_run_id;

  if found then
    return coalesce(v_prior.result, '{}'::jsonb)
      || jsonb_build_object('idempotent_replay', true);
  end if;

  v_profile_id := (select private.current_profile_id());

  for v_elem in
    select value from jsonb_array_elements(p_rows)
  loop
    begin
      v_row_number := nullif(v_elem->>'row_number', '')::integer;
      v_first_name := nullif(btrim(coalesce(v_elem->>'first_name', '')), '');
      v_last_name := nullif(btrim(coalesce(v_elem->>'last_name', '')), '');
      v_email := nullif(btrim(coalesce(v_elem->>'email', '')), '');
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
        v_ok := false;
        v_results := v_results || jsonb_build_array(
          jsonb_build_object(
            'row_number', v_row_number,
            'status', 'failed',
            'member_id', null,
            'error_code', 'missing_name',
            'message', 'first_name and last_name are required.'
          )
        );
        continue;
      end if;

      -- INSERT only — never UPDATE existing members (no auto-merge).
      insert into public.members (
        club_id,
        first_name,
        last_name,
        email,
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
    exception
      when unique_violation then
        -- Surface constraint (oib / external_code / email if present).
        -- Never strip email to succeed.
        v_ok := false;
        v_results := v_results || jsonb_build_array(
          jsonb_build_object(
            'row_number', v_row_number,
            'status', 'failed',
            'member_id', null,
            'error_code', 'unique_violation',
            'message', 'Unique constraint violated (identity or email).'
          )
        );
      when others then
        v_ok := false;
        v_results := v_results || jsonb_build_array(
          jsonb_build_object(
            'row_number', v_row_number,
            'status', 'failed',
            'member_id', null,
            'error_code', SQLSTATE,
            'message', 'Row insert failed.'
          )
        );
    end;
  end loop;

  v_result := jsonb_build_object(
    'ok', v_ok,
    'code', case when v_ok then 'completed' else 'completed_with_errors' end,
    'run_id', p_run_id,
    'idempotent_replay', false,
    'club_id_present', true,
    'rows', v_results
  );

  insert into public.member_import_runs (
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
    p_payload_fingerprint,
    case when v_ok then 'completed' else 'failed' end,
    v_result,
    v_profile_id,
    v_now
  );

  return v_result;
end;
$$;

revoke all on function public.import_members_batch(uuid, jsonb, text) from public;
grant execute on function public.import_members_batch(uuid, jsonb, text) to authenticated;
grant execute on function public.import_members_batch(uuid, jsonb, text) to service_role;

-- =============================================================================
-- END DRAFT — DO NOT APPLY
-- =============================================================================
