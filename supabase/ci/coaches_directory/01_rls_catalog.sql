-- Isolated Coaches Directory C1 RLS catalog check.
-- Local database only. Does not use production credentials.

do $$
declare
  catalog text;
  using_true integer;
begin
  if to_regprocedure('public.coach_directory_rls_catalog()') is null then
    raise exception 'coach_directory_rls_catalog is missing';
  end if;

  if has_function_privilege('anon', 'public.coach_directory_rls_catalog()', 'execute') then
    raise exception 'anon must not execute coach_directory_rls_catalog';
  end if;

  if has_function_privilege('authenticated', 'public.coach_directory_rls_catalog()', 'execute') then
    raise exception 'authenticated must not execute coach_directory_rls_catalog';
  end if;

  if not has_function_privilege('service_role', 'public.coach_directory_rls_catalog()', 'execute') then
    raise exception 'service_role must execute coach_directory_rls_catalog';
  end if;

  catalog := public.coach_directory_rls_catalog();

  if catalog is null or catalog = '' then
    raise exception 'coaches policy catalog is empty';
  end if;

  if position('coaches_select_managers_same_club' in catalog) = 0
     or position('coaches_insert_managers_same_club' in catalog) = 0
     or position('coaches_update_managers_same_club' in catalog) = 0
     or position('coaches_delete_managers_same_club' in catalog) = 0
     or position('can_manage_club' in catalog) = 0
     or position('current_profile_club_id' in catalog) = 0 then
    raise exception 'coaches manager policies are incomplete: %', catalog;
  end if;

  select count(*) into using_true
  from pg_policies
  where schemaname = 'public'
    and tablename = 'coaches'
    and (
      coalesce(qual, '') ~* 'using\s*\(\s*true\s*\)'
      or coalesce(qual, '') ~* '^\s*true\s*$'
      or coalesce(with_check, '') ~* '^\s*true\s*$'
    );

  if using_true > 0 then
    raise exception 'coaches still has a USING (true) policy';
  end if;
end
$$;
