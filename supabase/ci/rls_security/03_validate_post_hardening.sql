-- Catalog assertions after applying
-- supabase/migrations/20261214131815_rls_grant_club_hardening_v1.sql

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'club'
      and policyname = 'club_owner_can_update_logo'
  ) then
    raise exception 'POST_FAIL: club_owner_can_update_logo still present';
  end if;

  if has_table_privilege('anon', 'public.club', 'update')
     or has_table_privilege('authenticated', 'public.club', 'update') then
    raise exception 'POST_FAIL: anon/authenticated still have UPDATE on club';
  end if;

  if has_function_privilege('anon', 'public.create_club(text)', 'execute')
     or has_function_privilege('authenticated', 'public.create_club(text)', 'execute') then
    raise exception 'POST_FAIL: anon/authenticated still EXECUTE create_club';
  end if;

  if not has_function_privilege('service_role', 'public.create_club(text)', 'execute') then
    raise exception 'POST_FAIL: service_role missing EXECUTE on create_club';
  end if;

  if has_table_privilege('anon', 'public.club', 'insert') then
    raise exception 'POST_FAIL: anon still has INSERT on club';
  end if;

  if exists (
    select 1
    from information_schema.role_table_grants
    where table_schema = 'public'
      and table_name in (
        'club','profiles','parents','payments','groups',
        'members','members_parents','members_groups'
      )
      and grantee in ('anon','authenticated')
      and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')
  ) then
    raise exception 'POST_FAIL: TRUNCATE/REFERENCES/TRIGGER still granted';
  end if;

  -- Hardened function markers: SECURITY DEFINER + pinned empty search_path.
  -- Postgres may store empty search_path as search_path= or search_path="".
  if not exists (
    select 1 from pg_proc
    where oid = 'public.create_club(text)'::regprocedure
      and prosecdef
      and exists (
        select 1 from unnest(coalesce(proconfig, array[]::text[])) cfg
        where cfg in ('search_path=', 'search_path=""')
           or cfg ~ '^search_path=""?$'
      )
  ) then
    raise exception 'POST_FAIL: create_club search_path hardening missing';
  end if;

  raise notice 'POST_OK: hardening catalog assertions passed';
end
$$;
