-- =============================================================================
-- Members Import 1.6 — DRAFT ONLY — DO NOT APPLY
-- =============================================================================
-- File: docs/migrations/members-import-1-6-bulk-rpc-draft.sql
-- Status: Owner review draft. Not a checked-in supabase/migrations apply path.
-- Supersedes: docs/migrations/members-import-1-4-bulk-rpc-draft.sql
-- Gate: IMPORT_PRODUCTION_WRITES_ENABLED remains false until a future milestone.
--
-- Purpose
-- -------
-- Atomic, club-manager-only bulk insert for eligible import rows:
--   - ALL-OR-NOTHING batches (any row failure rolls back the entire batch)
--   - Claim-first idempotency ledger (insert pending under unique club_id+run_id)
--   - Server-side fingerprint recompute; reject replay on mismatch
--   - Cap p_rows at 500 for first release
-- Modeled on public.prepare_training_session_roster (SECURITY DEFINER,
-- private.can_manage_club / private.current_profile_club_id, search_path = '').
--
-- Application helpers:
--   app/dashboard/members/import/_lib/idempotency.ts
--   app/dashboard/members/import/_lib/persist-members.ts
-- See also: IMPORT_1_6_INTERFACE.md + members-import-1-6-rpc-notes.md
--
-- Prerequisites (verify before any owner-approved apply)
-- ------------------------------------------------------
-- 1) public.members has external_code, oib, gender, address (text, nullable)
-- 2) Partial unique indexes:
--      idx_members_club_external_code_unique (club_id, external_code)
--      idx_members_club_oib_unique (club_id, oib)
-- 3) private.can_manage_club() / private.current_profile_club_id() /
--      private.current_profile_id()
-- 4) PRODUCTION HAS members_email_key (global unique on members.email).
--      RPC inserts email only when non-null; never silently NULL email to
--      bypass the constraint. Unique violations fail the whole batch.
-- 5) family_contact_email column on public.members — SEPARATE prerequisite
--      migration (Agent 1 draft). This RPC INSERT list includes the column;
--      do not apply this RPC draft until that column exists (or temporarily
--      remove the column from the INSERT list with owner approval).
-- 6) extensions.digest (pgcrypto) available as extensions.digest — standard
--      on Supabase. Used for server fingerprint recompute.
-- 7) App write gate IMPORT_PRODUCTION_WRITES_ENABLED must stay false until
--      owner-approved enablement AFTER this SQL is applied.
--
-- Hard rules encoded below
-- ------------------------
-- - club_id always from private.current_profile_club_id() — ignore client club
-- - Empty external_code / oib → NULL (partial unique indexes)
-- - Inserts only (no UPDATE / merge of existing members)
-- - No Auth users, invitations, parents, or emails
-- - Atomic: no per-row EXCEPTION keep-success pattern
-- - Ledger: RLS enabled, ZERO policies; revoke table access from anon/authenticated
--
-- DO NOT APPLY TO PRODUCTION. Owner reviews and applies manually if approved.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Idempotency ledger (DRAFT) — claim-first
-- -----------------------------------------------------------------------------
create table if not exists public.member_import_runs (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete cascade,
  -- Opaque ImportRunId from app (UUID v4); unique per club for retry safety.
  run_id uuid not null,
  -- SHA-256 hex recomputed server-side from normalized p_rows (see NOTES).
  payload_fingerprint text not null,
  -- pending → completed | failed. Claim-first inserts pending.
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'failed')),
  -- Full jsonb outcome returned to the client (atomic batch result).
  result jsonb not null default '{}'::jsonb,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint member_import_runs_club_run_unique unique (club_id, run_id)
);

create index if not exists idx_member_import_runs_club_created
  on public.member_import_runs (club_id, created_at desc);

comment on table public.member_import_runs is
  'DRAFT Import 1.6: claim-first idempotent ledger for import_members_batch. DO NOT APPLY yet.';

-- Fail-closed ledger access: RLS on, zero policies, no direct client DML.
alter table public.member_import_runs enable row level security;
-- Intentionally no CREATE POLICY — security definer RPC only.

revoke all on table public.member_import_runs from public;
revoke all on table public.member_import_runs from anon;
revoke all on table public.member_import_runs from authenticated;
-- service_role retains access via table owner / default grants as needed for ops.

-- -----------------------------------------------------------------------------
-- 2) Atomic batch insert RPC (DRAFT)
-- -----------------------------------------------------------------------------
-- p_run_id: opaque UUID from createImportRunId()
-- p_rows: jsonb array of objects matching ImportMemberPersistPayload fields
--         EXCEPT club_id (server-derived). Each object should include
--         row_number (int) for reporting. Optional family_contact_email.
-- p_payload_fingerprint: client-computed SHA-256 hex; MUST match server recompute.
--
-- Example element:
-- {
--   "row_number": 2,
--   "first_name": "Ana",
--   "last_name": "Horvat",
--   "email": "ana@example.test",
--   "family_contact_email": null,
--   "phone": null,
--   "date_of_birth": "2012-03-15",
--   "external_code": "M-1001",
--   "oib": "12345678903",
--   "gender": "F",
--   "address": null
-- }
--
-- Returns jsonb (atomic):
-- {
--   "ok": true|false,
--   "code": "completed"|"failed"|...,
--   "run_id": "...",
--   "idempotent_replay": false,
--   "imported_count": N,
--   "rows": [
--     { "row_number": 2, "status": "imported", "member_id": 123,
--       "error_code": null, "message": null }
--   ]
-- }
-- On failure the entire batch is rolled back; ledger status becomes 'failed'.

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
    for v_elem in
      select value from jsonb_array_elements(p_rows)
    loop
      v_row_number := nullif(v_elem->>'row_number', '')::integer;
      v_first_name := nullif(btrim(coalesce(v_elem->>'first_name', '')), '');
      v_last_name := nullif(btrim(coalesce(v_elem->>'last_name', '')), '');
      -- Email: insert only when non-null after trim. Never strip to bypass
      -- members_email_key — disposition happens in app before RPC.
      v_email := nullif(btrim(coalesce(v_elem->>'email', '')), '');
      v_family_contact_email := nullif(
        btrim(coalesce(v_elem->>'family_contact_email', '')),
        ''
      );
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

      -- INSERT only — never UPDATE existing members (no auto-merge).
      -- family_contact_email: requires Agent 1 column migration (prerequisite).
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
$$;

revoke all on function public.import_members_batch(uuid, jsonb, text) from public;
grant execute on function public.import_members_batch(uuid, jsonb, text) to authenticated;
-- service_role grant for ops/break-glass only — app live path must use the
-- authenticated user session (createMembersAuthClient), not bare service_role.
grant execute on function public.import_members_batch(uuid, jsonb, text) to service_role;

comment on function public.import_members_batch(uuid, jsonb, text) is
  'DRAFT Import 1.6: atomic claim-first member bulk import. DO NOT APPLY yet. ALL-OR-NOTHING; fingerprint verified server-side; max 500 rows.';

-- =============================================================================
-- END DRAFT — DO NOT APPLY
-- =============================================================================
