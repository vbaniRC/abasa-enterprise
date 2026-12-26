-- Coaches Directory 2.0 C1 — read-only RLS catalog.
-- Does not change coaches policies, grants, or rows.
-- Apply only after explicit owner approval. Not executed by this change.

begin;

create or replace function public.coach_directory_rls_catalog()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    string_agg(
      concat_ws(
        ' ',
        policyname,
        cmd,
        coalesce(qual, ''),
        coalesce(with_check, '')
      ),
      ' '
      order by policyname
    ),
    ''
  )
  from pg_policies
  where schemaname = 'public'
    and tablename = 'coaches';
$$;

comment on function public.coach_directory_rls_catalog() is
  'Read-only coaches RLS catalog for the application write-gate probe. Returns policy names and expressions only.';

revoke all on function public.coach_directory_rls_catalog() from public;
revoke all on function public.coach_directory_rls_catalog() from anon;
revoke all on function public.coach_directory_rls_catalog() from authenticated;
grant execute on function public.coach_directory_rls_catalog() to service_role;

commit;
