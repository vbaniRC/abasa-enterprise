-- =============================================================================
-- Members Import 1.6/1.7 — isolated SQL scenario runner (synthetic)
-- =============================================================================
-- Applies against production draft SQL (docs/migrations/…-bulk-rpc-draft.sql)
-- loaded by ci-members-import-1-6-isolated.sh. Disposable Postgres only.
-- Emits NOTICE lines: SCENARIO <n> PASS|FAIL|SKIPPED — <title>
-- =============================================================================

\set ON_ERROR_STOP on

create table if not exists public.import_1_6_ci_scenario_results (
  scenario int primary key,
  title text not null,
  status text not null check (status in ('PASS', 'FAIL', 'SKIPPED')),
  detail text,
  elapsed_ms double precision,
  recorded_at timestamptz not null default now()
);

truncate public.import_1_6_ci_scenario_results;

create or replace function pg_temp.oib_control(p_digits10 text)
returns text
language plpgsql
immutable
as $$
declare
  a int := 10;
  i int;
  c int;
begin
  if p_digits10 !~ '^\d{10}$' then
    raise exception 'bad digits';
  end if;
  for i in 1..10 loop
    a := (a + substr(p_digits10, i, 1)::int) % 10;
    if a = 0 then
      a := 10;
    end if;
    a := (a * 2) % 11;
  end loop;
  c := 11 - a;
  if c = 10 then
    c := 0;
  end if;
  return c::text;
end;
$$;

create or replace function pg_temp.make_oib(p_n int)
returns text
language sql
immutable
as $$
  select lpad(p_n::text, 10, '0') || pg_temp.oib_control(lpad(p_n::text, 10, '0'));
$$;

create or replace function pg_temp.set_actor(p_user_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);
end;
$$;

create or replace function pg_temp.set_db_writes(p_enabled boolean)
returns void
language plpgsql
as $$
begin
  update private.member_import_settings
  set writes_enabled = p_enabled,
      updated_at = now(),
      updated_note = case when p_enabled then 'ci enable' else 'ci disable' end
  where id;
  if not found then
    insert into private.member_import_settings (id, writes_enabled, updated_note)
    values (true, p_enabled, 'ci seed');
  end if;
end;
$$;

-- Fingerprint must match public.import_members_batch server recompute.
create or replace function pg_temp.compute_fp(p_club uuid, p_rows jsonb)
returns text
language plpgsql
stable
as $$
declare
  v_normalized jsonb;
  v_canonical jsonb;
begin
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
    'clubId', p_club,
    'rows', v_normalized,
    'v', 1
  );

  return encode(
    extensions.digest(convert_to(v_canonical::text, 'UTF8'), 'sha256'),
    'hex'
  );
end;
$$;

create or replace function pg_temp.record(
  p_scenario int,
  p_title text,
  p_status text,
  p_detail text default null,
  p_elapsed_ms double precision default null
)
returns void
language plpgsql
as $$
begin
  insert into public.import_1_6_ci_scenario_results(
    scenario, title, status, detail, elapsed_ms, recorded_at
  )
  values (p_scenario, p_title, p_status, p_detail, p_elapsed_ms, now())
  on conflict (scenario) do update
    set title = excluded.title,
        status = excluded.status,
        detail = excluded.detail,
        elapsed_ms = excluded.elapsed_ms,
        recorded_at = now();
  raise notice 'SCENARIO % % — %',
    p_scenario,
    p_status,
    p_title || case when p_detail is null then '' else ' | ' || p_detail end;
end;
$$;

create or replace function pg_temp.row_obj(
  p_row int,
  p_first text,
  p_last text,
  p_email text default null,
  p_oib text default null,
  p_code text default null,
  p_family text default null,
  p_club text default null
)
returns jsonb
language sql
immutable
as $$
  select jsonb_strip_nulls(
    jsonb_build_object(
      'row_number', p_row,
      'first_name', p_first,
      'last_name', p_last,
      'email', p_email,
      'family_contact_email', p_family,
      'external_code', p_code,
      'oib', p_oib,
      'date_of_birth', '2012-01-15',
      'gender', 'F',
      'address', null,
      'phone', null,
      'club_id', p_club
    )
  );
$$;

-- Default: DB gate starts fail-closed from draft seed.
select pg_temp.set_db_writes(false);

-- ---------------------------------------------------------------------------
-- Scenario 1: 500-member atomic success + timing (DB gate enabled)
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb := '[]'::jsonb;
  v_i int;
  v_run uuid := '10000000-0000-4000-8000-000000000001';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_res jsonb;
  v_fp text;
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_ms double precision;
  v_count int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  delete from public.members where club_id = v_club;
  delete from public.member_import_runs where club_id = v_club;

  for v_i in 1..500 loop
    v_rows := v_rows || jsonb_build_array(
      pg_temp.row_obj(
        v_i,
        'Member',
        'Synth' || v_i::text,
        'member' || v_i::text || '@example.test',
        pg_temp.make_oib(v_i),
        'C-' || lpad(v_i::text, 4, '0')
      )
    );
  end loop;

  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_t0 := clock_timestamp();
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  v_t1 := clock_timestamp();
  v_ms := extract(epoch from (v_t1 - v_t0)) * 1000.0;

  select count(*) into v_count
  from public.members
  where club_id = v_club;

  if coalesce((v_res->>'ok')::boolean, false)
     and v_count = 500
     and (v_res->>'code') = 'completed'
     and (v_res->>'imported_count')::int = 500 then
    perform pg_temp.record(
      1,
      '500 synthetic members atomic success',
      'PASS',
      format('inserted=%s elapsed_ms=%s', v_count, round(v_ms::numeric, 3)::text),
      v_ms
    );
  else
    perform pg_temp.record(
      1,
      '500 synthetic members atomic success',
      'FAIL',
      format('res=%s count=%s elapsed_ms=%s', v_res::text, v_count, round(v_ms::numeric, 3)::text),
      v_ms
    );
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 2: atomic rollback on mid-batch unique failure
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_run uuid := '10000000-0000-4000-8000-000000000002';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_res jsonb;
  v_fp text;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members where club_id = v_club;

  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Ok', 'One', 'ok.one@example.test', pg_temp.make_oib(9001), 'N-9001'),
    pg_temp.row_obj(2, 'Dup', 'Oib', 'dup.oib@example.test', pg_temp.make_oib(1), 'N-9002'),
    pg_temp.row_obj(3, 'Ok', 'Three', 'ok.three@example.test', pg_temp.make_oib(9003), 'N-9003')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);

  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where club_id = v_club;

  if coalesce((v_res->>'ok')::boolean, true) = false
     and v_after = v_before
     and exists (
       select 1 from public.member_import_runs
       where run_id = v_run and status = 'failed'
     ) then
    perform pg_temp.record(2, 'Atomic rollback on unique failure', 'PASS',
      format('before=%s after=%s code=%s', v_before, v_after, v_res->>'code'));
  else
    perform pg_temp.record(2, 'Atomic rollback on unique failure', 'FAIL',
      format('before=%s after=%s res=%s', v_before, v_after, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 3: duplicate OIB within club (constraint)
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    insert into public.members (club_id, first_name, last_name, oib)
    values ('11111111-1111-1111-1111-111111111111', 'Dup', 'OibDirect', pg_temp.make_oib(1));
    perform pg_temp.record(3, 'Duplicate OIB within club rejected', 'FAIL', 'insert unexpectedly succeeded');
  exception
    when unique_violation then
      perform pg_temp.record(3, 'Duplicate OIB within club rejected', 'PASS', SQLERRM);
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 4: duplicate external_code within club
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    insert into public.members (club_id, first_name, last_name, external_code)
    values ('11111111-1111-1111-1111-111111111111', 'Dup', 'CodeDirect', 'C-0001');
    perform pg_temp.record(4, 'Duplicate external_code within club rejected', 'FAIL', 'insert unexpectedly succeeded');
  exception
    when unique_violation then
      perform pg_temp.record(4, 'Duplicate external_code within club rejected', 'PASS', SQLERRM);
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 5: members_email_key rejects duplicate email
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    insert into public.members (club_id, first_name, last_name, email)
    values (
      '11111111-1111-1111-1111-111111111111',
      'Dup',
      'Email',
      'member1@example.test'
    );
    perform pg_temp.record(5, 'members_email_key rejects duplicate email', 'FAIL', 'insert unexpectedly succeeded');
  exception
    when unique_violation then
      if SQLERRM ilike '%members_email_key%' or SQLERRM ilike '%email%' then
        perform pg_temp.record(5, 'members_email_key rejects duplicate email', 'PASS', SQLERRM);
      else
        perform pg_temp.record(5, 'members_email_key rejects duplicate email', 'FAIL', SQLERRM);
      end if;
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 6: shared family_contact_email via RPC (preserved, non-unique)
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_run uuid := '10000000-0000-4000-8000-000000000006';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_res jsonb;
  v_fp text;
  v_fam_count int;
  v_email_null int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');

  v_rows := jsonb_build_array(
    pg_temp.row_obj(
      1, 'Sib', 'One', null, pg_temp.make_oib(9101), 'FAM-1',
      'Family.Shared@Example.TEST'
    ),
    pg_temp.row_obj(
      2, 'Sib', 'Two', null, pg_temp.make_oib(9102), 'FAM-2',
      'Family.Shared@Example.TEST'
    )
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);

  select count(*) into v_fam_count
  from public.members
  where club_id = v_club
    and family_contact_email = 'family.shared@example.test';

  select count(*) into v_email_null
  from public.members
  where club_id = v_club
    and external_code in ('FAM-1', 'FAM-2')
    and email is null
    and family_contact_email = 'family.shared@example.test';

  if coalesce((v_res->>'ok')::boolean, false)
     and v_fam_count = 2
     and v_email_null = 2 then
    perform pg_temp.record(6, 'Shared family_contact_email preserved (lowercased)', 'PASS',
      'two siblings; email null; family lowercased');
  else
    perform pg_temp.record(6, 'Shared family_contact_email preserved (lowercased)', 'FAIL',
      format('fam=%s null_email=%s res=%s', v_fam_count, v_email_null, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 7: cross-club same OIB allowed
-- ---------------------------------------------------------------------------
do $$
begin
  insert into public.members (club_id, first_name, last_name, oib, email)
  values (
    '22222222-2222-2222-2222-222222222222',
    'Cross', 'Oib', pg_temp.make_oib(1), 'cross.oib.clubb@example.test'
  );
  perform pg_temp.record(7, 'Cross-club same OIB allowed', 'PASS', null);
exception
  when others then
    perform pg_temp.record(7, 'Cross-club same OIB allowed', 'FAIL', SQLERRM);
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 8: cross-club same external_code allowed
-- ---------------------------------------------------------------------------
do $$
begin
  insert into public.members (club_id, first_name, last_name, external_code, email)
  values (
    '22222222-2222-2222-2222-222222222222',
    'Cross', 'Code', 'C-0001', 'cross.code.clubb@example.test'
  );
  perform pg_temp.record(8, 'Cross-club same external_code allowed', 'PASS', null);
exception
  when others then
    perform pg_temp.record(8, 'Cross-club same external_code allowed', 'FAIL', SQLERRM);
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 9: repeated completed run returns original committed result
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_run uuid := '10000000-0000-4000-8000-000000000009';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_res1 jsonb;
  v_res2 jsonb;
  v_fp text;
  v_before int;
  v_after int;
  v_member_id text;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Idem', 'One', 'idem.one@example.test', pg_temp.make_oib(9201), 'ID-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res1 := public.import_members_batch(v_run, v_rows, v_fp);
  v_member_id := v_res1 #>> '{rows,0,member_id}';
  select count(*) into v_before from public.members where email = 'idem.one@example.test';
  v_res2 := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_after from public.members where email = 'idem.one@example.test';

  if coalesce((v_res1->>'ok')::boolean, false)
     and coalesce((v_res2->>'idempotent_replay')::boolean, false)
     and (v_res2->>'code') = 'completed'
     and (v_res2 #>> '{rows,0,member_id}') = v_member_id
     and v_before = 1 and v_after = 1 then
    perform pg_temp.record(9, 'Repeated completed run returns original result', 'PASS',
      format('member_id=%s', v_member_id));
  else
    perform pg_temp.record(9, 'Repeated completed run returns original result', 'FAIL',
      format('r1=%s r2=%s before=%s after=%s', v_res1::text, v_res2::text, v_before, v_after));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 10: conflicting fingerprint on replay rejected
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_rows2 jsonb;
  v_run uuid := '10000000-0000-4000-8000-000000000010';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_res1 jsonb;
  v_res2 jsonb;
  v_fp text;
  v_fp2 text;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Fp', 'One', 'fp.one@example.test', pg_temp.make_oib(9301), 'FP-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res1 := public.import_members_batch(v_run, v_rows, v_fp);

  v_rows2 := jsonb_build_array(
    pg_temp.row_obj(1, 'Fp', 'Changed', 'fp.one@example.test', pg_temp.make_oib(9301), 'FP-1')
  );
  v_fp2 := pg_temp.compute_fp(v_club, v_rows2);
  v_res2 := public.import_members_batch(v_run, v_rows2, v_fp2);

  if coalesce((v_res1->>'ok')::boolean, false)
     and coalesce((v_res2->>'ok')::boolean, true) = false
     and (v_res2->>'code') = 'fingerprint_mismatch' then
    perform pg_temp.record(10, 'Conflicting fingerprint rejected', 'PASS', v_res2->>'code');
  else
    perform pg_temp.record(10, 'Conflicting fingerprint rejected', 'FAIL',
      format('r1=%s r2=%s', v_res1::text, v_res2::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 11: concurrent / in-progress same run_id
-- ---------------------------------------------------------------------------
do $$
declare
  v_run uuid := '10000000-0000-4000-8000-000000000011';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_rows jsonb;
  v_fp text;
  v_in_progress int := 0;
  v_replay int := 0;
  v_res jsonb;
  v_member_count int;
  v_completed jsonb;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Conc', 'One', 'conc.one@example.test', pg_temp.make_oib(9401), 'CONC-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);

  insert into public.member_import_runs (
    club_id, run_id, payload_fingerprint, status, result, created_at
  ) values (
    v_club,
    v_run,
    v_fp,
    'pending',
    '{}'::jsonb,
    now()
  );

  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  if (v_res->>'code') = 'in_progress' then
    v_in_progress := 1;
  end if;

  v_completed := jsonb_build_object(
    'ok', true,
    'code', 'completed',
    'run_id', v_run,
    'imported_count', 0,
    'rows', '[]'::jsonb
  );
  update public.member_import_runs
  set status = 'completed',
      result = v_completed,
      completed_at = now()
  where run_id = v_run;

  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  if coalesce((v_res->>'idempotent_replay')::boolean, false)
     and (v_res->>'code') = 'completed' then
    v_replay := 1;
  end if;

  select count(*) into v_member_count
  from public.members where email = 'conc.one@example.test';

  if v_in_progress = 1 and v_replay = 1 and v_member_count = 0 then
    perform pg_temp.record(11, 'Concurrent/in-progress same run_id', 'PASS',
      'pending blocks; completed replays; no double insert');
  else
    perform pg_temp.record(11, 'Concurrent/in-progress same run_id', 'FAIL',
      format('in_progress=%s replay=%s members=%s res=%s',
        v_in_progress, v_replay, v_member_count, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 12: >500 rows rejected
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb := '[]'::jsonb;
  v_i int;
  v_res jsonb;
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_fp text;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  for v_i in 1..501 loop
    v_rows := v_rows || jsonb_build_array(
      pg_temp.row_obj(
        v_i, 'Cap', 'X' || v_i::text,
        'cap' || v_i::text || '@example.test',
        pg_temp.make_oib(10000 + v_i),
        'CAP-' || v_i::text
      )
    );
  end loop;
  -- Cap check happens before fingerprint; still pass a 64-hex string.
  v_fp := repeat('a', 64);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000012',
    v_rows,
    v_fp
  );
  if coalesce((v_res->>'ok')::boolean, true) = false
     and (v_res->>'code') = 'row_cap_exceeded' then
    perform pg_temp.record(12, 'Row cap >500 rejected', 'PASS', v_res->>'code');
  else
    perform pg_temp.record(12, 'Row cap >500 rejected', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 13: unauthorized / unauthenticated rejected
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_rows jsonb;
  v_fp text;
begin
  perform pg_temp.set_db_writes(true);
  perform set_config('request.jwt.claim.sub', '', true);
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'U', 'Auth', 'u.auth@example.test', pg_temp.make_oib(9501), 'UA-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000013',
    v_rows,
    v_fp
  );
  if (v_res->>'code') = 'unauthenticated' then
    perform pg_temp.record(13, 'Unauthorized/unauthenticated rejected', 'PASS', null);
  else
    perform pg_temp.record(13, 'Unauthorized/unauthenticated rejected', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 14: non-manager forbidden
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_rows jsonb;
  v_fp text;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'); -- coach
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'No', 'Mgr', 'no.mgr@example.test', pg_temp.make_oib(9601), 'NM-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000014',
    v_rows,
    v_fp
  );
  if (v_res->>'code') = 'forbidden' then
    perform pg_temp.record(14, 'Non-manager forbidden', 'PASS', null);
  else
    perform pg_temp.record(14, 'Non-manager forbidden', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 15: club_id server-derived (client club ignored)
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_club uuid;
  v_rows jsonb;
  v_fp text;
  v_server_club uuid := '11111111-1111-1111-1111-111111111111';
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'); -- club A manager
  v_rows := jsonb_build_array(
    pg_temp.row_obj(
      1, 'Srv', 'Club', 'srv.club@example.test',
      pg_temp.make_oib(9701), 'SRV-1', null,
      '22222222-2222-2222-2222-222222222222' -- client tries club B
    )
  );
  v_fp := pg_temp.compute_fp(v_server_club, v_rows);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000015',
    v_rows,
    v_fp
  );
  select club_id into v_club from public.members where email = 'srv.club@example.test';
  if coalesce((v_res->>'ok')::boolean, false)
     and v_club = v_server_club
     and coalesce((v_res->>'club_id_present')::boolean, false) then
    perform pg_temp.record(15, 'Server-derived club_id (client ignored)', 'PASS',
      v_club::text);
  else
    perform pg_temp.record(15, 'Server-derived club_id (client ignored)', 'FAIL',
      format('club=%s res=%s', v_club, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 16: email lowercased to match fingerprint / members_email_key
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_rows jsonb;
  v_fp text;
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_stored text;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(
      1, 'Case', 'Email', 'Case.Mix@Example.TEST',
      pg_temp.make_oib(9751), 'CASE-1'
    )
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000016',
    v_rows,
    v_fp
  );
  select email into v_stored from public.members where external_code = 'CASE-1';
  if coalesce((v_res->>'ok')::boolean, false)
     and v_stored = 'case.mix@example.test' then
    perform pg_temp.record(16, 'Email normalized lower on INSERT', 'PASS', v_stored);
  else
    perform pg_temp.record(16, 'Email normalized lower on INSERT', 'FAIL',
      format('stored=%s res=%s', v_stored, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 17: missing name fails entire batch (atomic)
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_before int;
  v_after int;
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_rows jsonb;
  v_fp text;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members where club_id = v_club;

  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Good', 'Name', 'good.name@example.test', pg_temp.make_oib(9801), 'GN-1'),
    jsonb_build_object(
      'row_number', 2,
      'first_name', null,
      'last_name', 'Nope',
      'email', 'bad.name@example.test',
      'oib', pg_temp.make_oib(9802),
      'external_code', 'GN-2'
    )
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);

  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000017',
    v_rows,
    v_fp
  );

  select count(*) into v_after from public.members where club_id = v_club;

  if coalesce((v_res->>'ok')::boolean, true) = false and v_after = v_before then
    perform pg_temp.record(17, 'Missing name fails entire batch', 'PASS',
      v_res->>'code');
  else
    perform pg_temp.record(17, 'Missing name fails entire batch', 'FAIL',
      format('before=%s after=%s res=%s', v_before, v_after, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 18: ledger RLS fail-closed + settings not writable by authenticated
-- ---------------------------------------------------------------------------
do $$
declare
  v_pol int;
  v_rls boolean;
  v_settings_denied boolean := false;
  v_ledger_denied boolean := false;
begin
  select relrowsecurity into v_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'member_import_runs';

  select count(*) into v_pol
  from pg_policies
  where schemaname = 'public' and tablename = 'member_import_runs';

  begin
    set local role authenticated;
    update private.member_import_settings set writes_enabled = true where id;
    reset role;
  exception
    when insufficient_privilege then
      v_settings_denied := true;
      reset role;
    when others then
      v_settings_denied := SQLERRM ilike '%permission%' or SQLERRM ilike '%denied%';
      reset role;
  end;

  begin
    set local role authenticated;
    insert into public.member_import_runs (
      club_id, run_id, payload_fingerprint, status
    ) values (
      '11111111-1111-1111-1111-111111111111',
      '10000000-0000-4000-8000-000000000018',
      repeat('b', 64),
      'pending'
    );
    reset role;
  exception
    when insufficient_privilege then
      v_ledger_denied := true;
      reset role;
    when others then
      -- RLS with zero policies typically raises insufficient_privilege or
      -- "new row violates row-level security policy"
      v_ledger_denied := true;
      reset role;
  end;

  if coalesce(v_rls, false) and v_pol = 0
     and v_settings_denied and v_ledger_denied then
    perform pg_temp.record(18, 'Ledger RLS + settings not writable by authenticated', 'PASS',
      format('rls=%s policies=%s settings_denied=%s ledger_denied=%s',
        v_rls, v_pol, v_settings_denied, v_ledger_denied));
  else
    perform pg_temp.record(18, 'Ledger RLS + settings not writable by authenticated', 'FAIL',
      format('rls=%s policies=%s settings_denied=%s ledger_denied=%s',
        v_rls, v_pol, v_settings_denied, v_ledger_denied));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 19: disabled DB gate — manager direct RPC cannot write
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_rows jsonb;
  v_fp text;
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_before int;
  v_after int;
  v_run uuid := '10000000-0000-4000-8000-000000000019';
begin
  perform pg_temp.set_db_writes(false);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members where club_id = v_club;

  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Gate', 'Off', 'gate.off@example.test', pg_temp.make_oib(9901), 'GATE-OFF')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);

  -- Simulate direct PostgREST-style call: authenticated role + manager JWT.
  set local role authenticated;
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  reset role;

  select count(*) into v_after from public.members where club_id = v_club;

  if (v_res->>'code') = 'writes_disabled'
     and v_after = v_before
     and not exists (
       select 1 from public.member_import_runs where run_id = v_run
     )
     and not exists (
       select 1 from public.members where email = 'gate.off@example.test'
     ) then
    perform pg_temp.record(19, 'Disabled DB gate blocks manager direct RPC', 'PASS',
      format('code=%s members_unchanged=%s', v_res->>'code', v_after = v_before));
  else
    perform pg_temp.record(19, 'Disabled DB gate blocks manager direct RPC', 'FAIL',
      format('before=%s after=%s res=%s', v_before, v_after, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 20: no auth.users / parents side effects + enabled synthetic import
-- ---------------------------------------------------------------------------
do $$
declare
  v_before_users int;
  v_after_users int;
  v_before_parents int;
  v_after_parents int;
  v_res jsonb;
  v_rows jsonb;
  v_fp text;
  v_club uuid := '11111111-1111-1111-1111-111111111111';
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before_users from auth.users;
  select count(*) into v_before_parents from public.parents;

  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'No', 'Side', 'no.side@example.test', pg_temp.make_oib(9911), 'NS-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000020',
    v_rows,
    v_fp
  );

  select count(*) into v_after_users from auth.users;
  select count(*) into v_after_parents from public.parents;

  if coalesce((v_res->>'ok')::boolean, false)
     and v_before_users = v_after_users
     and v_before_parents = v_after_parents then
    perform pg_temp.record(20, 'Enabled synthetic import; no Auth/parent side effects', 'PASS',
      format('users=%s parents=%s', v_after_users, v_after_parents));
  else
    perform pg_temp.record(20, 'Enabled synthetic import; no Auth/parent side effects', 'FAIL',
      format('res=%s users %s→%s parents %s→%s',
        v_res::text, v_before_users, v_after_users, v_before_parents, v_after_parents));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 21: stale pending recovery (TTL mark-failed; no member insert)
-- ---------------------------------------------------------------------------
do $$
declare
  v_run uuid := '10000000-0000-4000-8000-000000000021';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_status text;
  v_member_count int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');

  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Stale', 'Pending', 'stale.pending@example.test', pg_temp.make_oib(9921), 'STALE-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);

  insert into public.member_import_runs (
    club_id, run_id, payload_fingerprint, status, result, created_at
  ) values (
    v_club,
    v_run,
    v_fp,
    'pending',
    '{}'::jsonb,
    now() - interval '20 minutes'
  );

  v_res := public.import_members_batch(v_run, v_rows, v_fp);

  select status into v_status
  from public.member_import_runs
  where run_id = v_run and club_id = v_club;

  select count(*) into v_member_count
  from public.members where email = 'stale.pending@example.test';

  if (v_res->>'code') = 'stale_pending'
     and v_status = 'failed'
     and v_member_count = 0 then
    perform pg_temp.record(21, 'Stale pending run marked failed (no insert)', 'PASS',
      format('status=%s code=%s', v_status, v_res->>'code'));
  else
    perform pg_temp.record(21, 'Stale pending run marked failed (no insert)', 'FAIL',
      format('status=%s members=%s res=%s', v_status, v_member_count, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 22: completed replay still works while DB gate disabled
-- ---------------------------------------------------------------------------
do $$
declare
  v_run uuid := '10000000-0000-4000-8000-000000000022';
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_rows jsonb;
  v_fp text;
  v_res1 jsonb;
  v_res2 jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Replay', 'Gate', 'replay.gate@example.test', pg_temp.make_oib(9931), 'RG-1')
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res1 := public.import_members_batch(v_run, v_rows, v_fp);
  select count(*) into v_before from public.members where email = 'replay.gate@example.test';

  perform pg_temp.set_db_writes(false);
  set local role authenticated;
  v_res2 := public.import_members_batch(v_run, v_rows, v_fp);
  reset role;
  select count(*) into v_after from public.members where email = 'replay.gate@example.test';

  if coalesce((v_res1->>'ok')::boolean, false)
     and coalesce((v_res2->>'idempotent_replay')::boolean, false)
     and (v_res2->>'code') = 'completed'
     and v_before = 1 and v_after = 1 then
    perform pg_temp.record(22, 'Completed replay while DB gate disabled', 'PASS', null);
  else
    perform pg_temp.record(22, 'Completed replay while DB gate disabled', 'FAIL',
      format('r1=%s r2=%s before=%s after=%s', v_res1::text, v_res2::text, v_before, v_after));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 23: DB gate default fail-closed after reset
-- ---------------------------------------------------------------------------
do $$
declare
  v_enabled boolean;
begin
  perform pg_temp.set_db_writes(false);
  select writes_enabled into v_enabled
  from private.member_import_settings where id;
  if coalesce(v_enabled, true) = false then
    perform pg_temp.record(23, 'DB gate fail-closed default restored', 'PASS',
      'writes_enabled=false');
  else
    perform pg_temp.record(23, 'DB gate fail-closed default restored', 'FAIL',
      format('writes_enabled=%s', v_enabled));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 24: mixed-case existing email collides with lowercased import
-- ---------------------------------------------------------------------------
do $$
declare
  v_club uuid := '11111111-1111-1111-1111-111111111111';
  v_run uuid := '10000000-0000-4000-8000-000000000024';
  v_rows jsonb;
  v_fp text;
  v_res jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_db_writes(true);
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');

  -- Pre-existing mixed-case email (bypasses RPC lower path).
  insert into public.members (
    club_id, first_name, last_name, email, oib, external_code
  ) values (
    v_club, 'Pre', 'Mixed', 'Mixed.Case@Example.TEST',
    pg_temp.make_oib(9941), 'MIX-PRE'
  );

  select count(*) into v_before from public.members where club_id = v_club;

  v_rows := jsonb_build_array(
    pg_temp.row_obj(
      1, 'New', 'Lower', 'mixed.case@example.test',
      pg_temp.make_oib(9942), 'MIX-NEW'
    )
  );
  v_fp := pg_temp.compute_fp(v_club, v_rows);
  v_res := public.import_members_batch(v_run, v_rows, v_fp);

  select count(*) into v_after from public.members where club_id = v_club;

  if coalesce((v_res->>'ok')::boolean, true) = false
     and v_after = v_before
     and not exists (
       select 1 from public.members where external_code = 'MIX-NEW'
     ) then
    perform pg_temp.record(24, 'Mixed-case existing email blocks lowercased import', 'PASS',
      format('code=%s', v_res->>'code'));
  else
    perform pg_temp.record(24, 'Mixed-case existing email blocks lowercased import', 'FAIL',
      format('before=%s after=%s res=%s', v_before, v_after, v_res::text));
  end if;
end
$$;

-- Summary dump
\echo --- import_1_6 scenario results ---
select scenario, status, title, detail, elapsed_ms
from public.import_1_6_ci_scenario_results
order by scenario;
