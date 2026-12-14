-- Fail closed if CI baseline does not match owner-verified production facts.
-- Run after 01_production_baseline.sql and BEFORE the hardening migration.

do $$
declare
  missing text;
begin
  if to_regclass('public.club') is null or to_regclass('public.profiles') is null then
    raise exception 'BASELINE_FAIL: required tables missing';
  end if;

  if to_regprocedure('public.create_club(text)') is null then
    raise exception 'BASELINE_FAIL: public.create_club(text) missing';
  end if;

  if not exists (
    select 1 from pg_proc
    where oid = 'public.create_club(text)'::regprocedure
      and prosecdef
  ) then
    raise exception 'BASELINE_FAIL: create_club must be SECURITY DEFINER';
  end if;

  if not has_function_privilege('anon', 'public.create_club(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.create_club(text)', 'execute') then
    raise exception 'BASELINE_FAIL: create_club EXECUTE must be granted to anon and authenticated';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'club'
      and policyname = 'club_owner_can_update_logo'
      and cmd = 'UPDATE'
      and qual ilike '%auth.role()%=%authenticated%'
      and with_check ilike '%auth.role()%=%authenticated%'
      and qual not ilike '%club_id%'
      and with_check not ilike '%is_owner%'
  ) then
    raise exception 'BASELINE_FAIL: club_owner_can_update_logo missing or predicates drifted';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'club'
      and policyname = 'allow create_club for users without club'
      and cmd = 'INSERT'
  ) then
    raise exception 'BASELINE_FAIL: allow create_club for users without club missing';
  end if;

  -- Zero policies on sensitive tables (production-confirmed)
  select string_agg(tablename, ',')
  into missing
  from (
    select unnest(array[
      'parents','payments','groups','members','members_parents','members_groups'
    ]) as tablename
  ) t
  where exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = t.tablename
  );

  if missing is not null then
    raise exception 'BASELINE_FAIL: unexpected policies on zero-policy tables: %', missing;
  end if;

  if not has_table_privilege('authenticated', 'public.club', 'update')
     or not has_table_privilege('anon', 'public.club', 'update') then
    raise exception 'BASELINE_FAIL: expected broad UPDATE grants on club';
  end if;

  if not has_table_privilege('authenticated', 'public.members', 'truncate')
     or not has_table_privilege('anon', 'public.parents', 'truncate') then
    raise exception 'BASELINE_FAIL: expected TRUNCATE grants on priority tables';
  end if;

  raise notice 'BASELINE_OK: production-shaped club RLS/GRANT surface verified';
end
$$;
