-- Static / manual assertion checklist for 42P17 UPDATE RLS fix.
-- Do NOT run mutation proofs against production.
-- Prefer disposable sandbox after applying
-- 20261212200000_fix_training_sessions_update_rls_recursion.sql
--
-- Labels: STATIC | SANDBOX-REQUIRED

-- 1) Trigger function exists (STATIC / live read-only OK)
-- select pg_get_functiondef(
--   'private.enforce_training_session_roster_prepared_at_immutable()'::regprocedure
-- );

-- 2) Trigger attached BEFORE UPDATE on training_sessions (STATIC)
-- select tgname from pg_trigger
-- where tgrelid = 'public.training_sessions'::regclass
--   and tgname = 'trg_training_sessions_roster_prepared_at_immutable';

-- 3) UPDATE policy has no self-SELECT of training_sessions (STATIC)
-- select pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
-- from pg_policy
-- where polrelid = 'public.training_sessions'::regclass
--   and polname = 'training_sessions_update_managers';
-- Expected: WITH CHECK uses can_manage_club + club_id + groups/locations/schedule
-- FK checks only — no FROM public.training_sessions.

-- 4) Sandbox cancel repro (SANDBOX-REQUIRED)
-- Manager JWT: UPDATE training_sessions SET status='cancelled', cancelled_at=now()
-- on a disposable Club A session.
-- Expected: success, no SQLSTATE 42P17.

-- 5) Freeze immutability (SANDBOX-REQUIRED)
-- Attempt to clear or rewrite roster_prepared_at after prepare.
-- Expected: denied (column privilege and/or trigger 42501).
-- prepare_training_session_roster on unprepared session still succeeds (NULL→set).
