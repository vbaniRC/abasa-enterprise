-- =============================================================================
-- Members Import 1.6 — isolated SQL scenario runner (synthetic)
-- =============================================================================
-- Emits NOTICE lines: SCENARIO <n> PASS|FAIL|SKIPPED — <title>
-- Requires 00_synthetic_schema.sql + 01_import_rpc_harness.sql already applied.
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
  p_disposition text default 'member_email',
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
      'email_disposition', p_disposition,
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

-- ---------------------------------------------------------------------------
-- Scenario 1: 500-member atomic success + timing
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb := '[]'::jsonb;
  v_i int;
  v_run uuid := '10000000-0000-4000-8000-000000000001';
  v_res jsonb;
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_ms double precision;
  v_count int;
  v_fp text := 'fp-500-success';
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  delete from public.members where club_id = '11111111-1111-1111-1111-111111111111';
  delete from public.member_import_runs where club_id = '11111111-1111-1111-1111-111111111111';

  for v_i in 1..500 loop
    v_rows := v_rows || jsonb_build_array(
      pg_temp.row_obj(
        v_i,
        'Member',
        'Synth' || v_i::text,
        'member' || v_i::text || '@example.test',
        pg_temp.make_oib(v_i),
        'C-' || lpad(v_i::text, 4, '0'),
        'member_email'
      )
    );
  end loop;

  v_t0 := clock_timestamp();
  v_res := public.import_members_batch(v_run, v_rows, v_fp);
  v_t1 := clock_timestamp();
  v_ms := extract(epoch from (v_t1 - v_t0)) * 1000.0;

  select count(*) into v_count
  from public.members
  where club_id = '11111111-1111-1111-1111-111111111111';

  if coalesce((v_res->>'ok')::boolean, false)
     and v_count = 500
     and (v_res->>'code') = 'completed' then
    perform pg_temp.record(
      1,
      '500-member atomic success',
      'PASS',
      format('inserted=%s elapsed_ms=%s', v_count, round(v_ms::numeric, 3)::text),
      v_ms
    );
  else
    perform pg_temp.record(
      1,
      '500-member atomic success',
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
  v_res jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members
  where club_id = '11111111-1111-1111-1111-111111111111';

  -- Reuse OIB from scenario 1 row 1 → unique_violation mid-batch
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Ok', 'One', 'ok.one@example.test', pg_temp.make_oib(9001), 'N-9001'),
    pg_temp.row_obj(2, 'Dup', 'Oib', 'dup.oib@example.test', pg_temp.make_oib(1), 'N-9002'),
    pg_temp.row_obj(3, 'Ok', 'Three', 'ok.three@example.test', pg_temp.make_oib(9003), 'N-9003')
  );

  v_res := public.import_members_batch(v_run, v_rows, 'fp-atomic-fail');
  select count(*) into v_after from public.members
  where club_id = '11111111-1111-1111-1111-111111111111';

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
-- Scenario 6: shared family_contact_email allowed (non-unique)
-- ---------------------------------------------------------------------------
do $$
begin
  insert into public.members (
    club_id, first_name, last_name, email, family_contact_email, oib, external_code
  ) values
    (
      '11111111-1111-1111-1111-111111111111',
      'Sib', 'One', null, 'family.shared@example.test',
      pg_temp.make_oib(9101), 'FAM-1'
    ),
    (
      '11111111-1111-1111-1111-111111111111',
      'Sib', 'Two', null, 'family.shared@example.test',
      pg_temp.make_oib(9102), 'FAM-2'
    );
  perform pg_temp.record(6, 'Shared family_contact_email allowed', 'PASS',
    'two siblings same family_contact_email');
exception
  when others then
    perform pg_temp.record(6, 'Shared family_contact_email allowed', 'FAIL', SQLERRM);
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 7: cross-club same OIB allowed
-- ---------------------------------------------------------------------------
do $$
begin
  -- Unique email (global members_email_key); OIB may match club A.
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
  -- Unique email; external_code may match club A.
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
-- Scenario 9: idempotent replay same run_id (no re-insert)
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_run uuid := '10000000-0000-4000-8000-000000000009';
  v_res1 jsonb;
  v_res2 jsonb;
  v_before int;
  v_after int;
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Idem', 'One', 'idem.one@example.test', pg_temp.make_oib(9201), 'ID-1')
  );
  v_res1 := public.import_members_batch(v_run, v_rows, 'fp-idem');
  select count(*) into v_before from public.members
  where email = 'idem.one@example.test';
  v_res2 := public.import_members_batch(v_run, v_rows, 'fp-idem');
  select count(*) into v_after from public.members
  where email = 'idem.one@example.test';

  if coalesce((v_res1->>'ok')::boolean, false)
     and coalesce((v_res2->>'idempotent_replay')::boolean, false)
     and v_before = 1 and v_after = 1 then
    perform pg_temp.record(9, 'Idempotent replay same run_id', 'PASS',
      format('replay=%s', v_res2->>'idempotent_replay'));
  else
    perform pg_temp.record(9, 'Idempotent replay same run_id', 'FAIL',
      format('r1=%s r2=%s before=%s after=%s', v_res1::text, v_res2::text, v_before, v_after));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 10: fingerprint mismatch on replay rejected
-- ---------------------------------------------------------------------------
do $$
declare
  v_rows jsonb;
  v_run uuid := '10000000-0000-4000-8000-000000000010';
  v_res1 jsonb;
  v_res2 jsonb;
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Fp', 'One', 'fp.one@example.test', pg_temp.make_oib(9301), 'FP-1')
  );
  v_res1 := public.import_members_batch(v_run, v_rows, 'fp-original');
  v_res2 := public.import_members_batch(v_run, v_rows, 'fp-different');

  if coalesce((v_res1->>'ok')::boolean, false)
     and coalesce((v_res2->>'ok')::boolean, true) = false
     and (v_res2->>'code') = 'fingerprint_mismatch' then
    perform pg_temp.record(10, 'Fingerprint mismatch rejected', 'PASS', v_res2->>'code');
  else
    perform pg_temp.record(10, 'Fingerprint mismatch rejected', 'FAIL',
      format('r1=%s r2=%s', v_res1::text, v_res2::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 11: concurrent same run_id — only one claim succeeds
-- ---------------------------------------------------------------------------
do $$
declare
  v_run uuid := '10000000-0000-4000-8000-000000000011';
  v_rows jsonb;
  v_ok_count int := 0;
  v_in_progress int := 0;
  v_replay int := 0;
  v_res jsonb;
  v_i int;
  v_member_count int;
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  v_rows := jsonb_build_array(
    pg_temp.row_obj(1, 'Conc', 'One', 'conc.one@example.test', pg_temp.make_oib(9401), 'CONC-1')
  );

  -- Simulate claim race with two sequential claim attempts after pre-inserting
  -- a pending row, then a third completion path via unique conflict replay.
  insert into public.member_import_runs (
    club_id, run_id, payload_fingerprint, status, result
  ) values (
    '11111111-1111-1111-1111-111111111111',
    v_run,
    'fp-conc',
    'pending',
    '{}'::jsonb
  );

  v_res := public.import_members_batch(v_run, v_rows, 'fp-conc');
  if (v_res->>'code') = 'run_in_progress' then
    v_in_progress := 1;
  end if;

  -- Complete the pending claim manually, then replay should idempotent-return
  update public.member_import_runs
  set status = 'completed',
      result = jsonb_build_object('ok', true, 'code', 'completed', 'run_id', v_run)
  where run_id = v_run;

  v_res := public.import_members_batch(v_run, v_rows, 'fp-conc');
  if coalesce((v_res->>'idempotent_replay')::boolean, false) then
    v_replay := 1;
  end if;

  select count(*) into v_member_count
  from public.members where email = 'conc.one@example.test';

  if v_in_progress = 1 and v_replay = 1 and v_member_count = 0 then
    perform pg_temp.record(11, 'Concurrent/claim-first same run_id', 'PASS',
      'pending blocks; completed replays; no double insert');
  else
    perform pg_temp.record(11, 'Concurrent/claim-first same run_id', 'FAIL',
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
begin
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
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000012',
    v_rows,
    'fp-cap'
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
-- Scenario 13: unauthenticated rejected
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000013',
    jsonb_build_array(
      pg_temp.row_obj(1, 'U', 'Auth', 'u.auth@example.test', pg_temp.make_oib(9501), 'UA-1')
    ),
    'fp-unauth'
  );
  if (v_res->>'code') = 'unauthenticated' then
    perform pg_temp.record(13, 'Unauthenticated rejected', 'PASS', null);
  else
    perform pg_temp.record(13, 'Unauthenticated rejected', 'FAIL', v_res::text);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 14: non-manager forbidden
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'); -- coach
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000014',
    jsonb_build_array(
      pg_temp.row_obj(1, 'No', 'Mgr', 'no.mgr@example.test', pg_temp.make_oib(9601), 'NM-1')
    ),
    'fp-forbidden'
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
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'); -- club A manager
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000015',
    jsonb_build_array(
      pg_temp.row_obj(
        1, 'Srv', 'Club', 'srv.club@example.test',
        pg_temp.make_oib(9701), 'SRV-1', 'member_email', null,
        '22222222-2222-2222-2222-222222222222' -- client tries club B
      )
    ),
    'fp-club'
  );
  select club_id into v_club from public.members where email = 'srv.club@example.test';
  if coalesce((v_res->>'ok')::boolean, false)
     and v_club = '11111111-1111-1111-1111-111111111111'
     and (v_res->>'club_id') = '11111111-1111-1111-1111-111111111111' then
    perform pg_temp.record(15, 'Server-derived club_id (client ignored)', 'PASS',
      v_club::text);
  else
    perform pg_temp.record(15, 'Server-derived club_id (client ignored)', 'FAIL',
      format('club=%s res=%s', v_club, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 16: empty oib/external_code → NULL (partial unique allows multiples)
-- ---------------------------------------------------------------------------
do $$
begin
  insert into public.members (club_id, first_name, last_name, oib, external_code, email)
  values
    ('11111111-1111-1111-1111-111111111111', 'Null', 'A', null, null, 'null.a@example.test'),
    ('11111111-1111-1111-1111-111111111111', 'Null', 'B', null, null, 'null.b@example.test');
  perform pg_temp.record(16, 'Blank identity stored as NULL (no unique clash)', 'PASS', null);
exception
  when others then
    perform pg_temp.record(16, 'Blank identity stored as NULL (no unique clash)', 'FAIL', SQLERRM);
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
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.members
  where club_id = '11111111-1111-1111-1111-111111111111';

  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000017',
    jsonb_build_array(
      pg_temp.row_obj(1, 'Good', 'Name', 'good.name@example.test', pg_temp.make_oib(9801), 'GN-1'),
      jsonb_build_object(
        'row_number', 2,
        'first_name', null,
        'last_name', 'Nope',
        'email', 'bad.name@example.test',
        'email_disposition', 'member_email',
        'oib', pg_temp.make_oib(9802),
        'external_code', 'GN-2'
      )
    ),
    'fp-missing-name'
  );

  select count(*) into v_after from public.members
  where club_id = '11111111-1111-1111-1111-111111111111';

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
-- Scenario 18: ledger RLS fail-closed (zero policies)
-- ---------------------------------------------------------------------------
do $$
declare
  v_pol int;
  v_rls boolean;
begin
  select relrowsecurity into v_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'member_import_runs';

  select count(*) into v_pol
  from pg_policies
  where schemaname = 'public' and tablename = 'member_import_runs';

  if coalesce(v_rls, false) and v_pol = 0 then
    perform pg_temp.record(18, 'Ledger RLS enabled with zero policies', 'PASS',
      format('rls=%s policies=%s', v_rls, v_pol));
  else
    perform pg_temp.record(18, 'Ledger RLS enabled with zero policies', 'FAIL',
      format('rls=%s policies=%s', v_rls, v_pol));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 19: no parents table writes from RPC
-- ---------------------------------------------------------------------------
do $$
declare
  v_before int;
  v_after int;
  v_res jsonb;
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from public.parents;
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000019',
    jsonb_build_array(
      pg_temp.row_obj(1, 'No', 'Parent', 'no.parent@example.test', pg_temp.make_oib(9901), 'NP-1')
    ),
    'fp-no-parent'
  );
  select count(*) into v_after from public.parents;
  if coalesce((v_res->>'ok')::boolean, false) and v_before = v_after then
    perform pg_temp.record(19, 'No parent table side effects', 'PASS',
      format('parents=%s', v_after));
  else
    perform pg_temp.record(19, 'No parent table side effects', 'FAIL',
      format('before=%s after=%s res=%s', v_before, v_after, v_res::text));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Scenario 20: no auth.users side effects
-- ---------------------------------------------------------------------------
do $$
declare
  v_before int;
  v_after int;
  v_res jsonb;
begin
  perform pg_temp.set_actor('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1');
  select count(*) into v_before from auth.users;
  v_res := public.import_members_batch(
    '10000000-0000-4000-8000-000000000020',
    jsonb_build_array(
      pg_temp.row_obj(1, 'No', 'Auth', 'no.authuser@example.test', pg_temp.make_oib(9911), 'NA-1')
    ),
    'fp-no-auth'
  );
  select count(*) into v_after from auth.users;
  if coalesce((v_res->>'ok')::boolean, false) and v_before = v_after then
    perform pg_temp.record(20, 'No auth.users side effects', 'PASS',
      format('auth_users=%s', v_after));
  else
    perform pg_temp.record(20, 'No auth.users side effects', 'FAIL',
      format('before=%s after=%s res=%s', v_before, v_after, v_res::text));
  end if;
end
$$;

-- Scenarios 21–23 are TS-layer (gate / persist / preflight); mark as harness notes.
select pg_temp.record(
  21,
  'IMPORT_PRODUCTION_WRITES_ENABLED remains false',
  'SKIPPED',
  'Covered by TS integration suite (__integration__/import-1-6-integration.test.ts)'
);
select pg_temp.record(
  22,
  'Persist gate refuses live inserts while gated',
  'SKIPPED',
  'Covered by TS integration suite (__integration__/import-1-6-integration.test.ts)'
);
select pg_temp.record(
  23,
  'Preflight fail-closed on incomplete roster',
  'SKIPPED',
  'Covered by TS integration suite (__integration__/import-1-6-integration.test.ts)'
);

-- Summary dump
\echo --- import_1_6 scenario results ---
select scenario, status, title, detail, elapsed_ms
from public.import_1_6_ci_scenario_results
order by scenario;
