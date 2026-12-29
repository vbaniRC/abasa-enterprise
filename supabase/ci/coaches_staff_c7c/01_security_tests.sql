-- Isolated C7c availability checks. Local disposable database only.

\set ON_ERROR_STOP on

create or replace function pg_temp.as_user(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
  execute 'set role authenticated';
end;
$$;

create or replace function pg_temp.as_owner()
returns void
language plpgsql
as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
end;
$$;

create or replace function pg_temp.expect_code(p_payload jsonb, p_code text, p_label text)
returns void
language plpgsql
as $$
begin
  if coalesce(p_payload ->> 'code', '') is distinct from p_code then
    raise exception '%: expected %, got %', p_label, p_code, p_payload;
  end if;
end;
$$;

-- Authorization
select pg_temp.as_user(null);
do $$
begin
  begin
    perform public.get_coach_availability_context();
    raise exception 'unauthenticated availability was allowed';
  exception
    when insufficient_privilege then null;
    when others then
      if sqlerrm not like '%unauthenticated%' and sqlerrm not like '%permission denied%' then
        raise;
      end if;
  end;
end $$;

select pg_temp.as_user('00000000-0000-4000-8000-000000000003');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-12-21',
    null,
    '[{"weekday":1,"start_time":"09:00","end_time":"12:00"}]'::jsonb
  );
  perform pg_temp.expect_code(v_payload, 'forbidden', 'coach-only weekly save');
end $$;

select pg_temp.as_user('00000000-0000-4000-8000-000000000005');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.create_coach_unavailability(
    '10000000-0000-4000-8000-000000000003',
    'vacation',
    '2026-12-21',
    null,
    '2026-12-21',
    null,
    true,
    null
  );
  perform pg_temp.expect_code(v_payload, 'forbidden', 'member unavailability');
end $$;

select pg_temp.as_user('00000000-0000-4000-8000-000000000007');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.get_coach_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-12-21'
  );
  perform pg_temp.expect_code(v_payload, 'cross_club', 'cross-club availability');
end $$;

-- Owner, administrator, and owner+coach can save weekly availability.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-12-01',
    null,
    '[
      {"weekday":1,"start_time":"09:00","end_time":"12:00"},
      {"weekday":1,"start_time":"16:00","end_time":"20:00"},
      {"weekday":3,"start_time":"08:00","end_time":"14:00"}
    ]'::jsonb
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'owner weekly save failed: %', v_payload;
  end if;
end $$;

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000004',
    '2026-12-01',
    '2026-12-31',
    '[{"weekday":2,"start_time":"10:00","end_time":"11:00"}]'::jsonb
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'admin weekly save failed: %', v_payload;
  end if;

  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000004',
    '2026-12-01',
    null,
    '[
      {"weekday":2,"start_time":"10:00","end_time":"12:00"},
      {"weekday":2,"start_time":"11:00","end_time":"13:00"}
    ]'::jsonb
  );
  perform pg_temp.expect_code(v_payload, 'overlap', 'overlapping weekly intervals');

  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000004',
    '2026-12-01',
    null,
    '[{"weekday":2,"start_time":"12:00","end_time":"11:00"}]'::jsonb
  );
  perform pg_temp.expect_code(v_payload, 'invalid_range', 'invalid weekly range');

  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000004',
    '2026-12-01',
    null,
    '[
      {"weekday":2,"start_time":"10:00","end_time":"11:00"},
      {"weekday":2,"start_time":"10:00","end_time":"11:00"}
    ]'::jsonb
  );
  perform pg_temp.expect_code(v_payload, 'overlap', 'identical weekly intervals');
end $$;

select pg_temp.as_user('00000000-0000-4000-8000-000000000006');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000006',
    '2026-12-01',
    null,
    '[]'::jsonb
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'owner-coach weekly save failed: %', v_payload;
  end if;
end $$;

-- Evaluation: available, unavailable day, not configured, adjacent sessions.
select pg_temp.as_owner();
insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status) values
  ('20000000-0000-4000-8000-000000000101', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-21', '10:00', '11:00', 'scheduled'),
  ('20000000-0000-4000-8000-000000000102', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-21', '16:00', '17:00', 'scheduled'),
  ('20000000-0000-4000-8000-000000000103', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-21', '17:00', '18:00', 'scheduled'),
  ('20000000-0000-4000-8000-000000000104', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22', '10:00', '11:00', 'scheduled'),
  ('20000000-0000-4000-8000-000000000105', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-03-29', '10:00', '11:00', 'scheduled')
on conflict (id) do nothing;

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
  v_eval jsonb;
begin
  v_payload := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-12-21 10:00 Europe/Zagreb',
    '2026-12-21 11:00 Europe/Zagreb',
    null
  );
  v_eval := v_payload -> 'evaluation';
  if v_eval ->> 'status' is distinct from 'available' then
    raise exception 'expected available, got %', v_eval;
  end if;

  v_payload := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-12-22 10:00 Europe/Zagreb',
    '2026-12-22 11:00 Europe/Zagreb',
    null
  );
  v_eval := v_payload -> 'evaluation';
  if v_eval ->> 'status' is distinct from 'unavailable' then
    raise exception 'expected unavailable day, got %', v_eval;
  end if;

  v_payload := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000009',
    '2026-12-21 10:00 Europe/Zagreb',
    '2026-12-21 11:00 Europe/Zagreb',
    null
  );
  v_eval := v_payload -> 'evaluation';
  if v_eval ->> 'status' is distinct from 'not_configured' then
    raise exception 'expected not configured, got %', v_eval;
  end if;
end $$;

-- Temporary unavailability
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
  v_id uuid;
  v_eval jsonb;
begin
  v_payload := public.create_coach_unavailability(
    '10000000-0000-4000-8000-000000000003',
    'vacation',
    '2026-12-23',
    null,
    '2026-12-24',
    null,
    true,
    'Family trip'
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'full-day vacation failed: %', v_payload;
  end if;
  v_id := (v_payload ->> 'id')::uuid;

  v_payload := public.create_coach_unavailability(
    '10000000-0000-4000-8000-000000000003',
    'vacation',
    '2026-12-23',
    null,
    '2026-12-24',
    null,
    true,
    'Family trip'
  );
  perform pg_temp.expect_code(v_payload, 'duplicate', 'duplicate unavailability');

  v_payload := public.create_coach_unavailability(
    '10000000-0000-4000-8000-000000000003',
    'personal',
    '2026-12-21',
    '10:30',
    '2026-12-21',
    '10:00',
    false,
    null
  );
  perform pg_temp.expect_code(v_payload, 'invalid_range', 'invalid unavailability range');

  v_payload := public.create_coach_unavailability(
    '10000000-0000-4000-8000-000000000003',
    'sick_leave',
    '2026-12-21',
    '09:30',
    '2026-12-21',
    '10:30',
    false,
    'Private note'
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'partial sick leave failed: %', v_payload;
  end if;

  v_payload := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-12-21 10:00 Europe/Zagreb',
    '2026-12-21 11:00 Europe/Zagreb',
    null
  );
  v_eval := v_payload -> 'evaluation';
  if v_eval ->> 'status' is distinct from 'unavailable' then
    raise exception 'sick leave should make the coach unavailable: %', v_eval;
  end if;
  if v_eval::text like '%Private note%' then
    raise exception 'evaluation exposed a private note';
  end if;

  v_payload := public.cancel_coach_unavailability(v_id);
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'cancel failed: %', v_payload;
  end if;
end $$;

-- Assignment warning, acknowledgement, and stale fingerprint.
select pg_temp.as_owner();
insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status) values
  ('20000000-0000-4000-8000-000000000110', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22', '18:00', '19:00', 'scheduled')
on conflict (id) do nothing;

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
  v_fingerprint text;
begin
  v_payload := public.assign_training_session_coach(
    '20000000-0000-4000-8000-000000000110',
    '00000000-0000-4000-8000-000000000003',
    null
  );
  perform pg_temp.expect_code(v_payload, 'availability_warning', 'assignment warning');
  v_fingerprint := v_payload -> 'evaluation' ->> 'fingerprint';

  -- Change availability after the warning.
  perform public.create_coach_unavailability(
    '10000000-0000-4000-8000-000000000003',
    'personal',
    '2026-12-22',
    '17:00',
    '2026-12-22',
    '20:00',
    false,
    null
  );

  v_payload := public.assign_training_session_coach(
    '20000000-0000-4000-8000-000000000110',
    '00000000-0000-4000-8000-000000000003',
    v_fingerprint
  );
  perform pg_temp.expect_code(v_payload, 'availability_warning', 'stale warning');
  if coalesce((v_payload ->> 'stale')::boolean, false) is not true then
    raise exception 'stale warning was not marked stale: %', v_payload;
  end if;

  v_fingerprint := v_payload -> 'evaluation' ->> 'fingerprint';
  v_payload := public.assign_training_session_coach(
    '20000000-0000-4000-8000-000000000110',
    '00000000-0000-4000-8000-000000000003',
    v_fingerprint
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'acknowledged assignment failed: %', v_payload;
  end if;
end $$;

-- Adjacent sessions are not a conflict. Overlap is a conflict.
select pg_temp.as_owner();
insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at) values
  ('30000000-0000-4000-8000-000000000102', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000004', null),
  ('30000000-0000-4000-8000-000000000103', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000103', '00000000-0000-4000-8000-000000000004', null)
on conflict (id) do nothing;

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
  v_eval jsonb;
begin
  v_payload := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000004',
    '2026-12-21 16:00 Europe/Zagreb',
    '2026-12-21 17:00 Europe/Zagreb',
    '20000000-0000-4000-8000-000000000102'
  );
  v_eval := v_payload -> 'evaluation';
  if v_eval::text like '%overlapping_training_session%' then
    raise exception 'adjacent session was treated as overlap: %', v_eval;
  end if;
end $$;

select pg_temp.as_owner();
insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status) values
  ('20000000-0000-4000-8000-000000000106', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-21', '16:30', '17:30', 'scheduled')
on conflict (id) do nothing;
insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at) values
  ('30000000-0000-4000-8000-000000000106', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000106', '00000000-0000-4000-8000-000000000004', null)
on conflict (id) do nothing;

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_eval jsonb;
begin
  v_eval := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000004',
    '2026-12-21 16:00 Europe/Zagreb',
    '2026-12-21 17:00 Europe/Zagreb',
    '20000000-0000-4000-8000-000000000102'
  ) -> 'evaluation';
  if v_eval ->> 'status' is distinct from 'conflict' then
    raise exception 'expected overlap conflict, got %', v_eval;
  end if;
end $$;

-- Substitution: original coach is not effective; substitute warning still advisory.
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
  v_eval jsonb;
begin
  v_payload := public.assign_training_session_substitute(
    '20000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000009',
    'Cover evening',
    null
  );
  perform pg_temp.expect_code(v_payload, 'availability_warning', 'substitute warning');

  v_payload := public.assign_training_session_substitute(
    '20000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000009',
    'Cover evening',
    v_payload -> 'evaluation' ->> 'fingerprint'
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'acknowledged substitution failed: %', v_payload;
  end if;

  v_eval := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-12-22 18:00 Europe/Zagreb',
    '2026-12-22 19:30 Europe/Zagreb',
    null
  ) -> 'evaluation';
  if v_eval::text like '%20000000-0000-4000-8000-000000000011%' then
    raise exception 'original coach still counted on substituted session: %', v_eval;
  end if;

  v_eval := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000009',
    '2026-12-22 18:00 Europe/Zagreb',
    '2026-12-22 19:30 Europe/Zagreb',
    null
  ) -> 'evaluation';
  if v_eval::text not like '%overlapping_training_session%' then
    raise exception 'substitute was not counted on substituted session: %', v_eval;
  end if;
end $$;

-- C7a lifecycle restriction remains.
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.assign_training_session_substitute(
    '20000000-0000-4000-8000-000000000099',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000009',
    'Missing session',
    'anything'
  );
  if coalesce(v_payload ->> 'code', '') not in ('not_found', 'availability_warning') then
    raise exception 'missing session was not rejected: %', v_payload;
  end if;

  v_payload := public.assign_training_session_substitute(
    '20000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000004',
    'Second substitute',
    'anything'
  );
  perform pg_temp.expect_code(v_payload, 'conflict', 'existing active substitution');
end $$;

-- DST spring-forward day still evaluates a normal local session.
select pg_temp.as_user('00000000-0000-4000-8000-000000000001');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.save_coach_weekly_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-03-01',
    '2026-03-31',
    '[{"weekday":7,"start_time":"09:00","end_time":"12:00"}]'::jsonb
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'DST weekly save failed: %', v_payload;
  end if;

  v_payload := public.evaluate_coach_availability(
    '10000000-0000-4000-8000-000000000003',
    '2026-03-29 10:00 Europe/Zagreb',
    '2026-03-29 11:00 Europe/Zagreb',
    null
  );
  if v_payload -> 'evaluation' ->> 'status' is distinct from 'available' then
    raise exception 'DST evaluation failed: %', v_payload;
  end if;
end $$;

-- Historical weekly replacement keeps the earlier schedule.
select pg_temp.as_owner();
do $$
begin
  if not exists (
    select 1
    from public.coach_weekly_schedules
    where coach_id = '10000000-0000-4000-8000-000000000003'
      and effective_start = '2026-12-01'
      and effective_end = '2026-02-28'
  ) and not exists (
    select 1
    from public.coach_weekly_schedules
    where coach_id = '10000000-0000-4000-8000-000000000003'
      and effective_start = '2026-12-01'
  ) then
    raise exception 'historical weekly schedule was removed';
  end if;

  if not exists (
    select 1 from public.coach_availability_audit
    where action = 'unavailability_cancelled'
  ) then
    raise exception 'cancelled unavailability was not audited';
  end if;

  begin
    update public.coach_availability_audit set action = 'weekly_created';
    raise exception 'audit update was allowed';
  exception
    when others then
      if sqlerrm not like '%append-only%' then
        raise;
      end if;
  end;
end $$;

-- Out-of-week unavailability stays visible for cancellation, and neighboring sessions stay out of the week.
select pg_temp.as_owner();
insert into public.training_session_coaches (id, club_id, session_id, profile_id, revoked_at) values
  ('30000000-0000-4000-8000-000000000117', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '20000000-0000-4000-8000-000000000017', '00000000-0000-4000-8000-000000000004', null)
on conflict (id) do nothing;

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
  v_id uuid;
begin
  v_payload := public.create_coach_unavailability(
    '10000000-0000-4000-8000-000000000004',
    'vacation',
    '2027-01-12',
    null,
    '2027-01-13',
    null,
    true,
    null
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'future vacation failed: %', v_payload;
  end if;
  v_id := (v_payload ->> 'id')::uuid;

  v_payload := public.get_coach_availability(
    '10000000-0000-4000-8000-000000000004',
    '2026-12-21'
  );
  if v_payload::text not like '%' || v_id::text || '%' then
    raise exception 'out-of-week unavailability was hidden: %', v_payload;
  end if;
  if v_payload::text like '%20000000-0000-4000-8000-000000000017%' then
    raise exception 'next-week session appeared in the week view: %', v_payload;
  end if;

  v_payload := public.list_coach_availability_overview('2026-12-21', '10000000-0000-4000-8000-000000000004', 'all', 1, 50);
  if v_payload::text like '%' || v_id::text || '%' then
    raise exception 'overview included out-of-week unavailability: %', v_payload;
  end if;
end $$;

-- Unlinked coach acknowledgement is audited without an HR coach id.
select pg_temp.as_owner();
insert into public.training_sessions (id, club_id, session_date, start_time, end_time, status) values
  ('20000000-0000-4000-8000-000000000120', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22', '09:00', '10:00', 'scheduled')
on conflict (id) do nothing;

select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
declare
  v_payload jsonb;
begin
  v_payload := public.assign_training_session_coach(
    '20000000-0000-4000-8000-000000000120',
    '00000000-0000-4000-8000-000000000010',
    null
  );
  perform pg_temp.expect_code(v_payload, 'availability_warning', 'unlinked coach warning');

  v_payload := public.assign_training_session_coach(
    '20000000-0000-4000-8000-000000000120',
    '00000000-0000-4000-8000-000000000010',
    v_payload -> 'evaluation' ->> 'fingerprint'
  );
  if coalesce((v_payload ->> 'ok')::boolean, false) is not true then
    raise exception 'unlinked coach assignment failed: %', v_payload;
  end if;
end $$;

select pg_temp.as_owner();
do $$
begin
  if not exists (
    select 1
    from public.coach_availability_audit
    where action = 'warning_acknowledged'
      and coach_id is null
      and after_values ->> 'profile_id' = '00000000-0000-4000-8000-000000000010'
  ) then
    raise exception 'unlinked coach acknowledgement was not audited';
  end if;
end $$;

-- Direct writes remain denied.
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
do $$
begin
  begin
    insert into public.coach_unavailability (
      club_id, coach_id, category, starts_at, ends_at, created_by
    ) values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '10000000-0000-4000-8000-000000000003',
      'other',
      now(),
      now() + interval '1 hour',
      '00000000-0000-4000-8000-000000000002'
    );
    raise exception 'direct unavailability insert was allowed';
  exception
    when insufficient_privilege then null;
  end;
end $$;

select pg_temp.as_owner();
select 'C7C_SECURITY_OK' as result;
