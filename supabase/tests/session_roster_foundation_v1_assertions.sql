-- Read-only / transactional assertions for Session Roster Foundation v1.
-- Do NOT run against production without an explicit wrap that rolls back.
-- Intended for a disposable club or a BEGIN; … ROLLBACK; sandbox after migration.

-- Expected invariants after migration, before any Prepare click:
-- 1) training_sessions.roster_prepared_at exists and is NULL on existing rows
-- 2) training_session_members exists and is empty for the live Session
-- 3) prepare_training_session_roster is executable by authenticated
-- 4) no Attendance schema change

-- Example sandbox outline (replace placeholders; always ROLLBACK):
/*
begin;

-- Zero-member preparation
-- create disposable group + scheduled session with no members_groups rows
-- select public.prepare_training_session_roster(:session_id);
-- assert roster_prepared_at is not null
-- assert count(*) from training_session_members where session_id = :session_id = 0
-- assert attendance count unchanged

-- One / many members: active same-club group members inserted once
-- Inactive excluded
-- Duplicate members_groups rows deduped
-- Second prepare returns already_prepared and does not change prepared_at
-- Cancelled session rejected
-- Cross-club session id returns not_found for caller club
-- Foreign club member never inserted

rollback;
*/

select
  to_regclass('public.training_session_members') as roster_table,
  (
    select count(*)
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'training_sessions'
      and column_name = 'roster_prepared_at'
  ) as roster_prepared_at_column,
  (
    select pg_get_functiondef('public.prepare_training_session_roster(uuid)'::regprocedure)
    is not null
  ) as prepare_rpc_present;
