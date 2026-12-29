-- Isolated C7a substitution tests. Synthetic identities only.

create or replace function private.c7a_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

create or replace function private.c7a_assign(
  p_actor uuid,
  p_session uuid,
  p_original uuid,
  p_substitute uuid,
  p_reason text
)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c7a_as(p_actor);
  set local role authenticated;
  v_result := public.assign_training_session_substitute(
    p_session, p_original, p_substitute, p_reason
  );
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

create or replace function private.c7a_cancel(
  p_actor uuid,
  p_session uuid,
  p_reason text
)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c7a_as(p_actor);
  set local role authenticated;
  v_result := public.cancel_training_session_substitute(p_session, p_reason);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

create or replace function private.c7a_can_record(p_actor uuid, p_session uuid)
returns boolean
language plpgsql
as $$
declare
  v_result boolean;
begin
  perform private.c7a_as(p_actor);
  set local role authenticated;
  v_result := private.can_record_attendance(p_session);
  reset role;
  return coalesce(v_result, false);
end;
$$;

create or replace function public.c7a_save_attendance(
  p_session_id uuid,
  p_member_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated');
  end if;

  select ts.club_id into v_club
  from public.training_sessions as ts
  where ts.id = p_session_id
  for update;

  if v_club is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if not coalesce((select private.can_record_attendance(p_session_id)), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  insert into public.training_session_attendance (
    session_id, member_id, club_id, status, recorded_by_profile_id
  ) values (
    p_session_id, p_member_id, v_club, 'present', v_uid
  );

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.c7a_save_attendance(uuid, bigint) to authenticated;

create or replace function private.c7a_save(p_actor uuid, p_session uuid, p_member bigint)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c7a_as(p_actor);
  set local role authenticated;
  v_result := public.c7a_save_attendance(p_session, p_member);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

create or replace function private.c7a_close(p_actor uuid, p_session uuid)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform private.c7a_as(p_actor);
  set local role authenticated;
  v_result := public.close_training_session_attendance(p_session);
  reset role;
  return v_result;
exception
  when others then
    reset role;
    return jsonb_build_object('ok', false, 'code', 'error', 'message', sqlerrm);
end;
$$;

do $$
declare
  v_owner uuid := '00000000-0000-4000-8000-000000000001';
  v_admin uuid := '00000000-0000-4000-8000-000000000002';
  v_coach_a uuid := '00000000-0000-4000-8000-000000000003';
  v_coach_b uuid := '00000000-0000-4000-8000-000000000004';
  v_member uuid := '00000000-0000-4000-8000-000000000005';
  v_owner_coach uuid := '00000000-0000-4000-8000-000000000006';
  v_admin_b uuid := '00000000-0000-4000-8000-000000000007';
  v_coach_c uuid := '00000000-0000-4000-8000-000000000009';
  v_coach_d uuid := '00000000-0000-4000-8000-000000000010';
  v_hr_a uuid := '10000000-0000-4000-8000-000000000003';
  v_hr_b uuid := '10000000-0000-4000-8000-000000000004';
  v_hr_owner_coach uuid := '10000000-0000-4000-8000-000000000006';
  v_hr_club_b uuid := '10000000-0000-4000-8000-000000000008';
  v_hr_c uuid := '10000000-0000-4000-8000-000000000009';
  v_session_reg uuid := '20000000-0000-4000-8000-000000000010';
  v_session_life uuid := '20000000-0000-4000-8000-000000000011';
  v_session_started uuid := '20000000-0000-4000-8000-000000000012';
  v_session_close uuid := '20000000-0000-4000-8000-000000000013';
  v_session_approved uuid := '20000000-0000-4000-8000-000000000014';
  v_session_rejected uuid := '20000000-0000-4000-8000-000000000015';
  v_session_multi uuid := '20000000-0000-4000-8000-000000000016';
  v_session_unlinked uuid := '20000000-0000-4000-8000-000000000017';
  v_session_b uuid := '20000000-0000-4000-8000-000000000002';
  v_club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_result jsonb;
  v_count integer;
  v_status text;
  v_coach uuid;
  v_assignments integer;
  v_started timestamptz;
  v_direct boolean := false;
begin
  -- C4a regression: assigned coach Present still starts that coach timer.
  v_result := private.c7a_save(v_coach_a, v_session_reg, 1);
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_C4A_SAVE_FAIL %', v_result;
  end if;
  select coach_id into v_coach
  from public.coach_work_records
  where training_session_id = v_session_reg;
  if v_coach is distinct from v_hr_a then
    raise exception 'CASE_C4A_ATTR_FAIL work attributed to %', v_coach;
  end if;
  raise notice 'PASS C4a assigned coach Present still starts that coach timer';

  -- An assigned coach without an HR link keeps attendance rights when no substitution exists.
  if not private.c7a_can_record(v_coach_d, v_session_unlinked) then
    raise exception 'CASE_UNLINKED_CONDUCT_FAIL unlinked assigned coach cannot record';
  end if;
  v_result := private.c7a_save(v_coach_d, v_session_unlinked, 31);
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_UNLINKED_SAVE_FAIL %', v_result;
  end if;
  select count(*) into v_count
  from public.coach_work_records
  where training_session_id = v_session_unlinked;
  if v_count <> 0 then
    raise exception 'CASE_UNLINKED_HOURS_FAIL unlinked coach received work hours';
  end if;
  raise notice 'PASS unlinked assigned coach keeps attendance rights without work hours';

  -- Same coach, cross club, coach-only, member, and cross-club manager are denied.
  v_result := private.c7a_assign(v_admin, v_session_life, v_hr_a, v_hr_a, 'Same coach');
  if v_result ->> 'code' <> 'same_coach' then
    raise exception 'CASE_SAME_FAIL %', v_result;
  end if;
  v_result := private.c7a_assign(v_admin, v_session_life, v_hr_a, v_hr_club_b, 'Cross club');
  if v_result ->> 'code' <> 'cross_club' then
    raise exception 'CASE_CROSS_FAIL %', v_result;
  end if;
  v_result := private.c7a_assign(v_coach_a, v_session_life, v_hr_a, v_hr_c, 'Coach assign');
  if v_result ->> 'code' <> 'forbidden' then
    raise exception 'CASE_COACH_ADMIN_FAIL %', v_result;
  end if;
  v_result := private.c7a_assign(v_member, v_session_life, v_hr_a, v_hr_c, 'Member assign');
  if v_result ->> 'code' <> 'forbidden' then
    raise exception 'CASE_MEMBER_FAIL %', v_result;
  end if;
  v_result := private.c7a_assign(v_admin_b, v_session_life, v_hr_a, v_hr_c, 'Other club');
  if v_result ->> 'code' <> 'not_found' then
    raise exception 'CASE_CROSS_MANAGER_FAIL %', v_result;
  end if;
  v_result := private.c7a_assign(null, v_session_life, v_hr_a, v_hr_c, 'No auth');
  if v_result ->> 'code' <> 'unauthenticated' then
    raise exception 'CASE_UNAUTH_FAIL %', v_result;
  end if;
  raise notice 'PASS substitution authorization and identity rules';

  -- Assign, preserve assignment history, and make the substitute effective.
  select count(*) into v_assignments
  from public.training_session_coaches
  where session_id = v_session_life and revoked_at is null;
  v_result := private.c7a_assign(v_owner, v_session_life, v_hr_a, v_hr_c, 'Ana is unavailable');
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_ASSIGN_FAIL %', v_result;
  end if;
  select count(*) into v_count
  from public.training_session_coaches
  where session_id = v_session_life and revoked_at is null;
  if v_count <> v_assignments then
    raise exception 'CASE_ASSIGN_FAIL original assignment changed';
  end if;
  if private.c7a_can_record(v_coach_a, v_session_life) then
    raise exception 'CASE_ORIGINAL_CONDUCT_FAIL original coach can still record';
  end if;
  if not private.c7a_can_record(v_coach_c, v_session_life) then
    raise exception 'CASE_SUB_CONDUCT_FAIL substitute cannot record';
  end if;
  if not private.c7a_can_record(v_owner_coach, v_session_life) then
    raise exception 'CASE_OWNER_COACH_FAIL owner coach lost manager attendance rights';
  end if;
  raise notice 'PASS assign preserves assignment and switches effective coach';

  -- Duplicate active substitution is rejected.
  v_result := private.c7a_assign(v_admin, v_session_life, v_hr_a, v_hr_b, 'Second substitute');
  if v_result ->> 'code' <> 'conflict' then
    raise exception 'CASE_DUP_FAIL %', v_result;
  end if;
  raise notice 'PASS duplicate active substitution is rejected';

  -- Direct writes are denied.
  begin
    perform private.c7a_as(v_admin);
    set local role authenticated;
    insert into public.coach_training_substitutions (
      club_id, training_session_id, original_coach_id, substitute_coach_id,
      original_profile_id, substitute_profile_id, reason, created_by, updated_by
    ) values (
      v_club_a, v_session_multi, v_hr_a, v_hr_c, v_coach_a, v_coach_c,
      'Direct write', v_admin, v_admin
    );
    v_direct := true;
  exception
    when insufficient_privilege then
      v_direct := false;
    when others then
      v_direct := false;
  end;
  reset role;
  if v_direct then
    raise exception 'CASE_DIRECT_WRITE_FAIL authenticated insert succeeded';
  end if;
  raise notice 'PASS direct substitution writes are denied';

  -- Original coach save is forbidden. Substitute save attributes hours to the substitute.
  v_result := private.c7a_save(v_coach_a, v_session_life, 2);
  if v_result ->> 'code' <> 'forbidden' then
    raise exception 'CASE_ORIGINAL_SAVE_FAIL %', v_result;
  end if;
  v_result := private.c7a_save(v_coach_c, v_session_life, 2);
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_SUB_SAVE_FAIL %', v_result;
  end if;
  select count(*) into v_count
  from public.coach_work_records
  where training_session_id = v_session_life and coach_id = v_hr_c;
  if v_count <> 1 then
    raise exception 'CASE_SUB_HOURS_FAIL substitute work count %', v_count;
  end if;
  select count(*) into v_count
  from public.coach_work_records
  where training_session_id = v_session_life and coach_id = v_hr_a;
  if v_count <> 0 then
    raise exception 'CASE_ORIGINAL_HOURS_FAIL original coach received hours';
  end if;
  select started_at into v_started
  from public.coach_work_records
  where training_session_id = v_session_life and coach_id = v_hr_c;
  v_result := private.c7a_save(v_coach_c, v_session_life, 3);
  -- second member insert uses a new member id; save stub inserts, timer must not duplicate
  select count(*) into v_count
  from public.coach_work_records
  where training_session_id = v_session_life and coach_id = v_hr_c;
  if v_count <> 1 then
    raise exception 'CASE_DUP_TIMER_FAIL';
  end if;
  if (select started_at from public.coach_work_records where training_session_id = v_session_life and coach_id = v_hr_c) is distinct from v_started then
    raise exception 'CASE_TIMER_RESET_FAIL';
  end if;
  raise notice 'PASS substitute receives hours and original coach does not';

  -- After Present, substitution changes are blocked and the timer stays with the substitute.
  v_result := private.c7a_cancel(v_admin, v_session_life, 'Too late');
  if v_result ->> 'code' <> 'started' then
    raise exception 'CASE_CANCEL_STARTED_FAIL %', v_result;
  end if;
  v_result := private.c7a_assign(v_admin, v_session_life, v_hr_a, v_hr_b, 'Too late');
  if v_result ->> 'code' not in ('started', 'conflict') then
    raise exception 'CASE_ASSIGN_STARTED_FAIL %', v_result;
  end if;
  raise notice 'PASS substitution is blocked after attendance starts';

  -- Close Training finalizes the substitute timer only.
  -- now() is fixed for this transaction, so move the measured start back
  -- instead of sleeping. Production close still uses the real clock.
  update public.coach_work_records
  set started_at = started_at - interval '2 minutes',
      measured_started_at = measured_started_at - interval '2 minutes'
  where training_session_id = v_session_life
    and coach_id = v_hr_c;
  v_result := private.c7a_close(v_coach_a, v_session_life);
  if v_result ->> 'code' <> 'forbidden' then
    raise exception 'CASE_ORIGINAL_CLOSE_FAIL %', v_result;
  end if;
  v_result := private.c7a_close(v_coach_c, v_session_life);
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_SUB_CLOSE_FAIL %', v_result;
  end if;
  select status into v_status
  from public.coach_work_records
  where training_session_id = v_session_life and coach_id = v_hr_c;
  if v_status <> 'submitted' then
    raise exception 'CASE_SUB_CLOSE_FAIL status %', v_status;
  end if;
  select count(*) into v_count
  from public.coach_work_records
  where training_session_id = v_session_life;
  if v_count <> 1 then
    raise exception 'CASE_CLOSE_DUP_FAIL work records %', v_count;
  end if;
  v_result := private.c7a_assign(v_admin, v_session_close, v_hr_a, v_hr_c, 'Before close');
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_CLOSE_SETUP_FAIL %', v_result;
  end if;
  v_result := private.c7a_save(v_coach_c, v_session_close, 4);
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_CLOSE_SAVE_FAIL %', v_result;
  end if;
  update public.training_sessions
  set attendance_closed_at = now()
  where id = v_session_close;
  v_result := private.c7a_cancel(v_admin, v_session_close, 'After close');
  if v_result ->> 'code' <> 'started' then
    raise exception 'CASE_CLOSE_BLOCK_FAIL %', v_result;
  end if;
  raise notice 'PASS Close Training uses the substitute and blocks later substitution changes';

  -- Cancel before attendance restores the original effective coach and keeps history.
  v_result := private.c7a_assign(v_admin, v_session_started, v_hr_a, v_hr_c, 'Temporary cover');
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_CANCEL_SETUP_FAIL %', v_result;
  end if;
  v_result := private.c7a_cancel(v_coach_a, v_session_started, 'Coach cancel');
  if v_result ->> 'code' <> 'forbidden' then
    raise exception 'CASE_COACH_CANCEL_FAIL %', v_result;
  end if;
  v_result := private.c7a_cancel(v_admin, v_session_started, 'Cover no longer needed');
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_CANCEL_FAIL %', v_result;
  end if;
  if not private.c7a_can_record(v_coach_a, v_session_started) then
    raise exception 'CASE_RESTORE_FAIL original coach cannot record after cancel';
  end if;
  if private.c7a_can_record(v_coach_c, v_session_started) then
    raise exception 'CASE_RESTORE_FAIL substitute still effective after cancel';
  end if;
  select count(*) into v_count
  from public.coach_training_substitutions
  where training_session_id = v_session_started;
  if v_count <> 1 then
    raise exception 'CASE_HISTORY_FAIL';
  end if;
  select status into v_status
  from public.coach_training_substitutions
  where training_session_id = v_session_started;
  if v_status <> 'cancelled' then
    raise exception 'CASE_HISTORY_FAIL status %', v_status;
  end if;
  v_result := private.c7a_assign(v_owner_coach, v_session_started, v_hr_a, v_hr_b, 'Reassigned cover');
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_REASSIGN_FAIL %', v_result;
  end if;
  select count(*) into v_count
  from public.coach_training_substitution_audit
  where training_session_id = v_session_started;
  if v_count < 3 then
    raise exception 'CASE_AUDIT_FAIL audit rows %', v_count;
  end if;
  raise notice 'PASS cancel restores the original coach and reassignment keeps history';

  -- Approved and rejected work records stay unchanged and block substitution.
  insert into public.coach_work_records (
    club_id, coach_id, training_session_id, work_date, started_at, ended_at,
    duration_minutes, work_type, status, submitted_at, submitted_by,
    approved_at, approved_by, created_by, updated_by
  ) values (
    v_club_a, v_hr_a, v_session_approved, '2026-12-25',
    now() - interval '40 minutes', now() - interval '10 minutes',
    30, 'TRAINING', 'approved', now() - interval '10 minutes', v_coach_a,
    now() - interval '5 minutes', v_admin, v_coach_a, v_admin
  );
  v_result := private.c7a_assign(v_admin, v_session_approved, v_hr_a, v_hr_c, 'After approval');
  if v_result ->> 'code' <> 'started' then
    raise exception 'CASE_APPROVED_BLOCK_FAIL %', v_result;
  end if;
  select status into v_status
  from public.coach_work_records
  where training_session_id = v_session_approved;
  if v_status <> 'approved' then
    raise exception 'CASE_APPROVED_MUTATED_FAIL %', v_status;
  end if;

  insert into public.coach_work_records (
    club_id, coach_id, training_session_id, work_date, started_at, ended_at,
    duration_minutes, work_type, status, submitted_at, submitted_by,
    rejected_at, rejected_by, rejection_reason, created_by, updated_by
  ) values (
    v_club_a, v_hr_a, v_session_rejected, '2026-12-26',
    now() - interval '8 minutes', now() - interval '4 minutes',
    4, 'TRAINING', 'rejected', now() - interval '4 minutes', v_coach_a,
    now() - interval '2 minutes', v_admin, 'Rejected four-minute test record',
    v_coach_a, v_admin
  );
  v_result := private.c7a_assign(v_admin, v_session_rejected, v_hr_a, v_hr_c, 'After rejection');
  if v_result ->> 'code' <> 'started' then
    raise exception 'CASE_REJECTED_BLOCK_FAIL %', v_result;
  end if;
  select status, duration_minutes into v_status, v_count
  from public.coach_work_records
  where training_session_id = v_session_rejected;
  if v_status <> 'rejected' or v_count <> 4 then
    raise exception 'CASE_REJECTED_MUTATED_FAIL % %', v_status, v_count;
  end if;
  raise notice 'PASS approved and rejected work records stay unchanged';

  -- Other assigned coaches remain effective when one coach is substituted.
  v_result := private.c7a_assign(v_admin, v_session_multi, v_hr_a, v_hr_c, 'Cover Ana only');
  if coalesce(v_result ->> 'ok', 'false') <> 'true' then
    raise exception 'CASE_MULTI_ASSIGN_FAIL %', v_result;
  end if;
  if not private.c7a_can_record(v_coach_b, v_session_multi) then
    raise exception 'CASE_MULTI_FAIL other assigned coach lost conduct rights';
  end if;
  if private.c7a_can_record(v_coach_a, v_session_multi) then
    raise exception 'CASE_MULTI_FAIL original coach still effective';
  end if;
  raise notice 'PASS other assigned coaches remain effective';

  -- Cross-club session stays isolated.
  v_result := private.c7a_assign(v_admin, v_session_b, v_hr_club_b, v_hr_c, 'Cross session');
  if v_result ->> 'code' <> 'not_found' then
    raise exception 'CASE_SESSION_ISOLATION_FAIL %', v_result;
  end if;
  raise notice 'PASS club isolation holds for substitution';

  -- No compensation rows are created by substitution. The isolated schema has no compensation table.
  if to_regclass('public.coach_compensation_records') is not null then
    raise exception 'CASE_COMP_FAIL isolated C7a schema must not create compensation records';
  end if;
  raise notice 'PASS substitution does not create compensation records';
end;
$$;
