-- Sandbox / post-apply assertions for Coach Security Foundation v1 (PR2a).
-- Do NOT run mutation scripts against production.
-- Read-only checks after migration apply:

-- 1) permissive coach policies gone
-- select polname from pg_policy
-- where polrelid = 'public.coaches'::regclass
--   and polname in ('authenticated read coaches', 'authenticated write coaches');
-- expect: 0 rows

-- 2) manager coach policies present
-- select polname from pg_policy
-- where polrelid = 'public.coaches'::regclass
-- order by polname;
-- expect: coaches_*_managers_same_club

-- 3) training session select is managers-only
-- select polname from pg_policy
-- where polrelid = 'public.training_sessions'::regclass
--   and polcmd = 'r';
-- expect: training_sessions_select_managers

-- 4) roster/attendance select managers-only
-- select polname from pg_policy
-- where polrelid in (
--   'public.training_session_members'::regclass,
--   'public.training_session_attendance'::regclass
-- ) and polcmd = 'r';

-- 5) can_record_attendance still manager-only (no Coach OR-branch text)
-- select pg_get_functiondef('private.can_record_attendance(uuid)'::regprocedure);

-- 6) no business backfill
-- select count(*) from public.coaches; -- unchanged
-- select count(*) from public.training_session_attendance; -- unchanged

-- 7) coaches_locations policies join Location Club (not Coach-only)
-- select pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
-- from pg_policy
-- where polrelid = 'public.coaches_locations'::regclass
-- order by polname;
-- expect each policy expression to reference:
--   private.can_manage_club()
--   public.coaches as c
--   public.locations as l
--   c.club_id = private.current_profile_club_id()
--   l.club_id = private.current_profile_club_id()
--   c.club_id = l.club_id

-- 8) notifications permissive policies gone; manager same-Club policies present
-- select polname from pg_policy
-- where polrelid = 'public.notifications'::regclass
-- order by polname;
-- expect: notifications_select_managers_same_club,
--         notifications_insert_managers_same_club
-- expect NOT: authenticated read/write notifications
-- expect expressions reference:
--   private.can_manage_club()
--   public.groups as g / g.club_id = current_profile_club_id()
--   private.member_belongs_to_current_club(notifications.member_id)
--   public.coaches as c / c.club_id = current_profile_club_id()

-- ---------------------------------------------------------------------------
-- SANDBOX-ONLY RLS PLAN (synthetic clubs/identities; NEVER against production)
-- ---------------------------------------------------------------------------
-- coaches_locations:
-- A. Manager + same-Club Coach + same-Club Location → INSERT/SELECT ALLOW
-- B. Manager + same-Club Coach + foreign Location → INSERT DENY
-- C. Manager + foreign Coach + same-Club Location → INSERT DENY
-- D. Manager + foreign Coach + foreign Location → INSERT DENY
-- E. Non-manager + same-Club relationship → ALL DENY
-- F. Anonymous → ALL DENY
-- G. Manager UPDATE valid row → foreign Location → DENY
-- H. Manager UPDATE valid row → foreign Coach → DENY
-- I. Manager DELETE foreign-Club relationship → DENY
-- J. Manager DELETE valid same-Club relationship → ALLOW
-- K. Mismatched Coach/Location Clubs row → not visible to manager SELECT
-- L. Missing Coach or Location → DENY
--
-- notifications:
-- A. Manager reads own-Club Group Notification → ALLOW
-- B. Manager reads foreign-Club Group Notification → DENY
-- C. Coach reads Notifications → DENY
-- D. Parent reads Notifications → DENY
-- E. Member reads Notifications → DENY
-- F. Anonymous reads Notifications → DENY
-- G. Manager INSERT own Group Notification → ALLOW
-- H. Manager INSERT foreign Group Notification → DENY
-- I. Manager UPDATE → DENY (no UPDATE policy)
-- J. Manager DELETE foreign → DENY (no DELETE policy)
-- K. Non-manager opens /dashboard/group/[id] → DENY (ManagerOnlyGate)
-- L. Manager opens own-Club Group route → ALLOW (empty or scoped rows)
-- M. Manager opens foreign-Club Group route → empty via RLS (no foreign rows)
-- N. Missing/invalid Group ID → empty / safe denial
-- O. Manager INSERT with all targets null → DENY
-- P. No broad grant reopens anon access
-- Q. No permissive notifications policy remains
;
