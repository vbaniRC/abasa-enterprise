-- Role-matrix behavioural checks (synthetic identities only).
-- Session user remains postgres; SET LOCAL ROLE switches privilege context.
-- service_role used ONLY to prove authorized server-side UPDATE still works.

do $$
declare
  denied boolean;
begin
  -- helper pattern: attempt SQL as role; must fail
  denied := false;
  begin
    set local role anon;
    perform set_config('request.jwt.claim.role', 'anon', true);
    perform set_config('request.jwt.claim.sub', '', true);
    update public.club
    set name = 'hacked-anon'
    where id = '22222222-2222-2222-2222-222222222201';
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: anon UPDATE club was allowed';
  end if;

  denied := false;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111101', true);
    update public.club
    set name = 'hacked-parent-noclub'
    where id = '22222222-2222-2222-2222-222222222201';
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: parent-noclub UPDATE club was allowed';
  end if;

  denied := false;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111102', true);
    update public.club
    set name = 'hacked-parent-cross'
    where id = '22222222-2222-2222-2222-222222222202';
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: parent cross-club UPDATE was allowed';
  end if;

  denied := false;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111103', true);
    update public.club
    set name = 'hacked-coach-cross'
    where id = '22222222-2222-2222-2222-222222222202';
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: coach cross-club UPDATE was allowed';
  end if;

  denied := false;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111104', true);
    update public.club
    set logo_url = 'https://example.test/a.png'
    where id = '22222222-2222-2222-2222-222222222201';
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: admin JWT UPDATE club was allowed';
  end if;

  denied := false;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111105', true);
    update public.club
    set logo_url = 'https://example.test/o.png'
    where id = '22222222-2222-2222-2222-222222222201';
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: owner JWT UPDATE club was allowed';
  end if;

  denied := false;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111106', true);
    update public.club
    set logo_url = 'https://example.test/s.png'
    where id = '22222222-2222-2222-2222-222222222201';
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: superadmin JWT UPDATE club was allowed';
  end if;

  denied := false;
  begin
    set local role anon;
    perform set_config('request.jwt.claim.role', 'anon', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform public.create_club('anon-must-fail');
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: anon create_club was allowed';
  end if;

  denied := false;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claim.role', 'authenticated', true);
    perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111101', true);
    perform public.create_club('auth-must-fail');
    reset role;
  exception when others then
    denied := true;
    reset role;
  end;
  if not denied then
    raise exception 'ROLE_MATRIX_FAIL: authenticated create_club was allowed';
  end if;

  if has_table_privilege('anon', 'public.club', 'truncate')
     or has_table_privilege('authenticated', 'public.members', 'truncate') then
    raise exception 'ROLE_MATRIX_FAIL: TRUNCATE still granted';
  end if;
  if has_table_privilege('anon', 'public.parents', 'references')
     or has_table_privilege('authenticated', 'public.payments', 'references') then
    raise exception 'ROLE_MATRIX_FAIL: REFERENCES still granted';
  end if;
  if has_table_privilege('anon', 'public.groups', 'trigger')
     or has_table_privilege('authenticated', 'public.profiles', 'trigger') then
    raise exception 'ROLE_MATRIX_FAIL: TRIGGER still granted';
  end if;

  set local role service_role;
  update public.club
  set logo_url = 'https://example.test/ci-logo.png'
  where id = '22222222-2222-2222-2222-222222222201';
  reset role;

  if not exists (
    select 1 from public.club
    where id = '22222222-2222-2222-2222-222222222201'
      and logo_url = 'https://example.test/ci-logo.png'
  ) then
    raise exception 'ROLE_MATRIX_FAIL: service_role logo update not preserved';
  end if;

  raise notice 'ROLE_MATRIX_OK';
end
$$;
