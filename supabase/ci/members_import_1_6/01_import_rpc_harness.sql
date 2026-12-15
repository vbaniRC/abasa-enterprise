-- =============================================================================
-- Members Import 1.6 — CI-ONLY RPC harness (synthetic)
-- =============================================================================
-- Adapts docs/migrations/members-import-1-4-bulk-rpc-draft.sql toward the
-- Import 1.6 shared contract in IMPORT_1_6_INTERFACE.md:
--   - claim-first pending → completed|failed
--   - all-or-nothing (full rollback of member inserts on any row failure)
--   - fingerprint mismatch reject on replay
--   - p_rows cap 500
--   - ledger RLS enabled, zero policies, revoke anon/authenticated table grants
--   - family_contact_email / email_disposition awareness
--
-- NOT Agent 2's production draft. NOT for supabase/migrations. CI / local only.
-- =============================================================================

\set ON_ERROR_STOP on

create table if not exists public.member_import_runs (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.club(id) on delete cascade,
  run_id uuid not null,
  payload_fingerprint text,
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'failed')),
  result jsonb not null default '{}'::jsonb,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint member_import_runs_club_run_unique unique (club_id, run_id)
);

create index if not exists idx_member_import_runs_club_created
  on public.member_import_runs (club_id, created_at desc);

alter table public.member_import_runs enable row level security;
-- Zero policies → fail closed for direct table access as authenticated/anon.
revoke all on table public.member_import_runs from public;
revoke all on table public.member_import_runs from anon;
revoke all on table public.member_import_runs from authenticated;

-- Helper: blank → null
create or replace function private.import_blank_to_null(p text)
returns text
language sql
immutable
as $$
  select nullif(btrim(coalesce(p, '')), '');
$$;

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
  v_claim_id uuid;
  v_now timestamptz := now();
  v_elem jsonb;
  v_row_number integer;
  v_first_name text;
  v_last_name text;
  v_email text;
  v_family_contact_email text;
  v_email_disposition text;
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
  v_max_rows integer := 500;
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

  -- Idempotent replay / fingerprint check before claim.
  select *
  into v_prior
  from public.member_import_runs as r
  where r.club_id = v_club_id
    and r.run_id = p_run_id;

  if found then
    if v_prior.status = 'pending' then
      return jsonb_build_object(
        'ok', false,
        'code', 'run_in_progress',
        'message', 'Import run is already in progress.',
        'run_id', p_run_id,
        'idempotent_replay', false
      );
    end if;

    if p_payload_fingerprint is not null
       and v_prior.payload_fingerprint is not null
       and p_payload_fingerprint is distinct from v_prior.payload_fingerprint then
      return jsonb_build_object(
        'ok', false,
        'code', 'fingerprint_mismatch',
        'message', 'Payload fingerprint does not match prior run.',
        'run_id', p_run_id,
        'idempotent_replay', false
      );
    end if;

    return coalesce(v_prior.result, '{}'::jsonb)
      || jsonb_build_object('idempotent_replay', true);
  end if;

  v_profile_id := (select private.current_profile_id());

  -- Claim-first: insert pending. Concurrent duplicate → treat as race.
  begin
    insert into public.member_import_runs (
      club_id,
      run_id,
      payload_fingerprint,
      status,
      result,
      created_by_profile_id,
      created_at,
      updated_at
    )
    values (
      v_club_id,
      p_run_id,
      p_payload_fingerprint,
      'pending',
      '{}'::jsonb,
      v_profile_id,
      v_now,
      v_now
    )
    returning id into v_claim_id;
  exception
    when unique_violation then
      select *
      into v_prior
      from public.member_import_runs as r
      where r.club_id = v_club_id
        and r.run_id = p_run_id;

      if v_prior.status = 'pending' then
        return jsonb_build_object(
          'ok', false,
          'code', 'run_in_progress',
          'message', 'Import run is already in progress.',
          'run_id', p_run_id,
          'idempotent_replay', false
        );
      end if;

      if p_payload_fingerprint is not null
         and v_prior.payload_fingerprint is not null
         and p_payload_fingerprint is distinct from v_prior.payload_fingerprint then
        return jsonb_build_object(
          'ok', false,
          'code', 'fingerprint_mismatch',
          'message', 'Payload fingerprint does not match prior run.',
          'run_id', p_run_id,
          'idempotent_replay', false
        );
      end if;

      return coalesce(v_prior.result, '{}'::jsonb)
        || jsonb_build_object('idempotent_replay', true);
  end;

  -- All-or-nothing insert body. Any failure rolls back member inserts only
  -- (subtransaction), then marks the claimed run failed.
  begin
    for v_elem in
      select value from jsonb_array_elements(p_rows)
    loop
      v_row_number := nullif(v_elem->>'row_number', '')::integer;
      v_first_name := private.import_blank_to_null(v_elem->>'first_name');
      v_last_name := private.import_blank_to_null(v_elem->>'last_name');
      v_email_disposition := coalesce(
        private.import_blank_to_null(v_elem->>'email_disposition'),
        'none'
      );
      v_family_contact_email := private.import_blank_to_null(
        v_elem->>'family_contact_email'
      );
      v_phone := private.import_blank_to_null(v_elem->>'phone');
      v_external_code := private.import_blank_to_null(v_elem->>'external_code');
      v_oib := private.import_blank_to_null(v_elem->>'oib');
      v_gender := private.import_blank_to_null(v_elem->>'gender');
      v_address := private.import_blank_to_null(v_elem->>'address');

      -- Never silently NULL email to bypass members_email_key.
      -- Disposition controls assignment; explicit null only when not member_email.
      if v_email_disposition = 'member_email' then
        v_email := private.import_blank_to_null(v_elem->>'email');
      elsif v_email_disposition = 'family_contact' then
        v_email := null;
        if v_family_contact_email is null then
          v_family_contact_email := private.import_blank_to_null(v_elem->>'email');
        end if;
      else
        v_email := private.import_blank_to_null(v_elem->>'email');
      end if;

      if v_elem ? 'date_of_birth'
         and private.import_blank_to_null(v_elem->>'date_of_birth') is not null then
        v_dob := (v_elem->>'date_of_birth')::date;
      else
        v_dob := null;
      end if;

      -- Ignore any client-supplied club_id; always use server club.
      if v_first_name is null or v_last_name is null then
        raise exception 'missing_name'
          using errcode = 'P0001',
                hint = coalesce(v_row_number::text, '');
      end if;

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
      'club_id', v_club_id,
      'rows', v_results
    );

    update public.member_import_runs
    set status = 'completed',
        result = v_result,
        updated_at = now()
    where id = v_claim_id;

    return v_result;
  exception
    when others then
      v_result := jsonb_build_object(
        'ok', false,
        'code', 'failed',
        'run_id', p_run_id,
        'idempotent_replay', false,
        'club_id', v_club_id,
        'error_code', SQLSTATE,
        'message', SQLERRM,
        'rows', '[]'::jsonb
      );

      update public.member_import_runs
      set status = 'failed',
          result = v_result,
          updated_at = now()
      where id = v_claim_id;

      return v_result;
  end;
end;
$$;

revoke all on function public.import_members_batch(uuid, jsonb, text) from public;
grant execute on function public.import_members_batch(uuid, jsonb, text) to authenticated;
-- service_role may not exist outside Supabase; ignore if missing.
do $$
begin
  grant execute on function public.import_members_batch(uuid, jsonb, text) to service_role;
exception
  when undefined_object then
    null;
end
$$;
