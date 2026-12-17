-- =============================================================================
-- Members Import 1.7 — SQLERRM hardening — DO NOT APPLY AUTOMATICALLY
-- =============================================================================
-- File: docs/migrations/members-import-1-7-sqlerrm-hardening.sql
-- Status: Owner-reviewed SQL. Not under supabase/migrations/.
-- CI, merge, and Vercel do not execute this file.
-- Does not modify docs/migrations/members-import-1-6-bulk-rpc-draft.sql.
--
-- Replaces public.import_members_batch(uuid, jsonb, text) error disclosure only.
-- Signature, SECURITY DEFINER, search_path, authorisation, club resolution,
-- 500-row cap, fingerprint, write gate, claim-first ledger, and atomic inserts
-- stay as in the historical production definition.
--
-- CREATE OR REPLACE preserves existing EXECUTE grants. This file does not
-- GRANT, REVOKE, or change RLS, tables, or indexes.
--
-- New helper private.member_import_client_result(jsonb) redacts stored results
-- on read. It does not UPDATE ledger rows. Historical rows that still contain
-- raw detail stay stored until a separate owner-approved cleanup.
--
-- Apply only after the read-only ledger precondition in
-- docs/migrations/members-import-1-7-sqlerrm-hardening.md
-- =============================================================================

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

  v_writes_enabled := coalesce((select private.member_import_writes_enabled()), false);

  -- -------------------------------------------------------------------------
  -- When DB gate is disabled: allow read-only idempotent replay of terminal
  -- runs only. Never claim a new pending row; never insert members.
  -- Direct PostgREST RPC from a club manager cannot bypass this.
  -- -------------------------------------------------------------------------
  if not v_writes_enabled then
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

    return jsonb_build_object(
      'ok', false,
      'code', 'writes_disabled',
      'message', 'Database member import writes are disabled.',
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
  'Import 1.7: atomic claim-first member import. Failure JSON omits SQLERRM and SQLSTATE. DB gate fail-closed; max 500 rows.';
