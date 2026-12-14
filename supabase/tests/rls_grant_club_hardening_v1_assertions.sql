-- Isolated / sandbox assertions for
-- 20261214131815_rls_grant_club_hardening_v1.sql
--
-- DO NOT run against production.
-- Prefer disposable Supabase project or local Postgres with synthetic roles.
-- Apply the migration first, then run these SELECTs (expect notes below).

-- 1) Unsafe UPDATE policy gone
-- select policyname from pg_policies
-- where schemaname = 'public' and tablename = 'club'
--   and policyname = 'club_owner_can_update_logo';
-- expect: 0 rows

-- 2) No authenticated/anon UPDATE privilege on club
-- select has_table_privilege('anon', 'public.club', 'update') as anon_update,
--        has_table_privilege('authenticated', 'public.club', 'update') as auth_update;
-- expect: false, false

-- 3) create_club EXECUTE denied to anon + authenticated
-- select has_function_privilege('anon', 'public.create_club(text)', 'execute') as anon_exec,
--        has_function_privilege('authenticated', 'public.create_club(text)', 'execute') as auth_exec;
-- expect: false, false

-- 4) create_club still executable by service_role
-- select has_function_privilege('service_role', 'public.create_club(text)', 'execute');
-- expect: true

-- 5) create_club is SECURITY DEFINER with empty search_path
-- select prosecdef,
--        (select coalesce(option_value, '') from unnest(proconfig) o(option_value)
--         where option_value like 'search_path=%' limit 1) as search_path_cfg
-- from pg_proc
-- where oid = 'public.create_club(text)'::regprocedure;
-- expect: prosecdef true; search_path=

-- 6) Anon INSERT on club revoked
-- select has_table_privilege('anon', 'public.club', 'insert');
-- expect: false

-- 7) TRUNCATE / REFERENCES / TRIGGER revoked on priority tables
-- select table_name, privilege_type, grantee
-- from information_schema.role_table_grants
-- where table_schema = 'public'
--   and table_name in (
--     'club','profiles','parents','payments','groups',
--     'members','members_parents','members_groups'
--   )
--   and grantee in ('anon','authenticated')
--   and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')
-- order by 1,2,3;
-- expect: 0 rows

-- 8) INSERT policy for club creation (production name) still present if it existed
-- select policyname, cmd, with_check
-- from pg_policies
-- where schemaname = 'public' and tablename = 'club'
--   and policyname = 'allow create_club for users without club';
-- expect: unchanged (this migration does not drop it)

-- ---------------------------------------------------------------------------
-- JWT / role matrix (synthetic users; set role + request.jwt.claim.sub)
-- ---------------------------------------------------------------------------
-- A. Anonymous PATCH club → DENY (no UPDATE grant / no policy)
-- B. Parent club_id NULL PATCH other club → DENY
-- C. Coach PATCH other club → DENY
-- D. Owner/Admin JWT direct PATCH own club → DENY at GRANT layer
--    (intended: app uses service_role server actions)
-- E. Service-role UPDATE club.logo_url → ALLOW (Manager Workspace path)
-- F. Anon rpc create_club → DENY
-- G. Authenticated rpc create_club → DENY after hardening
-- H. Password recovery tables/functions untouched by this migration
