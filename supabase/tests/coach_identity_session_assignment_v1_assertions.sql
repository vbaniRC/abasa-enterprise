-- Static / manual assertion checklist for PR2b.
-- Do NOT run mutation tests against production.
-- Prefer disposable sandbox for RLS/RPC execution proofs.
--
-- STATIC CONTRACT only unless a verified disposable sandbox is used.
-- Labels below: STATIC | SANDBOX-REQUIRED

-- 1) Bridge column exists and is nullable unique (STATIC / live read-only OK)
-- select column_name from information_schema.columns
-- where table_schema='public' and table_name='coaches' and column_name='profile_id';

-- 2) Assignment table exists
-- select to_regclass('public.training_session_coaches');

-- 3) Partial unique active index exists
-- select indexname from pg_indexes where tablename='training_session_coaches';

-- 4) can_record_attendance includes assigned coach path
-- select pg_get_functiondef('private.can_record_attendance(uuid)'::regprocedure);

-- 5) save_training_session_attendance lock order (STATIC contract + SANDBOX)
-- Expected order inside Save:
--   training_sessions FOR UPDATE
--   → profiles FOR NO KEY UPDATE (caller auth.uid())
--   → coaches FOR NO KEY UPDATE (linked profile_id)
--   → fresh Club check (club_mismatch)
--   → can_record_attendance
--   → Attendance mutations
-- select pg_get_functiondef('public.save_training_session_attendance(uuid,jsonb)'::regprocedure);

-- 6) Assignment RPCs exist and remain Session-first (no Profile lock inversion)
-- select proname from pg_proc where proname in (
--   'assign_training_session_coach',
--   'revoke_training_session_coach',
--   'link_hr_coach_profile',
--   'get_assigned_session_roster_attendance'
-- );

-- 7) Profile deletion history (STATIC)
-- BEFORE DELETE trigger revokes active assignments; FK SET NULL preserves rows.

-- 8) Inactive HR unlink/delete Option B (STATIC + SANDBOX-REQUIRED)
-- private.revoke_assignments_on_inactive_hr_unlink():
--   WHEN OLD.profile_id IS NOT NULL AND OLD.active IS NOT TRUE
--   AND (UPDATE clears/changes profile_id OR DELETE)
--   THEN set revoked_at on active training_session_coaches for OLD.profile_id
-- Triggers:
--   trg_coaches_revoke_on_inactive_hr_unlink  BEFORE UPDATE OF profile_id
--   trg_coaches_revoke_on_inactive_hr_delete  BEFORE DELETE
-- Does NOT revoke on unrelated HR column edits (UPDATE OF profile_id only).
-- Does NOT revoke on active-HR unlink (OLD.active IS TRUE early return).
-- Never-linked Coaches unchanged. Attendance untouched. History preserved.
-- select pg_get_functiondef('private.revoke_assignments_on_inactive_hr_unlink()'::regprocedure);

-- Sandbox-only executed cases (synthetic data) — NOT RUN without disposable DB:
-- never-linked assign allow / linked active allow / linked inactive deny /
-- inactive unlink revokes + Save deny / inactive delete revokes + Save deny /
-- active unlink keeps assignments / reassign creates new history row /
-- unrelated HR UPDATE no revoke / non-manager denied by RLS /
-- concurrent Save vs inactive unlink/delete / manager Save unaffected /
-- Attendance rows preserved / no deadlock under controlled order.
