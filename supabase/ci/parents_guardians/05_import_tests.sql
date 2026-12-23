-- Database import RPC tests with synthetic writes.
-- Excel parsing and application authorization are not tested here.
-- Failure tests require the expected error text. Other errors fail the test.

do $$
declare
  club_a uuid := '22222222-2222-2222-2222-222222222201';
  club_b uuid := '22222222-2222-2222-2222-222222222202';
  child_a2 bigint;
  child_free bigint;
  child_b bigint;
  result jsonb;
  parent_count integer;
  link_count integer;
  stored_phone text;
  stored_name text;
  denied boolean;
  err_msg text;
  err_state text;
  before_parents integer;
  before_links integer;
  before_batches integer;
  cedo_parent_id bigint;
begin
  select id into child_a2 from public.members
  where club_id = club_a and first_name = 'Ivo' and last_name = 'Alpha';
  select id into child_free from public.members
  where club_id = club_a and first_name = 'Luka' and last_name = 'Alpha';
  select id into child_b from public.members
  where club_id = club_b and first_name = 'Maja' and last_name = 'Beta';

  if child_a2 is null or child_free is null or child_b is null then
    raise exception 'IMPORT_FAIL: synthetic members missing';
  end if;

  result := public.apply_parent_import_batch(
    club_a,
    'ci-import-valid-1',
    '11111111-1111-1111-1111-111111111104',
    jsonb_build_array(
      jsonb_build_object(
        'kind', 'create_and_link',
        'batchKey', 'croatian-parent',
        'memberId', child_a2,
        'firstName', 'Čedo',
        'lastName', 'Šimić',
        'email', 'cedo.simic@ci.abasa.test',
        'phone', '0912345678',
        'relation', 'father'
      )
    )
  );
  if coalesce(result->>'ok', '') <> 'true' or coalesce(result->>'replayed', '') <> 'false' then
    raise exception 'IMPORT_FAIL: first import was not a successful non-replay';
  end if;

  select first_name || ' ' || last_name, phone, id
  into stored_name, stored_phone, cedo_parent_id
  from public.parents
  where email = 'cedo.simic@ci.abasa.test';
  if stored_name <> 'Čedo Šimić' then
    raise exception 'IMPORT_FAIL: Croatian characters were not preserved';
  end if;
  if stored_phone <> '0912345678' then
    raise exception 'IMPORT_FAIL: leading-zero phone was not preserved';
  end if;
  if cedo_parent_id is null then
    raise exception 'IMPORT_FAIL: imported parent id missing';
  end if;

  select count(*) into link_count
  from public.members_parents
  where member_id = child_a2
    and parent_id = cedo_parent_id;
  if link_count <> 1 then
    raise exception 'IMPORT_FAIL: first import did not create exactly one relationship';
  end if;

  result := public.apply_parent_import_batch(
    club_a,
    'ci-import-intl-1',
    '11111111-1111-1111-1111-111111111104',
    jsonb_build_array(
      jsonb_build_object(
        'kind', 'create_and_link',
        'batchKey', 'intl-parent',
        'memberId', child_a2,
        'firstName', 'Ines',
        'lastName', 'Alpha',
        'email', 'ines.alpha@ci.abasa.test',
        'phone', '+385911112233',
        'relation', 'mother'
      )
    )
  );
  if coalesce(result->>'ok', '') <> 'true' or coalesce(result->>'replayed', '') <> 'false' then
    raise exception 'IMPORT_FAIL: international import was not a successful non-replay';
  end if;
  select phone into stored_phone
  from public.parents
  where email = 'ines.alpha@ci.abasa.test';
  if stored_phone <> '+385911112233' then
    raise exception 'IMPORT_FAIL: international phone prefix was not preserved';
  end if;

  -- Replay must not create a second parent or a second batch row.
  select count(*) into parent_count from public.parents where email = 'cedo.simic@ci.abasa.test';
  result := public.apply_parent_import_batch(
    club_a,
    'ci-import-valid-1',
    '11111111-1111-1111-1111-111111111104',
    jsonb_build_array(
      jsonb_build_object(
        'kind', 'create_and_link',
        'batchKey', 'croatian-parent',
        'memberId', child_a2,
        'firstName', 'Čedo',
        'lastName', 'Šimić',
        'email', 'cedo.simic@ci.abasa.test',
        'phone', '0912345678',
        'relation', 'father'
      )
    )
  );
  if coalesce(result->>'ok', '') <> 'true' or coalesce(result->>'replayed', '') <> 'true' then
    raise exception 'IMPORT_FAIL: idempotency replay was not reported';
  end if;
  if (select count(*) from public.parents where email = 'cedo.simic@ci.abasa.test') <> parent_count then
    raise exception 'IMPORT_FAIL: idempotency replay created another parent';
  end if;
  if (select count(*) from public.parent_import_batches where club_id = club_a and idempotency_key = 'ci-import-valid-1') <> 1 then
    raise exception 'IMPORT_FAIL: idempotency replay created another batch';
  end if;
  if (
    select count(*)
    from public.members_parents
    where member_id = child_a2
      and parent_id = cedo_parent_id
  ) <> 1 then
    raise exception 'IMPORT_FAIL: idempotency replay changed the relationship count';
  end if;

  -- Duplicate link of the same parent and child must succeed without a second row.
  result := public.apply_parent_import_batch(
    club_a,
    'ci-import-dup-link-1',
    '11111111-1111-1111-1111-111111111104',
    jsonb_build_array(
      jsonb_build_object(
        'kind', 'link',
        'memberId', child_a2,
        'parentId', cedo_parent_id,
        'relation', 'father'
      )
    )
  );
  if coalesce(result->>'ok', '') <> 'true' or coalesce(result->>'replayed', '') <> 'false' then
    raise exception 'IMPORT_FAIL: duplicate import link was not a successful non-replay';
  end if;
  select count(*) into link_count
  from public.members_parents
  where member_id = child_a2
    and parent_id = cedo_parent_id;
  if link_count <> 1 then
    raise exception 'IMPORT_FAIL: duplicate import link created a second relationship';
  end if;

  select count(*) into before_parents from public.parents;
  select count(*) into before_links from public.members_parents;
  select count(*) into before_batches from public.parent_import_batches;

  denied := false;
  err_msg := null;
  err_state := null;
  begin
    perform public.apply_parent_import_batch(
      club_a,
      'ci-import-fail-1',
      '11111111-1111-1111-1111-111111111104',
      jsonb_build_array(
        jsonb_build_object(
          'kind', 'create_and_link',
          'batchKey', 'partial-parent',
          'memberId', child_free,
          'firstName', 'Partial',
          'lastName', 'Fail',
          'email', 'partial.fail@ci.abasa.test',
          'phone', '0980000000',
          'relation', 'other'
        ),
        jsonb_build_object(
          'kind', 'link',
          'memberId', child_b,
          'parentId', cedo_parent_id,
          'relation', 'other'
        )
      )
    );
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'IMPORT_FAIL: deliberate cross-club import failure did not raise';
  end if;
  if err_msg is distinct from 'cross-club parent import rejected' or err_state is distinct from '23514' then
    raise exception 'IMPORT_FAIL: unexpected import failure % / %', err_state, err_msg;
  end if;

  if (select count(*) from public.parents) <> before_parents
     or (select count(*) from public.members_parents) <> before_links
     or (select count(*) from public.parent_import_batches) <> before_batches
     or exists (select 1 from public.parents where email = 'partial.fail@ci.abasa.test')
     or exists (
       select 1 from public.parent_import_batches
       where idempotency_key = 'ci-import-fail-1'
     ) then
    raise exception 'IMPORT_FAIL: failed import left partial records';
  end if;

  raise notice 'IMPORT_OK';
end
$$;
