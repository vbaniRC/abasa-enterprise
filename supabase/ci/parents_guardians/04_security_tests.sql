-- Database security guarantees only.
-- Application-level manager authorization is not verified by this file.
-- Live manager sessions are not tested here.

do $$
declare
  club_a uuid := '22222222-2222-2222-2222-222222222201';
  club_b uuid := '22222222-2222-2222-2222-222222222202';
  visible integer;
  denied boolean;
  err_msg text;
  err_state text;
  child_a bigint;
  table_name text;
begin
  select id into child_a from public.members
  where club_id = club_a and first_name = 'Ana' and last_name = 'Alpha';
  if child_a is null then
    raise exception 'SECURITY_FAIL: synthetic member missing';
  end if;

  -- Anonymous and authenticated reads of parent contacts must not return rows.
  set local role anon;
  select count(*) into visible from public.parents;
  reset role;
  if visible <> 0 then
    raise exception 'SECURITY_FAIL: anonymous user can read parent records';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111104', true);
  select count(*) into visible from public.parents;
  reset role;
  if visible <> 0 then
    raise exception 'SECURITY_FAIL: authenticated user bypassed parent isolation';
  end if;

  set local role anon;
  select count(*) into visible from public.members_parents;
  reset role;
  if visible <> 0 then
    raise exception 'SECURITY_FAIL: anonymous user can read parent relationships';
  end if;

  set local role authenticated;
  select count(*) into visible from public.members_parents;
  reset role;
  if visible <> 0 then
    raise exception 'SECURITY_FAIL: authenticated user can read parent relationships';
  end if;

  -- New tables have no grants for anon or authenticated.
  foreach table_name in array array[
    'parent_identities',
    'parent_relationship_rules',
    'parent_relationship_audit',
    'parent_import_batches'
  ]
  loop
    denied := false;
    err_state := null;
    begin
      set local role anon;
      execute format('select count(*) from public.%I', table_name) into visible;
      reset role;
    exception when others then
      get stacked diagnostics
        err_msg = MESSAGE_TEXT,
        err_state = RETURNED_SQLSTATE;
      denied := true;
      reset role;
    end;
    if not denied or err_state is distinct from '42501' then
      raise exception 'SECURITY_FAIL: anonymous read of % was not rejected as permission denied', table_name;
    end if;

    denied := false;
    err_state := null;
    begin
      set local role authenticated;
      execute format('select count(*) from public.%I', table_name) into visible;
      reset role;
    exception when others then
      get stacked diagnostics
        err_msg = MESSAGE_TEXT,
        err_state = RETURNED_SQLSTATE;
      denied := true;
      reset role;
    end;
    if not denied or err_state is distinct from '42501' then
      raise exception 'SECURITY_FAIL: authenticated read of % was not rejected as permission denied', table_name;
    end if;
  end loop;

  denied := false;
  err_state := null;
  begin
    set local role anon;
    perform public.create_parent_contact_and_link(
      club_a, child_a, 'Anon', 'Denied', null, null, 'parent'
    );
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: anonymous create_parent_contact_and_link was not rejected as permission denied';
  end if;

  denied := false;
  err_state := null;
  begin
    set local role authenticated;
    perform public.apply_parent_import_batch(
      club_a, 'auth-denied', '11111111-1111-1111-1111-111111111104', '[]'::jsonb
    );
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: authenticated apply_parent_import_batch was not rejected as permission denied';
  end if;

  denied := false;
  err_state := null;
  begin
    set local role anon;
    perform public.apply_parent_import_batch(
      club_a, 'anon-denied', '11111111-1111-1111-1111-111111111104', '[]'::jsonb
    );
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: anonymous apply_parent_import_batch was not rejected as permission denied';
  end if;

  denied := false;
  err_state := null;
  begin
    set local role authenticated;
    perform public.create_parent_contact_and_link(
      club_a, child_a, 'Auth', 'Denied', null, null, 'parent'
    );
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: authenticated create_parent_contact_and_link was not rejected as permission denied';
  end if;

  denied := false;
  err_state := null;
  begin
    set local role anon;
    perform public.max_active_parents_for_club(club_a);
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: anonymous max_active_parents_for_club was not rejected as permission denied';
  end if;

  denied := false;
  err_state := null;
  begin
    set local role authenticated;
    perform public.max_active_parents_for_club(club_a);
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: authenticated max_active_parents_for_club was not rejected as permission denied';
  end if;

  denied := false;
  err_state := null;
  begin
    set local role anon;
    perform public.touch_parents_updated_at();
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: anonymous touch_parents_updated_at was not rejected as permission denied';
  end if;

  denied := false;
  err_state := null;
  begin
    set local role authenticated;
    perform public.enforce_members_parents_active_limit();
    reset role;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
    reset role;
  end;
  if not denied or err_state is distinct from '42501' then
    raise exception 'SECURITY_FAIL: authenticated enforce_members_parents_active_limit was not rejected as permission denied';
  end if;

  -- Club A manager JWT still cannot read Club B parent rows through RLS.
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111104', true);
  select count(*) into visible
  from public.parents
  where club_id = club_b;
  reset role;
  if visible <> 0 then
    raise exception 'SECURITY_FAIL: Club A authenticated role can read Club B parents';
  end if;

  -- service_role bypasses RLS. That is a database fact, not application authorization.
  set local role service_role;
  select count(*) into visible
  from public.parents
  where club_id in (club_a, club_b);
  reset role;
  if visible < 2 then
    raise exception 'SECURITY_FAIL: service_role cannot read synthetic parents for the bypass check';
  end if;

  raise notice 'SECURITY_OK: database guarantees only; application manager authorization not tested here';
end
$$;
