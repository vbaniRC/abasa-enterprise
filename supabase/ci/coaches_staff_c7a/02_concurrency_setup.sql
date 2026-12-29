-- Prepare a clean session for concurrent substitution attempts.
update public.training_sessions
set attendance_closed_at = null, status = 'scheduled'
where id = '20000000-0000-4000-8000-000000000011';

delete from public.coach_training_substitution_audit
where training_session_id = '20000000-0000-4000-8000-000000000011';
delete from public.coach_training_substitutions
where training_session_id = '20000000-0000-4000-8000-000000000011';
delete from public.coach_work_record_audit
where work_record_id in (
  select id
  from public.coach_work_records
  where training_session_id = '20000000-0000-4000-8000-000000000011'
);
delete from public.coach_work_records
where training_session_id = '20000000-0000-4000-8000-000000000011';
delete from public.training_session_attendance
where session_id = '20000000-0000-4000-8000-000000000011';
