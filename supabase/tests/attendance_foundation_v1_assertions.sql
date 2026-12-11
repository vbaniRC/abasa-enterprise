-- Sandbox / post-apply assertions for Attendance Foundation v1.
-- Do NOT run against production as a mutation script.
-- Read-only checks after migration apply:

-- 1) table exists
-- select to_regclass('public.training_session_attendance');

-- 2) composite PK
-- select conname from pg_constraint
-- where conrelid = 'public.training_session_attendance'::regclass and contype = 'p';

-- 3) roster club FK
-- select confrelid::regclass, conkey, confkey
-- from pg_constraint
-- where conname = 'training_session_attendance_roster_club_fkey';

-- 4) status check
-- select pg_get_constraintdef(oid)
-- from pg_constraint
-- where conname = 'training_session_attendance_status_check';

-- 5) no business backfill
-- select count(*) from public.training_session_attendance; -- expect 0 initially

-- 6) legacy attendance untouched
-- select count(*) from public.attendance;

-- 7) RPC exists
-- select proname from pg_proc where proname = 'save_training_session_attendance';

-- 8) helper exists
-- select proname from pg_proc where proname = 'can_record_attendance';
