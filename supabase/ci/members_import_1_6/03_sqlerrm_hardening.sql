-- =============================================================================
-- Members Import 1.7 — SQLERRM hardening scenarios (synthetic, disposable DB)
-- =============================================================================
-- Runs in the same psql session as 02_scenarios.sql so pg_temp helpers exist.
-- Does not touch production.
-- =============================================================================

\set ON_ERROR_STOP on

create or replace function pg_temp.diagnostics_leaked(p_res jsonb, p_secret text)
returns boolean
language plpgsql
as $$
declare
  v_text text := coalesce(p_res::text, '');
begin
  if p_res ? 'detail' or p_res ? 'error_code' then
    return true;
  end if;
  if v_text ilike '%sqlerrm%'
     or v_text ilike '%duplicate key%'
     or v_text ilike '%invalid input syntax%'
     or v_text ilike '%violates %'
     or v_text ilike '%constraint "%'
     or (p_secret is not null and p_secret <> '' and position(p_secret in v_text) > 0)
  then
    return true;
  end if;
  return false;
end;
$$;

-- ---------------------------------------------------------------------------
-- 25: unique email collision
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000125';
  v_email text := 'harden.email@example.test';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_after int;
  v_parents int;
  v_auth int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  insert into public.members (club_id, first_name, last_name, email, oib, external_code)
  values (v_club, 'Existing', 'Email', v_email, pg_temp.make_oib(88001), 'EM-OLD');
  select count(*) into v_before from public.members where club_id = v_club;
  select count(*) into v_parents from public.parents;
  select count(*) into v_auth from auth.users;

  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'New', 'Email', v_email, pg_temp.make_oib(88002), 'EM-NEW')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;

  if (v_res->>'code') = 'unique_violation'
     and coalesce((v_res->>'ok')::boolean, true) = false
     and coalesce((v_res->>'imported_count')::int, 1) = 0
     and (v_res->>'run_id') = v_run::text
     and v_after = v_before
     and not pg_temp.diagnostics_leaked(v_res, v_email)
     and (select count(*) from public.parents) = v_parents
     and (select count(*) from auth.users) = v_auth
     and exists (
       select 1 from public.member_import_runs
       where run_id = v_run
         and status = 'failed'
         and not (result ? 'detail')
         and not (result ? 'error_code')
     ) then
    perform pg_temp.record(25, 'Email collision returns unique_violation without SQLERRM', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(25, 'Email collision returns unique_violation without SQLERRM', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 26: OIB collision
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000126';
  v_oib text := pg_temp.make_oib(88011);
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  insert into public.members (club_id, first_name, last_name, email, oib, external_code)
  values (v_club, 'Existing', 'Oib', 'harden.oib.old@example.test', v_oib, 'OIB-OLD');
  select count(*) into v_before from public.members where club_id = v_club;
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'New', 'Oib', 'harden.oib.new@example.test', v_oib, 'OIB-NEW')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;
  if (v_res->>'code') = 'unique_violation'
     and v_after = v_before
     and coalesce((v_res->>'imported_count')::int, 1) = 0
     and not pg_temp.diagnostics_leaked(v_res, v_oib) then
    perform pg_temp.record(26, 'OIB collision hides the value and constraint name', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(26, 'OIB collision hides the value and constraint name', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 27: external-code collision
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000127';
  v_code text := 'EXT-HARDEN';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  insert into public.members (club_id, first_name, last_name, email, oib, external_code)
  values (v_club, 'Existing', 'Code', 'harden.code.old@example.test', pg_temp.make_oib(88021), v_code);
  select count(*) into v_before from public.members where club_id = v_club;
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'New', 'Code', 'harden.code.new@example.test', pg_temp.make_oib(88022), v_code)
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;
  if (v_res->>'code') = 'unique_violation'
     and v_after = v_before
     and not pg_temp.diagnostics_leaked(v_res, v_code) then
    perform pg_temp.record(27, 'External-code collision hides the code', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(27, 'External-code collision hides the code', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 28: invalid date inside the insert block
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000128';
  v_bad text := '2012-13-40';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members where club_id = v_club;
  v_rows := jsonb_build_array(
    jsonb_build_object(
      'row_number', 1,
      'first_name', 'Bad',
      'last_name', 'Date',
      'email', 'harden.date@example.test',
      'oib', pg_temp.make_oib(88031),
      'external_code', 'DATE-1',
      'date_of_birth', v_bad
    )
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;
  if (v_res->>'code') = 'invalid_input'
     and v_after = v_before
     and coalesce((v_res->>'imported_count')::int, 1) = 0
     and not pg_temp.diagnostics_leaked(v_res, v_bad)
     and exists (
       select 1 from public.member_import_runs
       where run_id = v_run and status = 'failed' and not (result ? 'detail')
     ) then
    perform pg_temp.record(28, 'Invalid date is invalid_input and rolls back', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(28, 'Invalid date is invalid_input and rolls back', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 29: invalid row_number before the insert block
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000129';
  v_bad text := 'not-a-row';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members where club_id = v_club;
  v_rows := jsonb_build_array(
    jsonb_build_object(
      'row_number', v_bad,
      'first_name', 'Bad',
      'last_name', 'Row',
      'email', 'harden.row@example.test'
    )
  );
  -- Fingerprint helper casts row_number; build the digest the same way the
  -- server would if the cast succeeded is impossible. The RPC rejects before
  -- the cast, so the client fingerprint only needs to be 64 hex chars.
  v_fp := repeat('ab', 32);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  if (v_res->>'code') = 'invalid_input'
     and not exists (select 1 from public.member_import_runs where run_id = v_run)
     and (select count(*) from public.members where club_id = v_club) = v_before
     and not pg_temp.diagnostics_leaked(v_res, v_bad) then
    perform pg_temp.record(29, 'Invalid row_number does not raise a raw error', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(29, 'Invalid row_number does not raise a raw error', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 30: missing name
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000130';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members where club_id = v_club;
  v_rows := jsonb_build_array(
    jsonb_build_object(
      'row_number', 1,
      'first_name', null,
      'last_name', 'Missing',
      'email', 'harden.noname@example.test',
      'oib', pg_temp.make_oib(88041),
      'external_code', 'NONAME-1'
    )
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;
  if (v_res->>'code') = 'invalid_input'
     and v_after = v_before
     and coalesce((v_res->>'imported_count')::int, 1) = 0
     and not pg_temp.diagnostics_leaked(v_res, '') then
    perform pg_temp.record(30, 'Missing name fails the batch as invalid_input', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(30, 'Missing name fails the batch as invalid_input', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 31: foreign-key class error (23503) via a synthetic trigger
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000131';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  create or replace function pg_temp.fk_fault()
  returns trigger
  language plpgsql
  as $fn$
  begin
    if new.external_code = 'FK-FAULT' then
      raise exception 'insert or update on table "members" violates foreign key constraint "members_club_id_fkey"'
        using errcode = '23503';
    end if;
    return new;
  end
  $fn$;
  drop trigger if exists members_fk_fault on public.members;
  create trigger members_fk_fault
    before insert on public.members
    for each row execute function pg_temp.fk_fault();

  select count(*) into v_before from public.members where club_id = v_club;
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Foreign', 'Key', 'harden.fk@example.test', pg_temp.make_oib(88051), 'FK-FAULT')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;
  drop trigger if exists members_fk_fault on public.members;

  if (v_res->>'code') = 'import_failed'
     and v_after = v_before
     and not pg_temp.diagnostics_leaked(v_res, 'members_club_id_fkey') then
    perform pg_temp.record(31, 'Foreign-key failure omits the constraint name', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(31, 'Foreign-key failure omits the constraint name', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 32: unexpected exception, atomic rollback, failed ledger, safe replay
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000132';
  v_secret text := 'secret-token-should-not-leak';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_replay jsonb;
  v_before int;
  v_after int;
  v_stored jsonb;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  create or replace function pg_temp.boom()
  returns trigger
  language plpgsql
  as $fn$
  begin
    if new.external_code = 'BOOM-1' then
      raise exception 'synthetic_internal_fault secret-token-should-not-leak';
    end if;
    return new;
  end
  $fn$;
  drop trigger if exists members_boom on public.members;
  create trigger members_boom
    before insert on public.members
    for each row execute function pg_temp.boom();

  select count(*) into v_before from public.members where club_id = v_club;
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Should', 'Rollback', 'harden.boom1@example.test', pg_temp.make_oib(88061), 'OK-BEFORE-BOOM'),
    pg_temp.row_obj(2, 'Boom', 'Row', 'harden.boom2@example.test', pg_temp.make_oib(88062), 'BOOM-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;
  select result into v_stored from public.member_import_runs where run_id = v_run;
  v_replay := public.import_members_batch(v_run, v_rows, v_fp);
  drop trigger if exists members_boom on public.members;

  if (v_res->>'code') = 'import_failed'
     and v_after = v_before
     and not exists (select 1 from public.members where external_code = 'OK-BEFORE-BOOM')
     and coalesce((v_res->>'imported_count')::int, 1) = 0
     and not pg_temp.diagnostics_leaked(v_res, v_secret)
     and not (v_stored ? 'detail')
     and coalesce((v_replay->>'idempotent_replay')::boolean, false)
     and (v_replay->>'run_id') = v_run::text
     and not pg_temp.diagnostics_leaked(v_replay, v_secret)
     and v_after = (select count(*) from public.members where club_id = v_club) then
    perform pg_temp.record(32, 'Unexpected failure rolls back and replay stays safe', 'PASS', v_replay->>'code');
  else
    perform pg_temp.record(32, 'Unexpected failure rolls back and replay stays safe', 'FAIL', v_res::text || ' replay=' || v_replay::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 33: historical stored SQLERRM is redacted on replay and left on disk
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000133';
  v_secret text := 'legacy.person@example.test';
  v_rows jsonb;
  v_fp text;
  v_stored jsonb;
  v_res jsonb;
  v_still jsonb;
begin
  perform pg_temp.set_db_writes(false);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Legacy', 'Replay', 'harden.legacy@example.test', pg_temp.make_oib(88071), 'LEG-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_stored := jsonb_build_object(
    'ok', false,
    'code', 'failed',
    'message', 'Atomic batch failed; no members inserted.',
    'detail', 'duplicate key value violates unique constraint "members_email_key" Key (email)=(' || v_secret || ')',
    'error_code', '23505',
    'run_id', v_run,
    'imported_count', 0,
    'rows', '[]'::jsonb
  );
  insert into public.member_import_runs (
    club_id, run_id, payload_fingerprint, status, result
  ) values (
    v_club, v_run, v_fp, 'failed', v_stored
  );
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select result into v_still from public.member_import_runs where run_id = v_run;

  if coalesce((v_res->>'idempotent_replay')::boolean, false)
     and not pg_temp.diagnostics_leaked(v_res, v_secret)
     and (v_res->>'run_id') = v_run::text
     and v_still ? 'detail'
     and position(v_secret in v_still::text) > 0
     and (select writes_enabled from private.member_import_settings where id) = false then
    perform pg_temp.record(33, 'Replay redacts stored SQLERRM without rewriting the row', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(33, 'Replay redacts stored SQLERRM without rewriting the row', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 34: authentication, non-manager, cross-club, write gate, no parent/auth writes
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_other uuid := '22222222-2222-2222-2222-222222222222';
  v_run uuid := '10000000-0000-4000-8000-000000000134';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_parents int;
  v_auth int;
begin
  perform pg_temp.set_db_writes(true);
  perform set_config('request.jwt.claim.sub', '', true);
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'No', 'Auth', 'harden.noauth@example.test', pg_temp.make_oib(88081), 'NOAUTH')
  );
  v_fp := repeat('cd', 32);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  if (v_res->>'code') <> 'unauthenticated' then
    perform pg_temp.record(34, 'Anonymous caller is unauthenticated', 'FAIL', v_res::text);
    return;
  end if;

  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2');
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  if (v_res->>'code') <> 'forbidden' then
    perform pg_temp.record(34, 'Anonymous caller is unauthenticated', 'FAIL', 'coach ' || v_res::text);
    return;
  end if;

  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  perform pg_temp.set_db_writes(false);
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  select count(*) into v_before from public.members;
  select count(*) into v_parents from public.parents;
  select count(*) into v_auth from auth.users;
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  if (v_res->>'code') <> 'writes_disabled'
     or (select count(*) from public.members) <> v_before then
    perform pg_temp.record(34, 'Anonymous caller is unauthenticated', 'FAIL', 'gate ' || v_res::text);
    return;
  end if;

  perform pg_temp.set_db_writes(true);
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Cross', 'Club', 'harden.cross@example.test', pg_temp.make_oib(88082), 'CROSS-1', null, v_other::text)
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000135',
    v_rows,
    v_fp
  );
  if coalesce((v_res->>'ok')::boolean, false)
     and exists (
       select 1 from public.members
       where external_code = 'CROSS-1' and club_id = v_club
     )
     and not exists (
       select 1 from public.members
       where external_code = 'CROSS-1' and club_id = v_other
     )
     and (select count(*) from public.parents) = v_parents
     and (select count(*) from auth.users) = v_auth
     and not pg_temp.diagnostics_leaked(v_res, v_other::text) then
    perform pg_temp.record(34, 'Auth, role, gate, and club isolation stay intact', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(34, 'Auth, role, and club isolation stay intact', 'FAIL', v_res::text);
  end if;
end
$$;
